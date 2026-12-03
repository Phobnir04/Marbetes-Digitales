import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ArrowLeftRight, ShieldAlert, X } from 'lucide-react';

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
                      ? 'bg-rose-50 text-rose-700'
                      : 'bg-blue-50 text-blue-700'
                  }`}
                >
                  {isBlocked ? (
                    <ShieldAlert className="w-5 h-5" />
                  ) : (
                    <ArrowLeftRight className="w-5 h-5" />
                  )}
                </div>
                <h2
                  id="switch-locator-title"
                  className="text-base sm:text-lg font-bold text-slate-900 truncate"
                >
                  {isBlocked
                    ? 'Cambio de localizador bloqueado'
                    : '¿Cambiar de localizador?'}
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
                  <span className="font-mono font-bold text-slate-900 truncate block">
                    {state.currentLabel}
                  </span>
                </div>
                <span aria-hidden="true" className="text-slate-400 font-mono">
                  →
                </span>
                <div className="min-w-0 text-right">
                  <span className="text-slate-500 block text-[11px]">Destino escaneado</span>
                  <span className="font-mono font-bold text-blue-700 truncate block">
                    {state.targetLabel}
                  </span>
                </div>
              </div>

              {isBlocked ? (
                <div
                  id="switch-locator-desc"
                  className="p-4 rounded-2xl bg-rose-50 border border-rose-200 text-rose-900 text-sm leading-relaxed flex items-start gap-3"
                >
                  <AlertTriangle className="w-5 h-5 text-rose-600 shrink-0 mt-0.5" />
                  <p>
                    Aún tienes cambios de{' '}
                    <strong>
                      {state.reason === 'ajuste' ? 'ajuste' : 'descuento'}
                    </strong>{' '}
                    sin guardar en <strong className="font-mono">{state.currentLabel}</strong>.
                    Guarda o limpia los campos antes de cambiar al localizador{' '}
                    <strong className="font-mono">{state.targetLabel}</strong>.
                  </p>
                </div>
              ) : (
                <p id="switch-locator-desc" className="text-sm text-slate-600 leading-relaxed">
                  Estás consultando el localizador{' '}
                  <strong className="font-mono text-slate-900">{state.currentLabel}</strong>.
                  ¿Estás seguro de que deseas cambiar al localizador{' '}
                  <strong className="font-mono text-slate-900">{state.targetLabel}</strong>?
                </p>
              )}

              {isBlocked ? (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.98 }}
                  onClick={onCancel}
                  className="w-full min-h-[50px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold cursor-pointer"
                >
                  Entendido, seguir en {state.currentLabel}
                </motion.button>
              ) : (
                <div className="grid grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={onCancel}
                    className="min-h-[50px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold cursor-pointer"
                  >
                    Cancelar
                  </button>
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => onConfirmSwitch(state.targetId)}
                    className="min-h-[50px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold whitespace-nowrap truncate cursor-pointer"
                  >
                    Sí, cambiar
                  </motion.button>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
