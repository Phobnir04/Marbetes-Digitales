import { useRef, useState } from 'react';
import { motion } from 'motion/react';
import { ChevronRight, Pencil, QrCode, UserCheck } from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { getExpirationStatus } from '../utils/expiration';
import { Badge } from './ui/Primitives';

interface LocatorCardProps {
  locator: Locator;
  canEdit: boolean;
  canGenerateQr: boolean;
  compact?: boolean;
  onViewDetail: (locator: Locator) => void;
  onEdit: (locator: Locator) => void;
  onShowQr: (locator: Locator) => void;
  index: number;
}

export function LocatorCard({
  locator,
  canEdit,
  canGenerateQr,
  compact = false,
  onViewDetail,
  onEdit,
  onShowQr,
  index,
}: LocatorCardProps) {
  const exp = getExpirationStatus(locator.caducidad);
  const isDepleted = locator.saldoActual === 0;
  const hasSwipeActions = canGenerateQr || canEdit;
  const maxRevealWidth = canGenerateQr && canEdit ? 156 : 82;

  const [swipeX, setSwipeX] = useState(0);
  const touchStartRef = useRef<{ x: number; y: number } | null>(null);
  const isSwipingRef = useRef(false);

  const handleTouchStart = (e: React.TouchEvent) => {
    if (!hasSwipeActions) return;
    touchStartRef.current = {
      x: e.touches[0].clientX,
      y: e.touches[0].clientY,
    };
    isSwipingRef.current = false;
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (!hasSwipeActions || !touchStartRef.current) return;
    const dx = e.touches[0].clientX - touchStartRef.current.x;
    const dy = e.touches[0].clientY - touchStartRef.current.y;
    if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12) {
      isSwipingRef.current = true;
      const next = Math.min(0, Math.max(-maxRevealWidth, dx < 0 ? dx : swipeX + dx));
      setSwipeX(next);
    }
  };

  const handleTouchEnd = () => {
    if (!hasSwipeActions) return;
    if (swipeX < -maxRevealWidth * 0.42) {
      setSwipeX(-maxRevealWidth);
    } else {
      setSwipeX(0);
    }
    touchStartRef.current = null;
  };

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 12 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{
        duration: 0.22,
        delay: Math.min(index * 0.03, 0.24),
        ease: [0.16, 1, 0.3, 1],
      }}
      className="relative overflow-hidden rounded-2xl"
    >
      {/* Acciones por deslizamiento exclusivas de móvil/handheld (< lg), sin duplicar botones en pantalla */}
      {hasSwipeActions && (
        <div
          aria-hidden={swipeX === 0}
          className="lg:hidden absolute inset-y-0 right-0 flex items-stretch gap-1.5 p-1.5 bg-slate-100 rounded-r-2xl"
          style={{ width: maxRevealWidth }}
        >
          {canGenerateQr && (
            <button
              type="button"
              tabIndex={swipeX < 0 ? 0 : -1}
              onClick={() => {
                setSwipeX(0);
                onShowQr(locator);
              }}
              aria-label={`Ver código QR de ${locator.ubicacion}`}
              className="flex-1 rounded-xl bg-blue-700 text-white text-xs font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <QrCode className="w-4 h-4" />
              <span>QR</span>
            </button>
          )}
          {canEdit && (
            <button
              type="button"
              tabIndex={swipeX < 0 ? 0 : -1}
              onClick={() => {
                setSwipeX(0);
                onEdit(locator);
              }}
              aria-label={`Editar localizador ${locator.ubicacion}`}
              className="flex-1 rounded-xl bg-slate-900 text-white text-xs font-semibold flex flex-col items-center justify-center gap-1 cursor-pointer"
            >
              <Pencil className="w-4 h-4" />
              <span>Editar</span>
            </button>
          )}
        </div>
      )}

      <motion.article
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        animate={{ x: swipeX }}
        transition={{ type: 'spring', stiffness: 420, damping: 36 }}
        className={`relative z-10 rounded-2xl border bg-white ${
          compact ? 'p-3.5 sm:px-4 sm:py-3' : 'p-4 sm:p-5'
        } flex flex-col lg:flex-row lg:items-center justify-between gap-3 transition-colors ${
          exp.status === 'expired' || isDepleted
            ? 'border-rose-200/90 hover:border-rose-300'
            : exp.status === 'soon'
              ? 'border-amber-200/90 hover:border-amber-300'
              : 'border-slate-200/90 hover:border-slate-300'
        }`}
      >
        <button
          type="button"
          onClick={() => {
            if (isSwipingRef.current) return;
            if (swipeX < 0) {
              setSwipeX(0);
              return;
            }
            onViewDetail(locator);
          }}
          className="min-w-0 flex-1 text-left space-y-1.5 cursor-pointer group"
        >
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
            <span className="font-mono text-lg sm:text-xl font-bold text-slate-900 tracking-tight tabular-nums group-hover:text-blue-700 transition-colors">
              {locator.ubicacion}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="font-mono text-sm sm:text-base font-semibold text-blue-700 truncate">
              {locator.sku}
            </span>

            {isDepleted && <Badge tone="danger">Agotado</Badge>}
            {exp.status === 'expired' && <Badge tone="danger">{exp.label}</Badge>}
            {exp.status === 'soon' && <Badge tone="warning">{exp.label}</Badge>}

            <ChevronRight
              className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-colors ml-auto lg:hidden"
              aria-hidden="true"
            />
          </div>

          {!compact && locator.descripcion && (
            <p className="text-sm text-slate-700 line-clamp-1">{locator.descripcion}</p>
          )}

          {(locator.lote || locator.talla || locator.caducidad) ? (
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs sm:text-sm text-slate-500">
              {locator.lote && (
                <span>
                  Lote <strong className="font-mono font-medium text-slate-700">{locator.lote}</strong>
                </span>
              )}
              {locator.lote && (locator.talla || locator.caducidad) && (
                <span aria-hidden="true">·</span>
              )}
              {locator.talla && (
                <span>
                  Talla <strong className="font-medium text-slate-700">{locator.talla}</strong>
                </span>
              )}
              {locator.talla && locator.caducidad && <span aria-hidden="true">·</span>}
              {locator.caducidad && (
                <span>
                  Cad.{' '}
                  <strong className="font-mono font-medium text-slate-700 tabular-nums">
                    {locator.caducidad}
                  </strong>
                </span>
              )}
            </div>
          ) : (
            <p className="text-xs text-slate-400">Sin lote, caducidad ni talla</p>
          )}

          {!compact && (
            <div className="flex items-center justify-between gap-2 pt-0.5 text-xs text-slate-600">
              <span className="flex items-center gap-1.5 min-w-0">
                <UserCheck className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                <span className="truncate">
                  Responsable: <span className="font-medium text-slate-800">{locator.responsableFijo}</span>
                </span>
              </span>
              {hasSwipeActions && (
                <span className="lg:hidden text-[11px] text-slate-400 shrink-0">
                  ← Desliza
                </span>
              )}
            </div>
          )}
        </button>

        {/* Saldo y acciones inline exclusivas de escritorio (lg:flex), cero duplicados */}
        <div className="flex items-center justify-between lg:justify-end gap-3 pt-2.5 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
          <div className="text-left lg:text-right mr-1">
            <p className="text-xs text-slate-500">
              {isDepleted ? 'Agotado' : 'Saldo actual'}
            </p>
            <p
              className={`font-mono text-xl sm:text-2xl font-bold tabular-nums leading-tight ${
                isDepleted ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {locator.saldoActual}
              <span className="text-xs font-normal text-slate-400 ml-1">
                / {locator.cantidadInicial} pzs
              </span>
            </p>
          </div>

          {(canGenerateQr || canEdit) && (
            <div className="hidden lg:flex items-center gap-2">
              {canGenerateQr && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onShowQr(locator);
                  }}
                  aria-label={`Ver código QR de ${locator.ubicacion}`}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <QrCode className="w-4 h-4" />
                  <span>QR</span>
                </motion.button>
              )}

              {canEdit && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.94 }}
                  onClick={(e) => {
                    e.stopPropagation();
                    onEdit(locator);
                  }}
                  aria-label={`Editar localizador ${locator.ubicacion}`}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Pencil className="w-4 h-4" />
                  <span>Editar</span>
                </motion.button>
              )}
            </div>
          )}
        </div>
      </motion.article>
    </motion.div>
  );
}
