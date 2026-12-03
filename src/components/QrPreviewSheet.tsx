import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeCanvas, QRCodeSVG } from 'qrcode.react';
import { Check, Copy, Download, Printer, X } from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { buildLocatorQrUrl } from '../utils/qrUrl';

interface QrPreviewSheetProps {
  locator: Locator | null;
  onClose: () => void;
  onNotify: (text: string) => void;
}

export function QrPreviewSheet({ locator, onClose, onNotify }: QrPreviewSheetProps) {
  const [copied, setCopied] = useState(false);
  const hiddenCanvasRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!locator) return;
    setCopied(false);
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [locator, onClose]);

  const targetUrl = locator ? buildLocatorQrUrl(locator.id) : '';

  const handleCopyUrl = async () => {
    if (!locator) return;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      onNotify(`Enlace copiado para ${locator.ubicacion}`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('No se pudo copiar al portapapeles.');
    }
  };

  const handleDownloadLabelPng = () => {
    if (!locator) return;
    const qrCanvas = hiddenCanvasRef.current?.querySelector('canvas');
    if (!qrCanvas) return;

    const labelCanvas = document.createElement('canvas');
    labelCanvas.width = 680;
    labelCanvas.height = 790;
    const ctx = labelCanvas.getContext('2d');
    if (!ctx) return;

    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, labelCanvas.width, labelCanvas.height);

    ctx.strokeStyle = '#0F172A';
    ctx.lineWidth = 6;
    ctx.strokeRect(20, 20, 640, 750);

    ctx.fillStyle = '#0F172A';
    ctx.fillRect(20, 20, 640, 144);

    ctx.fillStyle = '#93C5FD';
    ctx.font = '700 20px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HOJA DE MARBETE QR · RACK A', 340, 62);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 66px monospace';
    ctx.fillText(locator.ubicacion, 340, 134);

    ctx.fillStyle = '#334155';
    ctx.font = '600 23px sans-serif';
    ctx.fillText('Escanea para consultar el marbete digital', 340, 214);

    ctx.drawImage(qrCanvas, 105, 248, 470, 470);

    ctx.textAlign = 'left';

    const dataUrl = labelCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `marbete-qr-${locator.ubicacion}.png`;
    a.click();
    onNotify(`Etiqueta QR descargada (${locator.ubicacion})`);
  };

  const handlePrint = () => {
    window.print();
  };

  return (
    <AnimatePresence>
      {locator && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center print:static print:inset-auto print:block">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm print:hidden"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="qr-sheet-title"
            className="relative z-10 w-full sm:max-w-lg max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden print:static print:max-w-md print:mx-auto print:max-h-none print:shadow-none print:border-0 print:overflow-visible"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0 print:hidden">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-200 glass-surface flex items-center justify-between gap-4 print:hidden">
              <div>
                <h2 id="qr-sheet-title" className="text-lg font-bold text-slate-900">
                  Código QR · {locator.ubicacion}
                </h2>
                <p className="text-xs text-slate-500">
                  Etiqueta física minimalista lista para imprimir en rack
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar vista QR"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              <div className="rounded-2xl border-2 border-slate-900 overflow-hidden bg-white">
                <div className="bg-slate-900 text-white px-5 py-4 text-center">
                  <p className="text-xs font-semibold text-blue-300">Hoja de Marbete QR · Rack A</p>
                  <p className="font-mono text-4xl font-bold tracking-tight mt-1">
                    {locator.ubicacion}
                  </p>
                </div>

                <div className="p-6 flex flex-col items-center text-center">
                  <p className="text-sm font-semibold text-slate-700 mb-4">
                    Escanea para consultar el marbete digital
                  </p>

                  <div className="p-3 bg-white rounded-2xl border border-slate-200 shadow-sm">
                    <QRCodeSVG
                      value={targetUrl}
                      size={268}
                      level="M"
                      bgColor="#FFFFFF"
                      fgColor="#0F172A"
                    />
                  </div>

                  <div ref={hiddenCanvasRef} className="hidden" aria-hidden="true">
                    <QRCodeCanvas
                      value={targetUrl}
                      size={470}
                      level="M"
                      bgColor="#FFFFFF"
                      fgColor="#0F172A"
                    />
                  </div>
                </div>
              </div>

              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-3 print:hidden">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-slate-500">
                    URL de escaneo del marbete
                  </p>
                  <p className="font-mono text-xs text-slate-800 truncate mt-0.5">{targetUrl}</p>
                </div>
                <button
                  type="button"
                  onClick={handleCopyUrl}
                  className="min-h-[40px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-800 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
                >
                  {copied ? <Check className="w-4 h-4 text-emerald-600" /> : <Copy className="w-4 h-4" />}
                  <span>{copied ? 'Copiado' : 'Copiar'}</span>
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 print:hidden">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handleDownloadLabelPng}
                  className="min-h-[50px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>Descargar PNG</span>
                </motion.button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  onClick={handlePrint}
                  className="min-h-[50px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Imprimir</span>
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
