import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, CheckCheck, MapPin, ShieldAlert } from 'lucide-react';
import type { WarehouseActivityEvent } from '../types/warehouse';
import { normalizeUbicacion, UBICACION_REGEX } from '../utils/validation';

interface BlockingRelocationAlertModalProps {
  alerts: WarehouseActivityEvent[];
  onAcknowledge: (eventId: string, openUbicacion?: string) => void;
}

function formatAlertDateTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function BlockingRelocationAlertModal({
  alerts,
  onAcknowledge,
}: BlockingRelocationAlertModalProps) {
  const current = alerts[0] ?? null;

  useEffect(() => {
    if (!current) return;
    const blockEscape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    document.addEventListener('keydown', blockEscape, true);
    return () => document.removeEventListener('keydown', blockEscape, true);
  }, [current]);

  const normalizedUbicacion = current?.ubicacion
    ? normalizeUbicacion(current.ubicacion)
    : '';
  const canOpenDestination = Boolean(
    normalizedUbicacion && UBICACION_REGEX.test(normalizedUbicacion)
  );

  return (
    <AnimatePresence>
      {current && (
        <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
          {/* Fondo bloqueante: no permite cerrar tocando fuera */}
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            aria-hidden="true"
            className="fixed inset-0 bg-slate-950/75 backdrop-blur-sm"
          />

          <motion.div
            key={current.id}
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.95, y: 12 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="blocking-relocation-alert-title"
            aria-describedby="blocking-relocation-alert-desc"
            className="relative z-10 w-full max-w-md max-h-[90vh] overflow-y-auto bg-white rounded-3xl border-2 border-amber-400 shadow-2xl p-5 sm:p-6 space-y-4"
          >
            <div className="flex items-start gap-3">
              <div className="w-12 h-12 rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
                <ShieldAlert className="w-6 h-6" />
              </div>

              <div className="min-w-0 flex-1 space-y-1">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-[11px] font-bold uppercase tracking-wide text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-lg">
                    Aviso obligatorio
                  </span>
                  {alerts.length > 1 && (
                    <span className="font-mono text-xs font-bold text-slate-600">
                      1 de {alerts.length} alertas
                    </span>
                  )}
                </div>

                <h2
                  id="blocking-relocation-alert-title"
                  className="text-base sm:text-lg font-bold text-slate-900 leading-snug"
                >
                  Cambio de localizador por otro picker
                </h2>
              </div>
            </div>

            <div
              id="blocking-relocation-alert-desc"
              className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs sm:text-sm font-semibold leading-relaxed break-words"
            >
              {current.summary}
            </div>

            <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200 grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <p className="text-slate-500">Realizado por</p>
                <p className="font-bold text-slate-900 break-words mt-0.5">
                  {current.actorName || 'Picker'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Responsable del origen</p>
                <p className="font-bold text-slate-900 break-words mt-0.5">
                  {current.responsableFijo || 'Sin asignar'}
                </p>
              </div>
              {current.sku && (
                <div>
                  <p className="text-slate-500">SKU movido</p>
                  <p className="font-mono font-bold text-blue-700 break-all mt-0.5">
                    {current.sku}
                  </p>
                </div>
              )}
              <div>
                <p className="text-slate-500">Fecha y hora</p>
                <p className="font-mono font-semibold text-slate-800 tabular-nums mt-0.5">
                  {formatAlertDateTime(current.createdAt)}
                </p>
              </div>
            </div>

            <div className="flex items-start gap-2 text-xs text-slate-600 leading-snug">
              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
              <span>
                Esta ventana no puede ignorarse. Confirma que estás enterado del cambio
                para continuar operando.
              </span>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              <motion.button
                type="button"
                whileTap={{ scale: 0.98 }}
                onClick={() => onAcknowledge(current.id)}
                className="w-full min-h-[48px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-bold flex items-center justify-center gap-2 cursor-pointer"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Entendido, estoy al tanto</span>
              </motion.button>

              {canOpenDestination && (
                <button
                  type="button"
                  onClick={() => onAcknowledge(current.id, normalizedUbicacion)}
                  className="w-full min-h-[44px] px-4 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                >
                  <MapPin className="w-4 h-4" />
                  <span>Entendido e ir a {normalizedUbicacion}</span>
                </button>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
