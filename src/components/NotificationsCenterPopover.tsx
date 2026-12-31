import { useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  ArrowRightLeft,
  Bell,
  CheckCheck,
  Edit3,
  MinusCircle,
  PlusCircle,
  RefreshCw,
  ShieldAlert,
  SlidersHorizontal,
  Tag,
  Trash2,
  UserCheck,
  AlertTriangle,
} from 'lucide-react';
import type { RackLetter, WarehouseNotificationItem } from '../types/warehouse';
import {
  getActivityEventMeta,
  formatRelativeActivityTime,
  type ActivityIconKey,
} from '../utils/activityEvents';
import {
  ID_REGEX,
  isValidRackLetter,
  normalizeUbicacion,
  UBICACION_REGEX,
} from '../utils/validation';
import { Badge, Popover } from './ui/Primitives';

interface NotificationsCenterPopoverProps {
  notifications: WarehouseNotificationItem[];
  loading: boolean;
  sqlMissing: boolean;
  onRefresh: () => void;
  onMarkAllRead: () => void;
  onMarkRead: (eventId: string) => void;
  onOpenLocation?: (ubicacion: string) => void;
  onOpenRack?: (rack: RackLetter) => void;
}

export function ActivityEventIcon({
  iconKey,
  className = 'w-4 h-4',
}: {
  iconKey: ActivityIconKey;
  className?: string;
}) {
  switch (iconKey) {
    case 'discount':
      return <MinusCircle className={className} />;
    case 'adjustment':
      return <SlidersHorizontal className={className} />;
    case 'relocate':
      return <ArrowRightLeft className={className} />;
    case 'swap':
      return <ArrowLeftRight className={className} />;
    case 'relocate_alert':
      return <ShieldAlert className={className} />;
    case 'create':
      return <PlusCircle className={className} />;
    case 'delete':
      return <Trash2 className={className} />;
    case 'responsible':
      return <UserCheck className={className} />;
    case 'sku':
      return <Tag className={className} />;
    default:
      return <Edit3 className={className} />;
  }
}

export function activityIconContainerClass(tone: ReturnType<typeof getActivityEventMeta>['tone']): string {
  switch (tone) {
    case 'warning':
      return 'bg-amber-50 text-amber-700 border border-amber-200/70';
    case 'danger':
      return 'bg-rose-50 text-rose-700 border border-rose-200/70';
    case 'success':
      return 'bg-emerald-50 text-emerald-700 border border-emerald-200/70';
    case 'info':
      return 'bg-blue-50 text-blue-700 border border-blue-200/70';
    default:
      return 'bg-slate-100 text-slate-600 border border-slate-200/70';
  }
}

