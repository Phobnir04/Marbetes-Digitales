import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  ScanLine,
  ShieldAlert,
  X,
} from 'lucide-react';
import type {
  DestinationLocatorCheck,
  Locator,
  RelocateProductInput,
  RelocateProductMode,
  UserProfile,
} from '../types/warehouse';
import { extractLocatorRefFromScan } from '../utils/qrUrl';
import { isUserResponsibleForLocator } from '../utils/responsibility';
import { normalizeUbicacion, UBICACION_REGEX } from '../utils/validation';

interface RelocateProductModalProps {
  locator: Locator | null;
  currentUser: UserProfile;
  onClose: () => void;
  onCheckDestination: (destUbicacion: string) => Promise<DestinationLocatorCheck>;
  onConfirmRelocate: (input: RelocateProductInput) => Promise<void>;
}

// Umbrales estrictos para aceptar únicamente ráfagas del escáner hardware
// (ej. Zebra DataWedge) y bloquear escritura manual lenta o pegado.
const MAX_INTER_KEY_MS = 85;
const MAX_AVG_INTERVAL_MS = 60;
const AUTO_FINISH_WAIT_MS = 130;
const SCANNER_IDLE_TIMEOUT_MS = 20_000;
const MIN_SCAN_LENGTH = 4;
const MIN_COMMIT_BURST_LENGTH = 8;

