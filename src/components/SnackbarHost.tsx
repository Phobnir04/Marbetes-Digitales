import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react';
import type { SnackbarMessage } from '../types/warehouse';

interface SnackbarHostProps {
  messages: SnackbarMessage[];
  onDismiss: (id: string) => void;
}

export function SnackbarHost({ messages, onDismiss }: SnackbarHostProps) {
  return (
    <div
      aria-live="polite"
      className="fixed top-4 md:top-20 left-4 right-4 md:left-auto md:right-6 md:w-96 z-50 flex flex-col gap-2 pointer-events-none"
    >
      <AnimatePresence mode="popLayout">
        {messages.map((msg) => {
          const isSuccess = msg.type === 'success';
          const isError = msg.type === 'error';
          return (
            <motion.div
              key={msg.id}
              layout
              drag="x"
              dragConstraints={{ left: 0, right: 140 }}
              dragElastic={0.2}
              onDragEnd={(_, info) => {
                if (info.offset.x > 70 || info.velocity.x > 300) {
                  onDismiss(msg.id);
                }
              }}
              initial={{ opacity: 0, y: -16, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, x: 40, scale: 0.95 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className={`pointer-events-auto relative overflow-hidden flex items-center gap-3 px-4 py-3.5 rounded-2xl border shadow-xl backdrop-blur-md ${
                isSuccess
                  ? 'bg-slate-900/95 text-white border-slate-800'
                  : isError
                    ? 'bg-rose-950/95 text-white border-rose-800'
                    : 'bg-white/95 text-slate-900 border-slate-200'
              }`}
            >
              <span className="shrink-0">
                {isSuccess ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-400" />
                ) : isError ? (
                  <AlertCircle className="w-5 h-5 text-rose-400" />
                ) : (
                  <Info className="w-5 h-5 text-blue-600" />
                )}
              </span>
              <p className="text-sm font-medium flex-1 leading-snug">{msg.text}</p>
              <button
                type="button"
                onClick={() => onDismiss(msg.id)}
                aria-label="Cerrar notificación"
                className="min-w-[36px] min-h-[36px] flex items-center justify-center rounded-lg opacity-75 hover:opacity-100 transition-opacity cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>

              <motion.span
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 3.8, ease: 'linear' }}
                className={`absolute bottom-0 left-0 right-0 h-0.5 origin-left ${
                  isSuccess
                    ? 'bg-emerald-400/70'
                    : isError
                      ? 'bg-rose-400/70'
                      : 'bg-blue-600/60'
                }`}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
