import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeCanvas } from 'qrcode.react';
import { Check, Copy, Download, Printer, X } from 'lucide-react';
import type { Locator, QrLabelFormat } from '../types/warehouse';
import { buildLocatorQrUrl } from '../utils/qrUrl';
import { QrLabelCard, QrPrintPageStyle, type QrSizePreset } from './QrLabelCard';

interface QrPreviewSheetProps {
  locator: Locator | null;
  onClose: () => void;
  onNotify: (text: string) => void;
}

const FORMAT_OPTIONS: { id: QrLabelFormat; label: string }[] = [
  { id: 'zebra_15x10', label: 'Zebra 15 × 10 cm' },
  { id: 'zebra_10x15', label: 'Zebra 10 × 15 cm' },
  { id: 'sheet_a4', label: 'Estándar' },
];

export function QrPreviewSheet({ locator, onClose, onNotify }: QrPreviewSheetProps) {
  const [copied, setCopied] = useState(false);
  const [format, setFormat] = useState<QrLabelFormat>('zebra_15x10');
  const [qrSize, setQrSize] = useState<QrSizePreset>('large');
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

  const targetUrl = locator ? buildLocatorQrUrl(locator.ubicacion) : '';

  const handleCopyUrl = async () => {
    if (!locator) return;
    try {
      await navigator.clipboard.writeText(targetUrl);
      setCopied(true);
      onNotify(`Enlace copiado (${locator.ubicacion})`);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      onNotify('No se pudo copiar el enlace.');
    }
  };

  const handleDownloadLabelPng = () => {
    if (!locator) return;
    const qrCanvas = hiddenCanvasRef.current?.querySelector('canvas');
    if (!qrCanvas) return;

    const labelCanvas = document.createElement('canvas');
    const ctx = labelCanvas.getContext('2d');
    if (!ctx) return;

    if (format === 'zebra_15x10') {
      // 15 cm × 10 cm a 300 DPI = 1772 × 1181 px
      labelCanvas.width = 1772;
      labelCanvas.height = 1181;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 1772, 1181);

      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 10;
      ctx.strokeRect(24, 24, 1724, 1133);

      // Divisor central vertical
      ctx.beginPath();
      ctx.moveTo(886, 24);
      ctx.lineTo(886, 1157);
      ctx.stroke();

      // Bloque negro superior izquierdo: Marbete QR
      ctx.fillStyle = '#000000';
      ctx.fillRect(80, 92, 420, 96);
      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 44px sans-serif';
      ctx.textAlign = 'left';
      ctx.fillText('MARBETE QR', 110, 155);

      // Rack y localizador en parte inferior izquierda
      ctx.fillStyle = '#000000';
      ctx.font = '700 62px sans-serif';
      ctx.fillText(`Rack ${locator.rack}`, 80, 820);

      ctx.font = '800 194px monospace';
      ctx.fillText(locator.ubicacion, 80, 1045);

      // QR derecha
      const drawSize = qrSize === 'large' ? 890 : 730;
      const drawX = 886 + Math.round((862 - drawSize) / 2);
      const drawY = Math.round((1181 - drawSize) / 2);
      ctx.drawImage(qrCanvas, drawX, drawY, drawSize, drawSize);
    } else if (format === 'zebra_10x15') {
      // 10 cm × 15 cm a 300 DPI = 1181 × 1772 px
      labelCanvas.width = 1181;
      labelCanvas.height = 1772;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 1181, 1772);

      ctx.strokeStyle = '#000000';
      ctx.lineWidth = 10;
      ctx.strokeRect(24, 24, 1133, 1724);

      ctx.fillStyle = '#000000';
      ctx.fillRect(24, 24, 1133, 360);

      ctx.fillStyle = '#FFFFFF';
      ctx.textAlign = 'center';
      ctx.font = '700 44px sans-serif';
      ctx.fillText(`MARBETE QR · RACK ${locator.rack}`, 590, 120);

      ctx.font = '800 190px monospace';
      ctx.fillText(locator.ubicacion, 590, 310);

      const drawSize = qrSize === 'large' ? 920 : 760;
      const drawX = Math.round((1181 - drawSize) / 2);
      const drawY = 384 + Math.round((1364 - drawSize) / 2);
      ctx.drawImage(qrCanvas, drawX, drawY, drawSize, drawSize);
    } else {
      labelCanvas.width = 680;
      labelCanvas.height = 760;

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, 680, 760);

      ctx.strokeStyle = '#0F172A';
      ctx.lineWidth = 6;
      ctx.strokeRect(20, 20, 640, 720);

      ctx.fillStyle = '#0F172A';
      ctx.fillRect(20, 20, 640, 154);

      ctx.fillStyle = '#93C5FD';
      ctx.font = '700 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`MARBETE QR · RACK ${locator.rack}`, 340, 66);

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '700 68px monospace';
      ctx.fillText(locator.ubicacion, 340, 142);

      const drawSize = qrSize === 'large' ? 490 : 420;
      const offset = Math.round((680 - drawSize) / 2);
      ctx.drawImage(qrCanvas, offset, 212, drawSize, drawSize);
    }

    ctx.textAlign = 'left';

    const dataUrl = labelCanvas.toDataURL('image/png');
    const a = document.createElement('a');
    a.href = dataUrl;
    a.download = `marbete-qr-${locator.ubicacion}-${format}.png`;
    a.click();
    onNotify(`Etiqueta descargada (${locator.ubicacion})`);
  };

  return (
    <AnimatePresence>
      {locator && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center print:static print:inset-auto print:block">
          <QrPrintPageStyle format={format} />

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
            className="relative z-10 w-full sm:max-w-2xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden print:static print:max-w-none print:mx-0 print:max-h-none print:shadow-none print:border-0 print:overflow-visible"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0 print:hidden">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-200 glass-surface flex items-center justify-between gap-4 print:hidden">
              <div>
                <h2 id="qr-sheet-title" className="text-lg font-bold text-slate-900">
                  Etiqueta QR · {locator.ubicacion}
                </h2>
                <p className="text-xs text-slate-500">
                  Ajustada para impresión térmica Zebra o estándar
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar vista QR"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-5 sm:p-6 overflow-y-auto space-y-5 print:p-0 print:overflow-visible print:space-y-0">
              {/* Controles de formato y tamaño de QR */}
              <div className="flex flex-wrap items-center justify-between gap-3 print:hidden">
                <div
                  role="tablist"
                  aria-label="Formato de etiqueta"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 flex-1 min-w-[260px]"
                >
                  {FORMAT_OPTIONS.map((opt) => {
                    const active = format === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setFormat(opt.id)}
                        className={`min-h-[38px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                <div
                  role="tablist"
                  aria-label="Tamaño del código QR"
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100 shrink-0"
                >
                  {(
                    [
                      { id: 'standard', label: 'QR Normal' },
                      { id: 'large', label: 'QR Grande' },
                    ] as const
                  ).map((sz) => {
                    const active = qrSize === sz.id;
                    return (
                      <button
                        key={sz.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setQrSize(sz.id)}
                        className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {sz.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="print:m-0">
                <QrLabelCard
                  ubicacion={locator.ubicacion}
                  rack={locator.rack}
                  format={format}
                  qrSize={qrSize}
                />
              </div>

              <div ref={hiddenCanvasRef} className="hidden" aria-hidden="true">
                <QRCodeCanvas
                  value={targetUrl}
                  size={900}
                  level="M"
                  bgColor="#FFFFFF"
                  fgColor="#000000"
                />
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
                  onClick={() => window.print()}
                  className="min-h-[50px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Imprimir Zebra</span>
                </motion.button>
              </div>

              <button
                type="button"
                onClick={handleCopyUrl}
                className="w-full min-h-[42px] px-4 rounded-xl border border-slate-200 hover:bg-slate-50 text-slate-600 text-xs font-semibold flex items-center justify-center gap-1.5 print:hidden cursor-pointer"
              >
                {copied ? (
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copied ? 'Enlace copiado' : 'Copiar enlace del QR'}</span>
              </button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
