import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import jsQR from 'jsqr';
import { ArrowRight, Camera, Keyboard, QrCode, ScanLine, X } from 'lucide-react';
import { extractLocatorRefFromScan } from '../utils/qrUrl';

interface QrScannerSheetProps {
  open: boolean;
  onClose: () => void;
  onDetected: (locatorRef: string) => void;
}

interface BarcodeDetectorLike {
  detect: (source: HTMLVideoElement | HTMLCanvasElement) => Promise<{ rawValue?: string }[]>;
}

declare global {
  interface Window {
    BarcodeDetector?: new (options?: { formats?: string[] }) => BarcodeDetectorLike;
  }
}

export function QrScannerSheet({ open, onClose, onDetected }: QrScannerSheetProps) {
  const [mode, setMode] = useState<'wedge' | 'camera'>('wedge');
  const [scanInput, setScanInput] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [cameraStarting, setCameraStarting] = useState(false);
  const [shaking, setShaking] = useState(false);

  const inputRef = useRef<HTMLInputElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const handledRef = useRef(false);

  const stopCamera = useCallback(() => {
    setCameraStarting(false);
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        track.stop();
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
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
      stopCamera();
      return;
    }

    handledRef.current = false;
    setScanInput('');
    setErrorMsg(null);
    setCameraError(null);
    setMode('wedge');

    const focusTimer = window.setTimeout(() => {
      inputRef.current?.focus();
    }, 120);

    return () => {
      window.clearTimeout(focusTimer);
      stopCamera();
    };
  }, [open, stopCamera]);

  const handlePayload = useCallback(
    (raw: string): boolean => {
      const ref = extractLocatorRefFromScan(raw);
      if (!ref) {
        return false;
      }
      if (handledRef.current) return true;
      handledRef.current = true;
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(50);
      }
      stopCamera();
      onClose();
      onDetected(ref);
      return true;
    },
    [onClose, onDetected, stopCamera]
  );

  useEffect(() => {
    if (!open || mode !== 'camera') {
      stopCamera();
      return;
    }

    let cancelled = false;

    const startCamera = async () => {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        setCameraError('Tu navegador no permite acceso a la cámara. Usa el lector TC26 o escribe la ubicación.');
        return;
      }

      setCameraStarting(true);
      setCameraError(null);

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: {
            facingMode: { ideal: 'environment' },
            width: { ideal: 1280 },
            height: { ideal: 720 },
          },
          audio: false,
        });

        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }

        streamRef.current = stream;
        const video = videoRef.current;
        if (!video) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setCameraStarting(false);

        const detector =
          typeof window !== 'undefined' && window.BarcodeDetector
            ? new window.BarcodeDetector({ formats: ['qr_code'] })
            : null;

        let lastScanAt = 0;

        const scanFrame = async (now: number) => {
          if (cancelled || handledRef.current) return;

          if (now - lastScanAt >= 110 && video.readyState >= HTMLMediaElement.HAVE_ENOUGH_DATA) {
            lastScanAt = now;

            if (detector) {
              try {
                const results = await detector.detect(video);
                for (const item of results) {
                  if (item.rawValue && handlePayload(item.rawValue)) {
                    return;
                  }
                }
              } catch {
                // fallback to jsQR below
              }
            }

            const canvas = canvasRef.current;
            if (canvas && video.videoWidth > 0 && video.videoHeight > 0) {
              const targetW = Math.min(640, video.videoWidth);
              const scale = targetW / video.videoWidth;
              const targetH = Math.round(video.videoHeight * scale);
              if (canvas.width !== targetW || canvas.height !== targetH) {
                canvas.width = targetW;
                canvas.height = targetH;
              }
              const ctx = canvas.getContext('2d', { willReadFrequently: true });
              if (ctx) {
                ctx.drawImage(video, 0, 0, targetW, targetH);
                const imgData = ctx.getImageData(0, 0, targetW, targetH);
                const decoded = jsQR(imgData.data, targetW, targetH, {
                  inversionAttempts: 'dontInvert',
                });
                if (decoded?.data) {
                  if (handlePayload(decoded.data)) {
                    return;
                  }
                  setErrorMsg('El QR escaneado no corresponde a un marbete de Rack A.');
                }
              }
            }
          }

          rafRef.current = requestAnimationFrame((ts) => {
            void scanFrame(ts);
          });
        };

        rafRef.current = requestAnimationFrame((ts) => {
          void scanFrame(ts);
        });
      } catch {
        if (!cancelled) {
          setCameraStarting(false);
          setCameraError(
            'No se pudo abrir la cámara. Verifica los permisos del navegador o ingresa el código manualmente.'
          );
        }
      }
    };

    void startCamera();

    return () => {
      cancelled = true;
      stopCamera();
    };
  }, [open, mode, handlePayload, stopCamera]);

  const handleSubmitWedge = (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!scanInput.trim()) {
      setErrorMsg('Escanea un QR o escribe la ubicación (ej. A-08-1).');
      setShaking(true);
      return;
    }
    const ok = handlePayload(scanInput);
    if (!ok) {
      setErrorMsg('Código no reconocido. Usa un QR de marbete, ID o ubicación A-01-1 a A-54-1.');
      setShaking(true);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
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
                    Abrir marbete por QR
                  </h2>
                  <p className="text-xs text-slate-500">
                    Mantiene tu sesión activa sin volver a iniciar sesión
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

            <div className="p-5 sm:p-6 space-y-5 overflow-y-auto">
              <div
                role="tablist"
                aria-label="Modo de lectura QR"
                className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'wedge'}
                  onClick={() => {
                    setMode('wedge');
                    setErrorMsg(null);
                    setTimeout(() => inputRef.current?.focus(), 60);
                  }}
                  className={`relative min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    mode === 'wedge' ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'wedge' && (
                    <motion.span
                      layoutId="scannerModeTab"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 bg-white rounded-lg shadow-sm"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2">
                    <Keyboard className="w-4 h-4" />
                    <span>Código / Escáner</span>
                  </span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={mode === 'camera'}
                  onClick={() => {
                    setMode('camera');
                    setErrorMsg(null);
                  }}
                  className={`relative min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    mode === 'camera' ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {mode === 'camera' && (
                    <motion.span
                      layoutId="scannerModeTab"
                      transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute inset-0 bg-white rounded-lg shadow-sm"
                    />
                  )}
                  <span className="relative z-10 flex items-center gap-2">
                    <Camera className="w-4 h-4" />
                    <span>Cámara</span>
                  </span>
                </button>
              </div>

              {errorMsg && (
                <div
                  role="alert"
                  className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium"
                >
                  {errorMsg}
                </div>
              )}

              {mode === 'wedge' ? (
                <form onSubmit={handleSubmitWedge} className="space-y-4">
                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 text-xs text-slate-600 leading-relaxed">
                    Escanea el QR con tu lector o escribe directamente la ubicación de Rack A (ejemplo:{' '}
                    <span className="font-mono font-semibold text-slate-900">A-08-1</span>).
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="scan-qr-input" className="text-xs font-semibold text-slate-700 block">
                      Código QR o ubicación Rack A
                    </label>
                    <div className="relative">
                      <QrCode className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        ref={inputRef}
                        id="scan-qr-input"
                        type="text"
                        autoCapitalize="none"
                        autoCorrect="off"
                        value={scanInput}
                        onChange={(e) => {
                          setScanInput(e.target.value);
                          if (errorMsg) setErrorMsg(null);
                        }}
                        placeholder="Ej. A-08-1 o URL del marbete QR"
                        className="w-full min-h-[50px] pl-10 pr-4 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  </div>

                  <motion.button
                    type="submit"
                    whileTap={{ scale: 0.98 }}
                    className="w-full min-h-[52px] px-5 rounded-2xl bg-blue-700 hover:bg-blue-800 text-white text-sm sm:text-base font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <span>Abrir marbete</span>
                    <ArrowRight className="w-4 h-4" />
                  </motion.button>
                </form>
              ) : (
                <div className="space-y-4">
                  <div className="relative aspect-[4/3] w-full rounded-2xl overflow-hidden bg-slate-950 border border-slate-200 flex items-center justify-center">
                    <video
                      ref={videoRef}
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                    <canvas ref={canvasRef} className="hidden" aria-hidden="true" />

                    {!cameraError && (
                      <div
                        aria-hidden="true"
                        className="absolute inset-0 pointer-events-none flex items-center justify-center"
                      >
                        <div className="w-48 h-48 rounded-2xl border-2 border-blue-400/90 shadow-[0_0_0_9999px_rgba(2,6,23,0.38)]" />
                      </div>
                    )}

                    {cameraStarting && !cameraError && (
                      <div className="absolute inset-0 bg-slate-950/75 text-white text-sm font-medium flex items-center justify-center">
                        Iniciando cámara...
                      </div>
                    )}

                    {cameraError && (
                      <div className="absolute inset-0 bg-slate-900 text-white p-6 flex flex-col items-center justify-center text-center gap-3">
                        <Camera className="w-8 h-8 text-slate-400" />
                        <p className="text-sm text-slate-200 leading-relaxed">{cameraError}</p>
                        <button
                          type="button"
                          onClick={() => {
                            setMode('wedge');
                            setTimeout(() => inputRef.current?.focus(), 60);
                          }}
                          className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold cursor-pointer"
                        >
                          Ingresar código / lector
                        </button>
                      </div>
                    )}
                  </div>

                  {!cameraError && (
                    <p className="text-xs text-slate-500 text-center">
                      Apunta la cámara al código QR de la etiqueta física de Rack A.
                    </p>
                  )}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
