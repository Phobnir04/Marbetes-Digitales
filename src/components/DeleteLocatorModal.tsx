import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Loader2, Trash2 } from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { isLocatorEmpty } from '../utils/validation';

interface DeleteLocatorModalProps {
  locator: Locator | null;
  deleting: boolean;
  error: string | null;
  onCancel: () => void;
  onConfirm: (locator: Locator) => void;
}

export function DeleteLocatorModal({
  locator,
  deleting,
  error,
  onCancel,
  onConfirm,
}: DeleteLocatorModalProps) {
  useEffect(() => {
    if (!locator) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deleting) {
        onCancel();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [locator, deleting, onCancel]);

  const isEmpty = locator ? isLocatorEmpty(locator) : false;

  return (
    <AnimatePresence>
      {locator && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!deleting) onCancel();
            }}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, scale: 0.96, y: 12 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.96, y: 12 }}
            transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-locator-title"
            className="relative z-10 w-full max-w-md bg-white rounded-3xl border border-slate-200 shadow-2xl p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-11 h-11 rounded-2xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                <Trash2 className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <h3 id="delete-locator-title" className="text-base sm:text-lg font-bold text-slate-900">
                  {isEmpty
                    ? `¿Borrar ubicación vacía ${locator.ubicacion}?`
                    : `¿Borrar ${locator.sku} de ${locator.ubicacion}?`}
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 mt-1 leading-relaxed">
                  {isEmpty ? (
                    <>
                      Se eliminará el localizador vacío{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {locator.ubicacion}
                      </span>
                      .
                    </>
                  ) : (
                    <>
                      Se borrarán los datos de{' '}
                      <span className="font-mono font-semibold text-blue-700">{locator.sku}</span>{' '}
                      en{' '}
                      <span className="font-mono font-semibold text-slate-900">
                        {locator.ubicacion}
                      </span>{' '}
                      y sus <strong className="text-slate-900">{locator.movimientosCount} movimientos</strong>.
                    </>
                  )}
                </p>
              </div>
            </div>

            {!isEmpty && (
              <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-2 gap-3 text-xs">
                <div>
                  <p className="text-slate-500">Saldo actual</p>
                  <p className="font-mono text-sm font-bold text-slate-900 tabular-nums mt-0.5">
                    {locator.saldoActual} pzs
                  </p>
                </div>
                <div>
                  <p className="text-slate-500">Responsable fijo</p>
                  <p className="font-semibold text-slate-900 break-words mt-0.5">
                    {locator.responsableFijo || 'Sin asignar'}
                  </p>
                </div>
                {locator.descripcion && (
                  <div className="col-span-2 pt-2 border-t border-slate-200/80">
                    <p className="text-slate-500">Descripción del producto</p>
                    <p className="text-slate-800 break-words mt-0.5">
                      {locator.descripcion}
                    </p>
                  </div>
                )}
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-start gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <span>{error}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row items-stretch sm:items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={deleting}
                onClick={onCancel}
                className="min-h-[44px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-sm font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <motion.button
                type="button"
                disabled={deleting}
                whileTap={{ scale: 0.97 }}
                onClick={() => onConfirm(locator)}
                className="min-h-[44px] px-4 rounded-xl bg-rose-600 hover:bg-rose-700 disabled:opacity-60 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
              >
                {deleting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Borrando...</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Sí, borrar datos</span>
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
