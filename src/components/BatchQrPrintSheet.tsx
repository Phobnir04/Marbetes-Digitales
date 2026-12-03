import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { QRCodeSVG } from 'qrcode.react';
import { Printer, QrCode, X } from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { buildLocatorQrUrl } from '../utils/qrUrl';
import { EmptyState, Switch } from './ui/Primitives';

interface BatchQrPrintSheetProps {
  open: boolean;
  locators: Locator[];
  onClose: () => void;
}

export function BatchQrPrintSheet({ open, locators, onClose }: BatchQrPrintSheetProps) {
  const [onlyWithStock, setOnlyWithStock] = useState(false);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const printableLocators = useMemo(() => {
    if (!onlyWithStock) return locators;
    return locators.filter((l) => l.saldoActual > 0);
  }, [locators, onlyWithStock]);

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center print:static print:inset-auto print:block">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm print:hidden"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-qr-title"
            className="relative z-10 w-full sm:max-w-4xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden print:static print:max-w-none print:max-h-none print:shadow-none print:border-0 print:overflow-visible"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0 print:hidden">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-200 glass-surface flex flex-wrap items-center justify-between gap-3 print:hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="batch-qr-title" className="text-lg font-bold text-slate-900">
                    Impresión por lote · Etiquetas Rack A
                  </h2>
                  <p className="text-xs text-slate-500">
                    {printableLocators.length} etiquetas listas para imprimir en hoja carta/A4
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-4">
                <Switch
                  checked={onlyWithStock}
                  onChange={setOnlyWithStock}
                  label="Solo con saldo"
                />

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={printableLocators.length === 0}
                  onClick={() => window.print()}
                  className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Imprimir ({printableLocators.length})</span>
                </motion.button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar impresión por lote"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <div className="p-6 overflow-y-auto print:p-0 print:overflow-visible">
              {printableLocators.length === 0 ? (
                <div className="print:hidden">
                  <EmptyState
                    icon={<QrCode className="w-6 h-6" />}
                    title="No hay etiquetas que coincidan"
                    description="Todos los localizadores seleccionados están agotados o filtrados."
                    actionLabel="Incluir agotados"
                    onAction={() => setOnlyWithStock(false)}
                  />
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4">
                  {printableLocators.map((loc) => (
                    <div
                      key={loc.id}
                      className="rounded-2xl border-2 border-slate-900 overflow-hidden bg-white break-inside-avoid"
                    >
                      <div className="bg-slate-900 text-white px-4 py-3 text-center">
                        <p className="text-[11px] font-semibold text-blue-300">
                          Hoja de Marbete QR · Rack A
                        </p>
                        <p className="font-mono text-3xl font-bold tracking-tight mt-0.5">
                          {loc.ubicacion}
                        </p>
                      </div>

                      <div className="p-4 flex flex-col items-center text-center">
                        <p className="text-xs font-semibold text-slate-700 mb-3">
                          Escanea para consultar el marbete digital
                        </p>
                        <div className="p-2 bg-white rounded-xl border border-slate-200">
                          <QRCodeSVG
                            value={buildLocatorQrUrl(loc.id)}
                            size={196}
                            level="M"
                            bgColor="#FFFFFF"
                            fgColor="#0F172A"
                          />
                        </div>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
