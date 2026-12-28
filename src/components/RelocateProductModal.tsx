import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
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
import {
  RACK_LETTERS,
  type DestinationLocatorCheck,
  type Locator,
  type RackLetter,
  type RelocateProductInput,
  type RelocateProductMode,
  type UserProfile,
} from '../types/warehouse';
import { extractLocatorRefFromScan } from '../utils/qrUrl';
import { isUserResponsibleForLocator } from '../utils/responsibility';
import {
  extractRackLetter,
  formatUbicacionCode,
  normalizeUbicacion,
  TOTAL_BAYS_PER_RACK,
  UBICACION_REGEX,
} from '../utils/validation';

interface RelocateProductModalProps {
  locator: Locator | null;
  currentUser: UserProfile;
  onClose: () => void;
  onCheckDestination: (destUbicacion: string) => Promise<DestinationLocatorCheck>;
  onConfirmRelocate: (input: RelocateProductInput) => Promise<void>;
}

const BAY_OPTIONS = Array.from({ length: TOTAL_BAYS_PER_RACK }, (_, idx) =>
  String(idx + 1).padStart(2, '0')
);

export function RelocateProductModal({
  locator,
  currentUser,
  onClose,
  onCheckDestination,
  onConfirmRelocate,
}: RelocateProductModalProps) {
  const isPicker = currentUser.role === 'picker';

  const [destRack, setDestRack] = useState<RackLetter>('A');
  const [destBay, setDestBay] = useState('');
  const [scanInput, setScanInput] = useState('');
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

  useEffect(() => {
    if (!locator) {
      activeLocatorIdRef.current = null;
      return;
    }
    if (activeLocatorIdRef.current === locator.id) {
      return;
    }
    activeLocatorIdRef.current = locator.id;
    const originRack = extractRackLetter(locator.ubicacion);
    setDestRack(originRack);
    setDestBay('');
    setScanInput('');
    setScanError(null);
    setDestCheck(null);
    setCheckError(null);
    setMoveMode('move');
    setSubmitting(false);
    setSubmitError(null);
  }, [locator]);

  useEffect(() => {
    if (!locator) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [locator, submitting, onClose]);

  const destUbicacion = useMemo(
    () => (destBay ? formatUbicacionCode(destRack, Number(destBay)) : ''),
    [destRack, destBay]
  );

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

  const applyScannedDestination = (raw: string) => {
    setScanError(null);
    const trimmed = raw.trim();
    if (!trimmed) return;

    const extracted = extractLocatorRefFromScan(trimmed);
    if (extracted && UBICACION_REGEX.test(normalizeUbicacion(extracted))) {
      const norm = normalizeUbicacion(extracted);
      const [rackPart, bayPart] = norm.split('-');
      setDestRack(rackPart as RackLetter);
      setDestBay(bayPart);
      setScanInput(norm);
      return;
    }

    const directNorm = normalizeUbicacion(trimmed);
    if (UBICACION_REGEX.test(directNorm)) {
      const [rackPart, bayPart] = directNorm.split('-');
      setDestRack(rackPart as RackLetter);
      setDestBay(bayPart);
      setScanInput(directNorm);
      return;
    }

    setScanError('Código no válido. Usa un localizador como B-08-1 o escanea el QR.');
  };

  const handleScanChange = (value: string) => {
    setScanInput(value);
    setScanError(null);
    const extracted = extractLocatorRefFromScan(value);
    if (extracted && UBICACION_REGEX.test(normalizeUbicacion(extracted))) {
      const norm = normalizeUbicacion(extracted);
      const [rackPart, bayPart] = norm.split('-');
      setDestRack(rackPart as RackLetter);
      setDestBay(bayPart);
    }
  };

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

  const handleConfirm = async () => {
    if (!locator || !canConfirm) return;
    setSubmitting(true);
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

            {/* Lector / Código rápido de destino */}
            <div className="space-y-1.5">
              <label
                htmlFor="relocate-scan-input"
                className="text-xs font-semibold text-slate-700 flex items-center gap-1.5"
              >
                <ScanLine className="w-3.5 h-3.5 text-blue-700" />
                <span>Escanear QR o escribir código de destino</span>
              </label>
              <div className="flex items-center gap-2">
                <input
                  id="relocate-scan-input"
                  type="text"
                  autoComplete="off"
                  autoCorrect="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  value={scanInput}
                  onChange={(e) => handleScanChange(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      applyScannedDestination(scanInput);
                    }
                  }}
                  placeholder="Ej. B-08-1 o pega enlace del QR"
                  disabled={submitting}
                  className="flex-1 min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                />
                {scanInput.trim().length > 0 && (
                  <button
                    type="button"
                    onClick={() => applyScannedDestination(scanInput)}
                    disabled={submitting}
                    className="min-h-[46px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
                  >
                    Aplicar
                  </button>
                )}
              </div>
              {scanError && (
                <p className="text-xs font-medium text-rose-600">{scanError}</p>
              )}
            </div>

            {/* Selectores manuales Rack + Columna */}
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <label
                  htmlFor="relocate-rack"
                  className="text-xs font-semibold text-slate-700 block"
                >
                  Rack de destino
                </label>
                <select
                  id="relocate-rack"
                  value={destRack}
                  onChange={(e) => setDestRack(e.target.value as RackLetter)}
                  disabled={submitting}
                  className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                >
                  {RACK_LETTERS.map((r) => (
                    <option key={r} value={r}>
                      Rack {r}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor="relocate-bay"
                  className="text-xs font-semibold text-slate-700 block"
                >
                  Columna (01–{TOTAL_BAYS_PER_RACK})
                </label>
                <select
                  id="relocate-bay"
                  value={destBay}
                  onChange={(e) => setDestBay(e.target.value)}
                  disabled={submitting}
                  className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                >
                  <option value="">Selecciona...</option>
                  {BAY_OPTIONS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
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
                <p className="text-[11px] text-slate-400">Destino</p>
                <p className="font-mono text-base sm:text-lg font-bold text-blue-300">
                  {destUbicacion || 'Por elegir'}
                </p>
              </div>
            </div>

            {/* Estado en vivo del localizador de destino */}
            {!destUbicacion ? (
              <div className="p-3.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 text-xs sm:text-sm flex items-center gap-2.5">
                <MapPin className="w-4 h-4 shrink-0 text-slate-500" />
                <span>
                  Escanea un QR o selecciona rack y columna de destino para verificar disponibilidad.
                </span>
              </div>
            ) : isSameLocation ? (
              <div className="p-3.5 rounded-2xl bg-slate-100 border border-slate-200 text-slate-700 text-xs sm:text-sm flex items-center gap-2.5">
                <MapPin className="w-4 h-4 shrink-0 text-slate-500" />
                <span>
                  Elige una ubicación distinta a{' '}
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
                        : `Mover a ${destUbicacion}`}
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
