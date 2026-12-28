import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QrCode, ScanLine, Search, X } from 'lucide-react';
import { extractLocatorRefFromScan } from '../utils/qrUrl';
import { normalizeUbicacion, UBICACION_REGEX } from '../utils/validation';

interface QrScannerSheetProps {
  open: boolean;
  onClose: () => void;
  onDetected: (locatorRef: string) => void;
}

function isUrlOrQueryPayload(raw: string): boolean {
  const lower = raw.trim().toLowerCase();
  return (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.includes('localizador=')
  );
}

function isCompleteUbicacion(raw: string): boolean {
  return UBICACION_REGEX.test(normalizeUbicacion(raw));
}

export function QrScannerSheet({ open, onClose, onDetected }: QrScannerSheetProps) {
  const [scanInput, setScanInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const handledRef = useRef(false);
  const openedAtRef = useRef(0);
  const autoOpenTimerRef = useRef<number | null>(null);
  const lastChangeAtRef = useRef(0);
  const burstCharsRef = useRef(0);
  const prevLenRef = useRef(0);

  const clearAutoOpenTimer = useCallback(() => {
    if (autoOpenTimerRef.current !== null) {
      window.clearTimeout(autoOpenTimerRef.current);
      autoOpenTimerRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!shaking) return;
    const t = window.setTimeout(() => setShaking(false), 360);
    return () => window.clearTimeout(t);
  }, [shaking]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) {
      clearAutoOpenTimer();
      return;
    }

    openedAtRef.current = performance.now();
    handledRef.current = false;
    lastChangeAtRef.current = 0;
    burstCharsRef.current = 0;
    prevLenRef.current = 0;
    setScanInput('');
    setErrorMsg(null);

    const rafId = window.requestAnimationFrame(() => {
      inputRef.current?.focus({ preventScroll: true });
    });
    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus({ preventScroll: true });
    }, 90);

    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(focusTimer);
      clearAutoOpenTimer();
    };
  }, [open, clearAutoOpenTimer]);

  const handlePayload = useCallback(
    (raw: string): boolean => {
      const ref = extractLocatorRefFromScan(raw);
      if (!ref) {
        return false;
      }
      if (handledRef.current) return true;
      handledRef.current = true;
      clearAutoOpenTimer();
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(50);
      }
      onClose();
      onDetected(ref);
      return true;
    },
    [clearAutoOpenTimer, onClose, onDetected]
  );

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const nextValue = e.target.value;
    setScanInput(nextValue);
    if (errorMsg) setErrorMsg(null);
    clearAutoOpenTimer();

    const now = performance.now();
    const deltaChars = Math.max(0, nextValue.length - prevLenRef.current);
    prevLenRef.current = nextValue.length;

    if (now - lastChangeAtRef.current <= 75 && deltaChars > 0) {
      burstCharsRef.current += deltaChars;
    } else {
      burstCharsRef.current = deltaChars;
    }
    lastChangeAtRef.current = now;

    const trimmed = nextValue.trim();
    if (!trimmed) {
      burstCharsRef.current = 0;
      return;
    }

    const isBurstOrPaste = deltaChars >= 4 || burstCharsRef.current >= 6;
    const isAutoCandidate =
      isUrlOrQueryPayload(trimmed) || isCompleteUbicacion(trimmed) || isBurstOrPaste;

    if (!isAutoCandidate) {
      return;
    }

    const ref = extractLocatorRefFromScan(trimmed);
    if (ref) {
      const delayMs = isBurstOrPaste || isUrlOrQueryPayload(trimmed) ? 90 : 140;
      autoOpenTimerRef.current = window.setTimeout(() => {
        handlePayload(trimmed);
      }, delayMs);
      return;
    }

    if (isBurstOrPaste && trimmed.length >= 8) {
      autoOpenTimerRef.current = window.setTimeout(() => {
        if (!handledRef.current) {
          setErrorMsg(
            'Código no reconocido. Usa un QR de marbete, ID o ubicación A-01-1 a L-54-1.'
          );
          setShaking(true);
        }
      }, 200);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    clearAutoOpenTimer();
    setErrorMsg(null);
    if (!scanInput.trim()) {
      setErrorMsg('Escanea un QR o escribe la ubicación (ej. B-08-1).');
      setShaking(true);
      inputRef.current?.focus({ preventScroll: true });
      return;
    }
    const ok = handlePayload(scanInput);
    if (!ok) {
      setErrorMsg(
        'Código no reconocido. Usa un QR de marbete, ID o ubicación A-01-1 a L-54-1.'
      );
      setShaking(true);
    }
  };

  const handleBackdropClick = () => {
    if (performance.now() - openedAtRef.current < 320) return;
    if (handledRef.current) return;
    onClose();
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={handleBackdropClick}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{
              y: 0,
              opacity: 1,
              x: shaking ? [0, -6, 6, -4, 4, 0] : 0,
            }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-scanner-title"
            className="relative z-10 w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-200 glass-surface flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <ScanLine className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="qr-scanner-title" className="text-lg font-bold text-slate-900">
                    Escanear QR
                  </h2>
                  <p className="text-xs text-slate-500">
                    Escanea el código o escribe la ubicación para abrir al instante
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar escáner"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 space-y-4 overflow-y-auto">
              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium"
                >
                  {errorMsg}
                </div>
              )}

              <form onSubmit={handleSubmit} className="space-y-3">
                <div className="space-y-1.5">
                  <label
                    htmlFor="scan-qr-input"
                    className="text-xs font-semibold text-slate-700 block"
                  >
                    Lector QR o ubicación
                  </label>
                  <div className="relative flex items-center">
                    <QrCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      ref={inputRef}
                      id="scan-qr-input"
                      type="text"
                      autoFocus
                      autoComplete="off"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      enterKeyHint="search"
                      value={scanInput}
                      onChange={handleInputChange}
                      placeholder="Escanea el QR o escribe (ej. B-08-1)"
                      className="w-full min-h-[52px] pl-10 pr-24 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                    <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
                      {scanInput.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            clearAutoOpenTimer();
                            setScanInput('');
                            prevLenRef.current = 0;
                            burstCharsRef.current = 0;
                            setErrorMsg(null);
                            inputRef.current?.focus({ preventScroll: true });
                          }}
                          aria-label="Limpiar código"
                          className="w-9 h-9 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        type="submit"
                        aria-label="Buscar marbete"
                        className="w-10 h-10 rounded-lg bg-blue-700 hover:bg-blue-800 text-white flex items-center justify-center cursor-pointer"
                      >
                        <Search className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                </div>

                <p className="text-xs text-slate-500">
                  Al detectar un QR válido o una ubicación completa (ej. <span className="font-mono font-semibold text-slate-700">B-08-1</span>), el marbete se abrirá en automático.
                </p>
              </form>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