export function NotificationsCenterPopover({
  notifications,
  loading,
  sqlMissing,
  onRefresh,
  onMarkAllRead,
  onMarkRead,
  onOpenLocation,
  onOpenRack,
}: NotificationsCenterPopoverProps) {
  const [filterMode, setFilterMode] = useState<'todas' | 'no_leidas'>('todas');

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.isRead || (item.eventType === 'relocate_alert' && !item.isAcknowledged)).length,
    [notifications]
  );

  const visibleItems = useMemo(() => {
    if (filterMode === 'no_leidas') {
      return notifications.filter(
        (item) => !item.isRead || (item.eventType === 'relocate_alert' && !item.isAcknowledged)
      );
    }
    return notifications;
  }, [notifications, filterMode]);

  return (
    <Popover
      ariaLabel="Notificaciones de actividad"
      align="right"
      widthClass="w-[min(92vw,390px)]"
      trigger={
        <button
          type="button"
          aria-label={
            unreadCount > 0
              ? `Notificaciones (${unreadCount} sin leer)`
              : 'Notificaciones'
          }
          className="relative min-w-[44px] min-h-[44px] px-2.5 rounded-xl bg-white/75 hover:bg-white border border-white/80 text-slate-700 hover:text-slate-950 flex items-center justify-center cursor-pointer transition-colors shrink-0"
        >
          <Bell className={`w-4 h-4 ${unreadCount > 0 ? 'text-blue-700' : ''}`} />
          {unreadCount > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-mono font-bold tabular-nums flex items-center justify-center ring-2 ring-white shadow-sm"
            >
              {unreadCount > 99 ? '99+' : unreadCount}
            </span>
          )}
        </button>
      }
    >
      {(close) => (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-100">
            <div className="min-w-0">
              <p className="text-sm font-bold text-slate-900">Notificaciones</p>
              <p className="text-[11px] text-slate-500">
                {sqlMissing
                  ? 'Requiere activación en Supabase'
                  : unreadCount > 0
                    ? `${unreadCount} ${unreadCount === 1 ? 'pendiente' : 'pendientes'} por revisar`
                    : 'Todo al día'}
              </p>
            </div>
            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={onRefresh}
                disabled={loading}
                aria-label="Actualizar notificaciones"
                className="min-w-[34px] min-h-[34px] rounded-lg text-slate-500 hover:text-slate-900 hover:bg-slate-100 flex items-center justify-center cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
              </button>
              {!sqlMissing && unreadCount > 0 && (
                <button
                  type="button"
                  onClick={onMarkAllRead}
                  className="min-h-[34px] px-2.5 rounded-lg text-[11px] font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-1 cursor-pointer whitespace-nowrap"
                >
                  <CheckCheck className="w-3.5 h-3.5" />
                  <span>Marcar leídas</span>
                </button>
              )}
            </div>
          </div>

          {sqlMissing ? (
            <div
              role="alert"
              className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950 text-xs leading-relaxed flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Bandeja pendiente de activar</p>
                <p className="text-amber-900/90 mt-0.5">
                  Ejecuta <span className="font-mono font-semibold">sql/activity_and_notifications.sql</span> en el SQL Editor de Supabase para que las alertas y avisos lleguen a cada usuario designado.
                </p>
              </div>
            </div>
          ) : (
            <>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setFilterMode('todas')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    filterMode === 'todas'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Todas ({notifications.length})
                </button>
                <button
                  type="button"
                  onClick={() => setFilterMode('no_leidas')}
                  className={`min-h-[32px] px-3 rounded-lg text-xs font-semibold cursor-pointer transition-colors ${
                    filterMode === 'no_leidas'
                      ? 'bg-slate-900 text-white'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  Sin leer ({unreadCount})
                </button>
              </div>

              <div className="max-h-[340px] overflow-y-auto divide-y divide-slate-100 pr-0.5">
                {visibleItems.length === 0 ? (
                  <div className="py-8 text-center">
                    <Bell className="w-6 h-6 text-slate-300 mx-auto mb-2" />
                    <p className="text-xs font-semibold text-slate-600">
                      {filterMode === 'no_leidas'
                        ? 'No tienes notificaciones sin leer'
                        : 'Sin notificaciones recientes'}
                    </p>
                    <p className="text-[11px] text-slate-400 mt-0.5">
                      Los traspasos, descuentos y alertas dirigidas a ti aparecerán aquí.
                    </p>
                  </div>
                ) : (
                  visibleItems.map((item) => {
                    const meta = getActivityEventMeta(item);
                    const isUnread =
                      !item.isRead ||
                      (item.eventType === 'relocate_alert' && !item.isAcknowledged);
                    const normalizedLoc = item.ubicacion
                      ? normalizeUbicacion(item.ubicacion)
                      : '';
                    const isSingleLocation = Boolean(
                      normalizedLoc &&
                        (UBICACION_REGEX.test(normalizedLoc) || ID_REGEX.test(item.ubicacion))
                    );
                    const cleanRack = item.rack.trim().toUpperCase();
                    const canOpenSingle = Boolean(
                      !meta.isDeletion && onOpenLocation && isSingleLocation
                    );
                    const canOpenRack = Boolean(
                      !meta.isDeletion && !canOpenSingle && onOpenRack && isValidRackLetter(cleanRack)
                    );

                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => {
                          if (!item.isRead) {
                            onMarkRead(item.id);
                          }
                          if (canOpenSingle) {
                            close();
                            onOpenLocation?.(normalizedLoc || item.ubicacion);
                          } else if (canOpenRack && isValidRackLetter(cleanRack)) {
                            close();
                            onOpenRack?.(cleanRack);
                          }
                        }}
                        className={`w-full py-2.5 px-2 -mx-1 rounded-xl text-left flex items-start gap-2.5 transition-colors cursor-pointer ${
                          isUnread
                            ? 'bg-blue-50/55 hover:bg-blue-50'
                            : 'hover:bg-slate-50'
                        }`}
                      >
                        <div
                          className={`w-8 h-8 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${activityIconContainerClass(meta.tone)}`}
                        >
                          <ActivityEventIcon iconKey={meta.iconKey} className="w-4 h-4" />
                        </div>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="flex items-center flex-wrap gap-1.5">
                            <Badge tone={meta.tone}>{meta.shortLabel}</Badge>
                            {item.isPersonal && (
                              <Badge tone="warning">Tu ubicación</Badge>
                            )}
                            {isUnread && (
                              <span
                                aria-label="Sin leer"
                                className="w-1.5 h-1.5 rounded-full bg-blue-600 shrink-0"
                              />
                            )}
                          </div>
                          <p className="text-xs font-semibold text-slate-900 leading-snug break-words">
                            {item.summary}
                          </p>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-slate-500">
                            {item.actorName && <span>Por {item.actorName}</span>}
                            {item.createdAt && (
                              <span className="font-mono tabular-nums">
                                · {formatRelativeActivityTime(item.createdAt)}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>
                    );
                  })
                )}
              </div>
            </>
          )}
        </div>
      )}
    </Popover>
  );
}
