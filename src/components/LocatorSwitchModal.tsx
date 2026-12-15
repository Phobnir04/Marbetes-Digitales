import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ArrowLeftRight, X } from 'lucide-react';

export interface LocatorSwitchDialogState {
  mode: 'confirm' | 'blocked';
  currentLabel: string;
  targetId: string;
  targetLabel: string;
  reason?: 'descuento' | 'ajuste';
}

interface LocatorSwitchModalProps {
  state: LocatorSwitchDialogState | null;
  onCancel: () => void;
  onConfirmSwitch: (targetId: string) => void;
}

export function LocatorSwitchModal({
  state,
  onCancel,
  onConfirmSwitch,
}: LocatorSwitchModalProps) {
  useEffect(() => {
    if (!state) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [state, onCancel]);

  const isBlocked = state?.mode === 'blocked';

  return (
    <AnimatePresence>
      {state && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.18 }}
            onClick={onCancel}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="switch-locator-title"
            aria-describedby="switch-locator-desc"
            className="relative z-10 w-full sm:max-w-md bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 overflow-hidden"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div
                  className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
                    isBlocked
                      ? 'bg-amber-50 text-amber-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}
                >
                  {isBlocked ? (
                    <AlertTriangle className="w-5 h-5" />
                  ) : (
                    <ArrowLeftRight className="w-5 h-5" />
                  )}
                </div>
                <h2
                  id="switch-locator-title"
                  className="text-base sm:text-lg font-bold text-slate-900 leading-snug break-words"
                >
                  {isBlocked
                    ? `Cambios sin guardar en ${state.currentLabel}`
                    : `¿Abrir ${state.targetLabel}?`}
                </h2>
              </div>

              <button
                type="button"
                onClick={onCancel}
                aria-label="Cerrar aviso"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-5">
              <div className="flex items-center justify-between gap-2 px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200 text-xs sm:text-sm">
                <div className="min-w-0">
                  <span className="text-slate-500 block text-[11px]">Actual</span>
                  <span className="font-mono font-bold text-slate-900 break-all block">
                    {state.currentLabel}
                  </span>
                </div>
                <span aria-hidden="true" className="text-slate-400 font-mono shrink-0">
                  →
                </span>
                <div className="min-w-0 text-right">
                  <span className="text-slate-500 block text-[11px]">Siguiente</span>
                  <span className="font-mono font-bold text-blue-700 break-all block">
                    {state.targetLabel}
                  </span>
                </div>
              </div>

              <p id="switch-locator-desc" className="text-sm text-slate-600 leading-relaxed">
                {isBlocked ? (
                  <>
                    Tienes un{' '}
                    <strong className="text-slate-900">
                      {state.reason === 'ajuste' ? 'ajuste' : 'descuento'}
                    </strong>{' '}
                    sin guardar en <strong className="font-mono text-slate-900">{state.currentLabel}</strong>.
                    Si sales ahora, se borrarán esos datos.
                  </>
                ) : (
                  <>
                    Saldrás de{' '}
                    <strong className="font-mono text-slate-900">{state.currentLabel}</strong>{' '}
                    para ver{' '}
                    <strong className="font-mono text-slate-900">{state.targetLabel}</strong>.
                  </>
                )}
              </p>

              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={onCancel}
                  className="min-h-[48px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold cursor-pointer"
                >
                  Volver a {state.currentLabel}
                </button>
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={() => onConfirmSwitch(state.targetId)}
                  className={`min-h-[48px] px-4 rounded-xl text-white text-sm font-semibold leading-snug text-center cursor-pointer ${
                    isBlocked
                      ? 'bg-amber-600 hover:bg-amber-700'
                      : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  {isBlocked ? 'Descartar y abrir' : 'Sí, abrir'}
                </motion.button>
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
