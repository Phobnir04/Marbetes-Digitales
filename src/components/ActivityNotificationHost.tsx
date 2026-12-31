import { AnimatePresence, motion } from 'motion/react';
import { X } from 'lucide-react';
import type { RackLetter, WarehouseActivityEvent } from '../types/warehouse';
import { getActivityEventMeta } from '../utils/activityEvents';
import {
  ID_REGEX,
  isValidRackLetter,
  normalizeUbicacion,
  UBICACION_REGEX,
} from '../utils/validation';
import { MOTION_EASE, SPRING_POP } from '../utils/motionTokens';
import {
  ActivityEventIcon,
  activityIconContainerClass,
} from './NotificationsCenterPopover';
import { Badge } from './ui/Primitives';

export interface ActivityToastItem {
  toastId: string;
  event: WarehouseActivityEvent;
  isPersonalAssignment: boolean;
}

interface ActivityNotificationHostProps {
  items: ActivityToastItem[];
  onDismiss: (toastId: string) => void;
  onOpenLocation?: (ubicacion: string) => void;
  onOpenRack?: (rack: RackLetter) => void;
}

function formatShortTime(iso: string): string {
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleTimeString('es-MX', {
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return '';
  }
}

export function ActivityNotificationHost({
  items,
  onDismiss,
  onOpenLocation,
  onOpenRack,
}: ActivityNotificationHostProps) {
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-3 left-3 right-3 md:top-auto md:bottom-6 md:left-6 md:right-auto md:w-[356px] z-40 flex flex-col gap-2 pointer-events-none print:hidden"
    >
      <AnimatePresence mode="popLayout">
        {items.map(({ toastId, event, isPersonalAssignment }) => {
          const isDeletedEvent =
            event.eventType === 'delete' || event.eventType === 'delete_range';
          const normalizedLoc = event.ubicacion
            ? normalizeUbicacion(event.ubicacion)
            : '';
          const isSingleLocation = Boolean(
            normalizedLoc &&
              (UBICACION_REGEX.test(normalizedLoc) || ID_REGEX.test(event.ubicacion))
          );

          const canOpenSingle = Boolean(
            !isDeletedEvent && onOpenLocation && isSingleLocation
          );
          const cleanRack = event.rack.trim().toUpperCase();
          const canOpenRack = Boolean(
            !isDeletedEvent &&
              !canOpenSingle &&
              onOpenRack &&
              isValidRackLetter(cleanRack)
          );

          const timeLabel = formatShortTime(event.createdAt);
          const metaParts = [
            event.actorName ? `Por ${event.actorName}` : null,
            isPersonalAssignment
              ? 'Tu ubicación'
              : event.responsableFijo
                ? `Resp. ${event.responsableFijo}`
                : null,
            timeLabel || null,
          ].filter(Boolean);

          const meta = getActivityEventMeta(event);

          return (
            <motion.div
              key={toastId}
              layout
              drag="x"
              dragConstraints={{ left: -120, right: 120 }}
              dragElastic={0.18}
              onDragEnd={(_, info) => {
                if (Math.abs(info.offset.x) > 70 || Math.abs(info.velocity.x) > 300) {
                  onDismiss(toastId);
                }
              }}
              initial={{ opacity: 0, y: 12, scale: 0.94, filter: 'blur(4px)' }}
              animate={{ opacity: 1, y: 0, scale: 1, filter: 'blur(0px)' }}
              exit={{
                opacity: 0,
                y: 8,
                scale: 0.96,
                filter: 'blur(3px)',
                transition: { duration: 0.14, ease: MOTION_EASE.snappy },
              }}
              transition={SPRING_POP}
              className="pointer-events-auto relative overflow-hidden glass-panel-elevated rounded-2xl px-3.5 py-2.5 flex items-center gap-3"
            >
              <div
                className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 ${
                  isPersonalAssignment
                    ? 'bg-amber-50 text-amber-700 border border-amber-200/70'
                    : activityIconContainerClass(meta.tone)
                }`}
              >
                <ActivityEventIcon iconKey={meta.iconKey} className="w-4 h-4" />
              </div>

              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center flex-wrap gap-1.5">
                  <Badge tone={isPersonalAssignment ? 'warning' : meta.tone}>
                    {meta.shortLabel}
                  </Badge>
                  {isPersonalAssignment && <Badge tone="warning">Tu ubicación</Badge>}
                </div>
                <p className="text-xs sm:text-sm font-semibold text-slate-900 leading-snug break-words">
                  {event.summary}
                </p>
                {metaParts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500 mt-0.5 tabular-nums">
                    {metaParts.map((part) => (
                      <span key={part} className="break-words">
                        {part}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-1 shrink-0">
                {canOpenSingle && (
                  <button
                    type="button"
                    onClick={() => {
                      onDismiss(toastId);
                      onOpenLocation?.(normalizedLoc || event.ubicacion);
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap cursor-pointer"
                  >
                    Ver
                  </button>
                )}
                {canOpenRack && isValidRackLetter(cleanRack) && (
                  <button
                    type="button"
                    onClick={() => {
                      onDismiss(toastId);
                      onOpenRack?.(cleanRack);
                    }}
                    className="min-h-[36px] px-2.5 rounded-lg text-xs font-semibold text-blue-700 hover:bg-blue-50 whitespace-nowrap cursor-pointer"
                  >
                    Rack {cleanRack}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => onDismiss(toastId)}
                  aria-label="Cerrar aviso"
                  className="min-w-[36px] min-h-[36px] rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>

              <motion.span
                initial={{ scaleX: 1 }}
                animate={{ scaleX: 0 }}
                transition={{ duration: 4.8, ease: 'linear' }}
                className={`absolute bottom-0 left-0 right-0 h-0.5 origin-left ${
                  isPersonalAssignment ? 'bg-amber-500/70' : 'bg-blue-600/55'
                }`}
              />
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