export function RelocateProductModal({
  locator,
  currentUser,
  onClose,
  onCheckDestination,
  onConfirmRelocate,
}: RelocateProductModalProps) {
  const isPicker = currentUser.role === 'picker';

  const [destUbicacion, setDestUbicacion] = useState('');
  const [scannerArmed, setScannerArmed] = useState(false);
  const [scanError, setScanError] = useState<string | null>(null);

  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);
  const [destCheck, setDestCheck] = useState<DestinationLocatorCheck | null>(null);

  const [moveMode, setMoveMode] = useState<RelocateProductMode>('move');
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const checkRequestSeqRef = useRef(0);
  const onCheckDestinationRef = useRef(onCheckDestination);
  onCheckDestinationRef.current = onCheckDestination;
  const activeLocatorIdRef = useRef<string | null>(null);

  // Referencias del receptor oculto para escáner físico (sin teclado, sin input visible).
  const captureInputRef = useRef<HTMLInputElement | null>(null);
  const bufferRef = useRef('');
  const keyTimesRef = useRef<number[]>([]);
  const blockedPasteRef = useRef(false);
  const finishTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastRejectNoticeRef = useRef(0);

  const clearScanTimers = useCallback(() => {
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const resetScanBuffer = useCallback(() => {
    bufferRef.current = '';
    keyTimesRef.current = [];
    if (captureInputRef.current) {
      captureInputRef.current.value = '';
    }
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
  }, []);

  const showScanError = useCallback((message: string) => {
    const now = performance.now();
    if (now - lastRejectNoticeRef.current < 900) return;
    lastRejectNoticeRef.current = now;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([30, 30, 30]);
    }
    setScanError(message);
  }, []);

  const isHardwareBurst = useCallback((times: number[]): boolean => {
    if (times.length < MIN_SCAN_LENGTH) return false;
    let totalGap = 0;
    for (let i = 1; i < times.length; i += 1) {
      const gap = times[i] - times[i - 1];
      if (gap > MAX_INTER_KEY_MS) return false;
      totalGap += gap;
    }
    return totalGap / Math.max(1, times.length - 1) <= MAX_AVG_INTERVAL_MS;
  }, []);

  const focusHiddenReceiver = useCallback(() => {
    const el = captureInputRef.current;
    if (!el) return;
    try {
      el.focus({ preventScroll: true });
    } catch {
      el.focus();
    }
  }, []);

  const commitScannedDestination = useCallback(
    (rawPayload: string, bypassTimingCheck = false) => {
      const trimmed = rawPayload.trim();
      const times = [...keyTimesRef.current];
      resetScanBuffer();

      if (!trimmed) return;

      if (blockedPasteRef.current) {
        blockedPasteRef.current = false;
        showScanError('Pegado bloqueado. Escanea el código QR físico de destino.');
        return;
      }

      if (!bypassTimingCheck && !isHardwareBurst(times)) {
        showScanError(
          'Escritura manual bloqueada. Apunta el escáner al código QR físico de destino.'
        );
        return;
      }

      const extracted = extractLocatorRefFromScan(trimmed);
      const candidate = normalizeUbicacion(extracted || trimmed);
      if (!UBICACION_REGEX.test(candidate)) {
        showScanError(
          'El código escaneado no corresponde a un localizador válido. Escanea el QR físico del rack.'
        );
        return;
      }

      clearScanTimers();
      setScannerArmed(false);
      setScanError(null);
      setSubmitError(null);
      setDestUbicacion(candidate);
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(50);
      }
    },
    [clearScanTimers, isHardwareBurst, resetScanBuffer, showScanError]
  );

  // Inicializar estado limpio al abrir/cerrar modal (escáner siempre inactivo por defecto).
  useEffect(() => {
    if (!locator) {
      activeLocatorIdRef.current = null;
      setScannerArmed(false);
      clearScanTimers();
      resetScanBuffer();
      return;
    }
    if (activeLocatorIdRef.current === locator.id) {
      return;
    }
    activeLocatorIdRef.current = locator.id;
    setDestUbicacion('');
    setScannerArmed(false);
    setScanError(null);
    setDestCheck(null);
    setCheckError(null);
    setMoveMode('move');
    setSubmitting(false);
    setSubmitError(null);
    clearScanTimers();
    resetScanBuffer();
  }, [locator, clearScanTimers, resetScanBuffer]);

  // Tecla Escape: desactiva escáner si está armado, o cierra modal.
  useEffect(() => {
    if (!locator) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        if (scannerArmed) {
          e.preventDefault();
          e.stopPropagation();
          setScannerArmed(false);
          clearScanTimers();
          resetScanBuffer();
          return;
        }
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [locator, submitting, scannerArmed, onClose, clearScanTimers, resetScanBuffer]);

  // Listener exclusivo del escáner hardware cuando el usuario presiona "Escanear QR de destino".
  useEffect(() => {
    if (!locator || !scannerArmed || submitting) {
      clearScanTimers();
      resetScanBuffer();
      return;
    }

    blockedPasteRef.current = false;
    resetScanBuffer();

    const rafId = window.requestAnimationFrame(() => focusHiddenReceiver());
    const retryTimer = window.setTimeout(() => focusHiddenReceiver(), 80);

    idleTimerRef.current = window.setTimeout(() => {
      setScannerArmed(false);
      setScanError('Escáner desactivado por inactividad. Presiona el botón para volver a escanear.');
    }, SCANNER_IDLE_TIMEOUT_MS);

    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        e.stopPropagation();
        blockedPasteRef.current = true;
        resetScanBuffer();
        showScanError('Pegado bloqueado. Escanea el código QR físico de destino.');
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        if (bufferRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          commitScannedDestination(bufferRef.current, false);
        }
        return;
      }

      if (e.key.length === 1) {
        const now = performance.now();
        const prevTimes = keyTimesRef.current;
        if (prevTimes.length > 0) {
          const gap = now - prevTimes[prevTimes.length - 1];
          if (gap > MAX_INTER_KEY_MS) {
            e.preventDefault();
            e.stopPropagation();
            resetScanBuffer();
            showScanError(
              'Escritura manual bloqueada. Apunta el escáner al código QR físico de destino.'
            );
            return;
          }
        }

        e.preventDefault();
        e.stopPropagation();
        bufferRef.current += e.key;
        prevTimes.push(now);

        if (finishTimerRef.current !== null) {
          window.clearTimeout(finishTimerRef.current);
        }
        finishTimerRef.current = window.setTimeout(() => {
          finishTimerRef.current = null;
          if (bufferRef.current.length >= MIN_SCAN_LENGTH) {
            commitScannedDestination(bufferRef.current, false);
          } else {
            resetScanBuffer();
          }
        }, AUTO_FINISH_WAIT_MS);
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      e.preventDefault();
      e.stopPropagation();
      blockedPasteRef.current = true;
      resetScanBuffer();
      showScanError('Pegado bloqueado. Escanea el código QR físico de destino.');
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('paste', handlePaste, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(retryTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('paste', handlePaste, true);
      clearScanTimers();
      resetScanBuffer();
    };
  }, [
    locator,
    scannerArmed,
    submitting,
    clearScanTimers,
    commitScannedDestination,
    focusHiddenReceiver,
    resetScanBuffer,
    showScanError,
  ]);

  // Soporta lectores Zebra DataWedge en modo commitText (texto completo en un solo evento).
  const handleHiddenInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!scannerArmed || submitting) return;
    const raw = e.target.value;
    if (blockedPasteRef.current) {
      blockedPasteRef.current = false;
      resetScanBuffer();
      return;
    }
    if (raw.trim().length >= MIN_COMMIT_BURST_LENGTH) {
      commitScannedDestination(raw, true);
    } else if (raw.length > 0) {
      resetScanBuffer();
      showScanError(
        'Escritura manual bloqueada. Apunta el escáner al código QR físico de destino.'
      );
    }
  };

  const isSameLocation = Boolean(locator && destUbicacion && destUbicacion === locator.ubicacion);

  const runDestinationCheck = useCallback(async (targetUbicacion: string) => {
    const seq = ++checkRequestSeqRef.current;
    setChecking(true);
    setCheckError(null);
    setSubmitError(null);
    try {
      const result = await onCheckDestinationRef.current(targetUbicacion);
      if (seq !== checkRequestSeqRef.current) return;
      setDestCheck(result);
    } catch (err) {
      if (seq !== checkRequestSeqRef.current) return;
      setDestCheck(null);
      setCheckError(
        err instanceof Error
          ? err.message
          : 'No se pudo consultar el localizador de destino.'
      );
    } finally {
      if (seq === checkRequestSeqRef.current) {
        setChecking(false);
      }
    }
  }, []);

  useEffect(() => {
    if (!locator) return;
    if (!destUbicacion || isSameLocation) {
      checkRequestSeqRef.current += 1;
      setChecking(false);
      setDestCheck(null);
      setCheckError(null);
      return;
    }
    void runDestinationCheck(destUbicacion);
  }, [locator, destUbicacion, isSameLocation, runDestinationCheck]);

  const isResponsible = locator
    ? isUserResponsibleForLocator(currentUser, locator)
    : false;
  const willTriggerUnauthorizedAlert = Boolean(locator && isPicker && !isResponsible);

  const destinationHasStock = destCheck?.status === 'has_stock';
  const pickerBlockedByStock = Boolean(isPicker && destinationHasStock);

  const effectiveMode: RelocateProductMode =
    !isPicker && destinationHasStock ? moveMode : 'move';

  const canConfirm = Boolean(
    locator &&
      destUbicacion &&
      !isSameLocation &&
      !checking &&
      !checkError &&
      destCheck &&
      !pickerBlockedByStock &&
      !submitting
  );

  const handleToggleScanner = () => {
    if (submitting) return;
    setScanError(null);
    setScannerArmed((prev) => !prev);
  };

  const handleConfirm = async () => {
    if (!locator || !canConfirm) return;
    setSubmitting(true);
    setScannerArmed(false);
    setSubmitError(null);
    try {
      await onConfirmRelocate({
        sourceId: locator.id,
        destUbicacion,
        mode: effectiveMode,
      });
      onClose();
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'No se pudo completar el cambio de localizador.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {locator && (
        <div className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!submitting) onClose();
            }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
          />

          {/* Receptor oculto para el escáner físico cuando está armado */}
          {scannerArmed && (
            <input
              ref={captureInputRef}
              type="text"
              inputMode="none"
              autoComplete="off"
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              tabIndex={-1}
              aria-hidden="true"
              onChange={handleHiddenInput}
              onPaste={(e) => {
                e.preventDefault();
                blockedPasteRef.current = true;
                resetScanBuffer();
                showScanError('Pegado bloqueado. Escanea el código QR físico de destino.');
              }}
              className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
            />
          )}

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="relocate-product-title"
            className="relative z-10 w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl bg-blue-100 text-blue-700 flex items-center justify-center shrink-0">
                  <ArrowLeftRight className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2
                    id="relocate-product-title"
                    className="text-base sm:text-lg font-bold text-slate-900 leading-snug"
                  >
                    Cambiar de localizador
                  </h2>
                  <p className="text-xs sm:text-sm text-slate-600 mt-0.5 leading-snug break-words">
                    Mover{' '}
                    <span className="font-mono font-bold text-blue-700">
                      {locator.sku}
                    </span>{' '}
                    ({locator.saldoActual} pzs) desde{' '}
                    <span className="font-mono font-bold text-slate-900">
                      {locator.ubicacion}
                    </span>
                  </p>
                  {locator.descripcion && (
                    <p className="text-xs text-slate-500 mt-0.5 leading-snug break-words">
                      {locator.descripcion}
                    </p>
                  )}
                </div>
              </div>

              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                aria-label="Cerrar ventana"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Aviso si un picker que NO es responsable va a mover */}
            {willTriggerUnauthorizedAlert && (
              <div
                role="alert"
                className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm flex items-start gap-2.5"
              >
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-700 mt-0.5" />
                <p className="leading-relaxed break-words">
                  No figuras como responsable fijo de{' '}
                  <span className="font-mono font-bold">{locator.ubicacion}</span> (
                  <span className="font-semibold">
                    {locator.responsableFijo || 'Sin asignar'}
                  </span>
                  ). Al confirmar, se enviará una alerta obligatoria al responsable y a
                  los usuarios especiales.
                </p>
              </div>
            )}

            {/* Activación directa del escáner QR físico (sin captura manual ni selectores) */}
            <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <p className="text-xs sm:text-sm font-bold text-slate-900">
                    Localizador de destino por QR físico
                  </p>
                  <p className="text-xs text-slate-500 mt-0.5 leading-snug">
                    {scannerArmed
                      ? 'Escáner activo. Apunta al código QR físico del localizador destino.'
                      : destUbicacion
                        ? 'QR leído correctamente. Puedes escanear otro destino si lo necesitas.'
                        : 'Presiona el botón para activar el escáner. No se permite ingreso manual.'}
                  </p>
                </div>
                {scannerArmed && (
                  <span className="relative flex h-2.5 w-2.5 shrink-0 mt-1.5" aria-hidden="true">
                    <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-500" />
                  </span>
                )}
              </div>

              <button
                type="button"
                disabled={submitting}
                aria-pressed={scannerArmed}
                onClick={handleToggleScanner}
                className={`w-full min-h-[50px] px-4 rounded-xl text-white text-sm font-bold flex items-center justify-center gap-2 transition-all cursor-pointer disabled:opacity-50 ${
                  scannerArmed
                    ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-300/70'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                <ScanLine className={`w-4 h-4 ${scannerArmed ? 'animate-pulse' : ''}`} />
                <span>
                  {scannerArmed
                    ? 'Escáner activo · Cancelar'
                    : destUbicacion
                      ? 'Escanear otro QR de destino'
                      : 'Escanear QR de destino'}
                </span>
              </button>

              {scanError && (
                <div
                  role="alert"
                  className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                  <span className="break-words">{scanError}</span>
                </div>
              )}
            </div>

            {/* Ruta visual Origen -> Destino */}
            <div className="px-4 py-3 rounded-2xl bg-slate-900 text-white flex items-center justify-between gap-2">
              <div className="min-w-0">
                <p className="text-[11px] text-slate-400">Origen</p>
                <p className="font-mono text-base sm:text-lg font-bold">
                  {locator.ubicacion}
                </p>
              </div>
              <ArrowRight className="w-5 h-5 text-blue-300 shrink-0" />
              <div className="text-right min-w-0">
                <p className="text-[11px] text-slate-400">Destino escaneado</p>
                <p className="font-mono text-base sm:text-lg font-bold text-blue-300">
                  {destUbicacion || 'Pendiente'}
                </p>
              </div>
            </div>

            {/* Estado en vivo del localizador de destino */}
            {!destUbicacion ? (
              <div className="p-3.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 text-xs sm:text-sm flex items-center gap-2.5">
                <MapPin className="w-4 h-4 shrink-0 text-slate-500" />
                <span>
                  Escanea el QR físico de destino para verificar su disponibilidad.
                </span>
              </div>
            ) : isSameLocation ? (
              <div className="p-3.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 text-xs sm:text-sm flex items-center gap-2.5">
                <MapPin className="w-4 h-4 shrink-0 text-slate-500" />
                <span>
                  Escanea una ubicación distinta a{' '}
                  <span className="font-mono font-bold">{locator.ubicacion}</span>.
                </span>
              </div>
            ) : checking ? (
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-slate-700 text-xs sm:text-sm flex items-center gap-2.5">
                <Loader2 className="w-4 h-4 animate-spin text-blue-700 shrink-0" />
                <span>Consultando disponibilidad de {destUbicacion}...</span>
              </div>
            ) : checkError ? (
              <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm space-y-2">
                <div className="flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                  <span className="break-words">{checkError}</span>
                </div>
                <button
                  type="button"
                  onClick={() => void runDestinationCheck(destUbicacion)}
                  className="text-xs font-semibold text-rose-700 underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Reintentar consulta</span>
                </button>
              </div>
            ) : destCheck ? (
              <div className="space-y-3">
                {destCheck.status === 'empty' && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                    <div className="space-y-0.5">
                      <p className="font-bold">
                        {destCheck.ubicacion} está vacío · Disponible
                      </p>
                      <p className="text-xs text-emerald-800 leading-snug">
                        El producto se reubicará en {destCheck.ubicacion} y su ubicación
                        anterior quedará libre.
                      </p>
                    </div>
                  </div>
                )}

                {destCheck.status === 'zero_stock' && (
                  <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-900 text-xs sm:text-sm flex items-start gap-2.5">
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-600 mt-0.5" />
                    <div className="space-y-1">
                      <p className="font-bold">
                        {destCheck.ubicacion} tiene 0 de stock · Disponible
                      </p>
                      {destCheck.skus.length > 0 && (
                        <p className="text-xs text-emerald-800 break-words leading-snug">
                          Registro anterior agotado (0 pzs):{' '}
                          {destCheck.skus.map((s) => s.sku).join(', ')}. Se reemplazará al
                          confirmar.
                        </p>
                      )}
                    </div>
                  </div>
                )}

                {destCheck.status === 'has_stock' && (
                  <div
                    className={`p-3.5 rounded-2xl border text-xs sm:text-sm space-y-2.5 ${
                      pickerBlockedByStock
                        ? 'bg-rose-50 border-rose-200 text-rose-900'
                        : 'bg-blue-50 border-blue-200 text-blue-950'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      {pickerBlockedByStock ? (
                        <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                      ) : (
                        <ArrowLeftRight className="w-4 h-4 shrink-0 text-blue-700 mt-0.5" />
                      )}
                      <div className="space-y-1 min-w-0">
                        <p className="font-bold leading-snug">
                          {destCheck.ubicacion} tiene producto ({destCheck.totalSaldo} pzs)
                        </p>
                        <div className="space-y-1">
                          {destCheck.skus.map((s) => (
                            <p
                              key={s.id}
                              className="text-xs font-mono break-words leading-snug"
                            >
                              • {s.sku} ({s.saldoActual} pzs
                              {s.talla ? ` · Talla ${s.talla}` : ''}
                              {s.lote ? ` · Lote ${s.lote}` : ''})
                            </p>
                          ))}
                        </div>
                      </div>
                    </div>

                    {pickerBlockedByStock ? (
                      <p className="text-xs font-semibold text-rose-800 leading-relaxed pt-1 border-t border-rose-200/80">
                        No es posible realizar el cambio. Los pickers solo pueden mover un
                        producto a un localizador vacío o con 0 de stock; los movimientos
                        entre localizadores con producto solo los autorizan los usuarios
                        especiales.
                      </p>
                    ) : (
                      <div className="pt-2 border-t border-blue-200/80 space-y-2">
                        <p className="text-xs font-semibold text-blue-900">
                          Elige cómo realizar el movimiento con producto en destino:
                        </p>
                        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                          <button
                            type="button"
                            onClick={() => setMoveMode('move')}
                            className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                              moveMode === 'move'
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-800 border-slate-200 hover:border-blue-400'
                            }`}
                          >
                            <p className="text-xs font-bold">Mover a {destCheck.ubicacion}</p>
                            <p
                              className={`text-[11px] mt-0.5 leading-snug ${
                                moveMode === 'move' ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              Consolida si es mismo SKU o convive como multi-SKU.
                            </p>
                          </button>

                          <button
                            type="button"
                            onClick={() => setMoveMode('swap')}
                            className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                              moveMode === 'swap'
                                ? 'bg-slate-900 text-white border-slate-900'
                                : 'bg-white text-slate-800 border-slate-200 hover:border-blue-400'
                            }`}
                          >
                            <p className="text-xs font-bold">Intercambiar lugares</p>
                            <p
                              className={`text-[11px] mt-0.5 leading-snug ${
                                moveMode === 'swap' ? 'text-slate-300' : 'text-slate-500'
                              }`}
                            >
                              {locator.ubicacion} ↔ {destCheck.ubicacion}
                            </p>
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </div>
            ) : null}

            {submitError && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <span className="break-words">{submitError}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-sm font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <motion.button
                type="button"
                disabled={!canConfirm}
                whileTap={{ scale: 0.98 }}
                onClick={() => void handleConfirm()}
                className="min-h-[46px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-45 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                {submitting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Moviendo...</span>
                  </>
                ) : (
                  <>
                    <ArrowLeftRight className="w-4 h-4" />
                    <span>
                      {effectiveMode === 'swap'
                        ? `Intercambiar con ${destUbicacion}`
                        : destUbicacion
                          ? `Mover a ${destUbicacion}`
                          : 'Escanea destino'}
                    </span>
                  </>
                )}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
