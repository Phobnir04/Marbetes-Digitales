import { useCallback, useEffect, useRef } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { ScanLine, X } from 'lucide-react';
import { extractLocatorRefFromScan } from '../utils/qrUrl';

interface QrScannerSheetProps {
  open: boolean;
  onClose: () => void;
  onDetected: (locatorRef: string) => void;
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

// Umbrales estrictos para distinguir ráfagas del escáner hardware (ej. Zebra DataWedge)
// frente a escritura manual humana en teclado.
const MAX_INTER_KEY_MS = 85;
const MAX_AVG_INTERVAL_MS = 60;
const AUTO_FINISH_WAIT_MS = 130;
const SCANNER_IDLE_TIMEOUT_MS = 20_000;
const MIN_SCAN_LENGTH = 4;
const MIN_COMMIT_BURST_LENGTH = 8;

/**
 * Escáner QR directo (sin submenú, sin campo visible ni cámara):
 * - Permanece 100% inactivo cuando `open === false`.
 * - Al activarse con el botón QR, enfoca un receptor oculto con `inputMode="none"`
 *   (no abre el teclado en Android) y escucha exclusivamente ráfagas rápidas del lector físico.
 * - Bloquea escritura manual lenta y pegado desde portapapeles.
 * - Se desactiva automáticamente tras detectar un QR válido o por inactividad.
 */
export function QrScannerSheet({
  open,
  onClose,
  onDetected,
  onNotify,
}: QrScannerSheetProps) {
  const captureInputRef = useRef<HTMLInputElement | null>(null);
  const bufferRef = useRef('');
  const keyTimesRef = useRef<number[]>([]);
  const blockedPasteRef = useRef(false);
  const handledRef = useRef(false);
  const finishTimerRef = useRef<number | null>(null);
  const idleTimerRef = useRef<number | null>(null);
  const lastRejectNoticeRef = useRef(0);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const onDetectedRef = useRef(onDetected);
  onDetectedRef.current = onDetected;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  const clearTimers = useCallback(() => {
    if (finishTimerRef.current !== null) {
      window.clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
    }
    if (idleTimerRef.current !== null) {
      window.clearTimeout(idleTimerRef.current);
      idleTimerRef.current = null;
    }
  }, []);

  const resetBuffer = useCallback(() => {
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

  const notifyRejected = useCallback((message: string) => {
    const now = performance.now();
    if (now - lastRejectNoticeRef.current < 1600) return;
    lastRejectNoticeRef.current = now;
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate([30, 30, 30]);
    }
    onNotifyRef.current?.('error', message);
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

  const isHardwareBurst = useCallback((times: number[]): boolean => {
    if (times.length < MIN_SCAN_LENGTH) return false;
    let totalGap = 0;
    for (let i = 1; i < times.length; i += 1) {
      const gap = times[i] - times[i - 1];
      if (gap > MAX_INTER_KEY_MS) return false;
      totalGap += gap;
    }
    const avgGap = totalGap / Math.max(1, times.length - 1);
    return avgGap <= MAX_AVG_INTERVAL_MS;
  }, []);

  const commitScan = useCallback(
    (rawPayload: string, bypassTimingCheck = false) => {
      if (handledRef.current) return;
      const trimmed = rawPayload.trim();
      const times = [...keyTimesRef.current];
      resetBuffer();

      if (!trimmed) return;

      if (blockedPasteRef.current) {
        blockedPasteRef.current = false;
        notifyRejected('Pegado bloqueado. Usa el escáner físico sobre el QR.');
        return;
      }

      if (!bypassTimingCheck && !isHardwareBurst(times)) {
        notifyRejected(
          'Escritura manual bloqueada. Apunta el escáner al código QR físico.'
        );
        return;
      }

      const ref = extractLocatorRefFromScan(trimmed);
      if (!ref) {
        notifyRejected(
          'Código QR no reconocido. Verifica que corresponda a un marbete válido.'
        );
        return;
      }

      handledRef.current = true;
      clearTimers();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(50);
      }
      onCloseRef.current();
      onDetectedRef.current(ref);
    },
    [clearTimers, isHardwareBurst, notifyRejected, resetBuffer]
  );

  useEffect(() => {
    if (!open) {
      clearTimers();
      resetBuffer();
      return;
    }

    handledRef.current = false;
    blockedPasteRef.current = false;
    resetBuffer();

    const rafId = window.requestAnimationFrame(() => {
      focusHiddenReceiver();
    });
    const retryFocusTimer = window.setTimeout(() => {
      focusHiddenReceiver();
    }, 80);

    idleTimerRef.current = window.setTimeout(() => {
      if (!handledRef.current) {
        onCloseRef.current();
        onNotifyRef.current?.('info', 'Escáner desactivado por inactividad.');
      }
    }, SCANNER_IDLE_TIMEOUT_MS);

    const handleKeyDown = (e: KeyboardEvent) => {
      if (!open || handledRef.current) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();
        return;
      }

      // Bloquea atajos de pegado (Ctrl+V / Cmd+V) mientras el escáner está armado.
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        blockedPasteRef.current = true;
        resetBuffer();
        notifyRejected('Pegado bloqueado. Escanea el código QR físico.');
        return;
      }

      if (e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }

      if (e.key === 'Enter' || e.key === 'Tab') {
        if (bufferRef.current.length > 0) {
          e.preventDefault();
          e.stopPropagation();
          commitScan(bufferRef.current, false);
        }
        return;
      }

      if (e.key.length === 1) {
        const now = performance.now();
        const prevTimes = keyTimesRef.current;

        if (prevTimes.length > 0) {
          const gap = now - prevTimes[prevTimes.length - 1];
          if (gap > MAX_INTER_KEY_MS) {
            // Interrupción o tecleo humano lento: se rechaza el intento y se limpia.
            e.preventDefault();
            e.stopPropagation();
            resetBuffer();
            notifyRejected(
              'Escritura manual bloqueada. Apunta el escáner al código QR físico.'
            );
            return;
          }
        }

        // Evita que la ráfaga del escáner ensucie cualquier campo visible.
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
            commitScan(bufferRef.current, false);
          } else {
            resetBuffer();
          }
        }, AUTO_FINISH_WAIT_MS);
      }
    };

    const handlePaste = (e: ClipboardEvent) => {
      if (!open || handledRef.current) return;
      e.preventDefault();
      e.stopPropagation();
      blockedPasteRef.current = true;
      resetBuffer();
      notifyRejected('Pegado bloqueado. Escanea el código QR físico.');
    };

    window.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('paste', handlePaste, true);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(retryFocusTimer);
      window.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('paste', handlePaste, true);
      clearTimers();
      resetBuffer();
    };
  }, [open, clearTimers, commitScan, focusHiddenReceiver, notifyRejected, resetBuffer]);

  // Soporta lectores DataWedge en Android configurados para enviar texto completo en un solo evento (commitText).
  const handleHiddenInput = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!open || handledRef.current) return;
    const raw = e.target.value;
    if (blockedPasteRef.current) {
      blockedPasteRef.current = false;
      resetBuffer();
      return;
    }
    if (raw.trim().length >= MIN_COMMIT_BURST_LENGTH) {
      commitScan(raw, true);
    } else if (raw.length > 0) {
      // Cualquier ingreso corto por fuera de la ráfaga rápida se descarta.
      resetBuffer();
      notifyRejected(
        'Escritura manual bloqueada. Apunta el escáner al código QR físico.'
      );
    }
  };

  if (!open) {
    return null;
  }

  return (
    <>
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
          resetBuffer();
          notifyRejected('Pegado bloqueado. Escanea el código QR físico.');
        }}
        className="fixed -left-[9999px] top-0 w-px h-px opacity-0 pointer-events-none"
      />

      <AnimatePresence>
        <motion.div
          role="status"
          aria-live="polite"
          initial={{ opacity: 0, y: -16 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -16 }}
          transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[60] max-w-[calc(100vw-2rem)] px-3.5 py-2 rounded-2xl bg-emerald-950/95 text-white border border-emerald-400/50 shadow-2xl shadow-emerald-950/40 backdrop-blur-md flex items-center gap-2.5"
        >
          <span className="relative flex h-2.5 w-2.5 shrink-0">
            <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
            <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-400" />
          </span>
          <ScanLine className="w-4 h-4 text-emerald-300 shrink-0" />
          <span className="text-xs font-semibold whitespace-nowrap">
            Escáner activo · Lee el QR físico
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Desactivar escáner"
            className="ml-1 min-w-[28px] min-h-[28px] rounded-lg bg-white/10 hover:bg-white/20 text-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </motion.div>
      </AnimatePresence>
    </>
  );
}
