import { motion } from 'motion/react';
import { ChevronRight } from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { formatCaducidadDisplay, getExpirationStatus } from '../utils/expiration';
import { isLocatorEmpty } from '../utils/validation';
import { Badge } from './ui/Primitives';

interface LocatorCardProps {
  ubicacion: string;
  items: Locator[];
  onOpenMarbete: (locator: Locator) => void;
  index: number;
}

export function LocatorCard({ ubicacion, items, onOpenMarbete, index }: LocatorCardProps) {
  if (items.length === 1) {
    const locator = items[0];
    const isEmpty = isLocatorEmpty(locator);
    const exp = getExpirationStatus(locator.caducidad);
    const isDepleted = !isEmpty && locator.saldoActual === 0;
    const metaParts = [
      locator.lote ? `Lote ${locator.lote}` : '',
      locator.talla ? `Talla ${locator.talla}` : '',
      locator.caducidad ? `Cad. ${formatCaducidadDisplay(locator.caducidad)}` : '',
    ].filter(Boolean);

    if (isEmpty) {
      return (
        <motion.button
          type="button"
          layout
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{
            duration: 0.2,
            delay: Math.min(index * 0.02, 0.16),
            ease: [0.16, 1, 0.3, 1],
          }}
          onClick={() => onOpenMarbete(locator)}
          className="w-full text-left glass-panel rounded-2xl border-dashed border-slate-300/90 hover:border-blue-400 p-4 sm:p-6 flex items-center justify-between gap-4 transition-colors cursor-pointer group"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
              <span className="font-mono text-lg sm:text-xl font-bold text-slate-900 tracking-tight tabular-nums group-hover:text-blue-700 transition-colors">
                {locator.ubicacion}
              </span>
              <span className="text-slate-300" aria-hidden="true">
                /
              </span>
              <span className="text-sm font-medium text-slate-400">
                Sin SKU asignado
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 leading-relaxed">
              {locator.descripcion && (
                <span className="text-slate-600 break-words">{locator.descripcion}</span>
              )}
              <span className="break-words">
                {locator.responsableFijo
                  ? `Resp. ${locator.responsableFijo}`
                  : 'Pendiente de llenar'}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2.5 shrink-0">
            <span className="text-xs font-semibold text-slate-400">Vacío</span>
            <ChevronRight
              className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-transform duration-150 group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </div>
        </motion.button>
      );
    }

    return (
      <motion.button
        type="button"
        layout
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        exit={{ opacity: 0, y: -8 }}
        transition={{
          duration: 0.2,
          delay: Math.min(index * 0.025, 0.2),
          ease: [0.16, 1, 0.3, 1],
        }}
        onClick={() => onOpenMarbete(locator)}
        className={`w-full text-left glass-panel glass-interactive rounded-2xl p-4 sm:p-6 flex flex-col gap-3 cursor-pointer group ${
          exp.status === 'expired' || isDepleted
            ? 'border-rose-300/90 hover:border-rose-400'
            : exp.status === 'soon'
              ? 'border-amber-300/90 hover:border-amber-400'
              : 'hover:border-blue-300/80'
        }`}
      >
        <div className="w-full flex items-center justify-between gap-4">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
            <span className="font-mono text-lg sm:text-xl font-bold text-slate-900 tracking-tight tabular-nums group-hover:text-blue-700 transition-colors">
              {locator.ubicacion}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              /
            </span>
            <span className="font-mono text-sm sm:text-base font-semibold text-blue-700 break-all">
              {locator.sku}
            </span>

            {isDepleted && <Badge tone="danger">Agotado</Badge>}
            {exp.status === 'expired' && <Badge tone="danger">{exp.label}</Badge>}
            {exp.status === 'soon' && <Badge tone="warning">{exp.label}</Badge>}
          </div>

          <p
            className={`text-xs sm:text-sm leading-snug break-words ${
              locator.descripcion ? 'text-slate-700 font-medium' : 'text-slate-400 italic'
            }`}
          >
            {locator.descripcion || 'Sin descripción de producto'}
          </p>

          {(metaParts.length > 0 || locator.responsableFijo) && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-slate-500 leading-relaxed">
              {metaParts.map((part) => (
                <span key={part} className="break-words">
                  {part}
                </span>
              ))}
              {locator.responsableFijo && (
                <span className="text-slate-600 font-medium break-words">
                  Resp. {locator.responsableFijo}
                </span>
              )}
            </div>
          )}
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          <div className="text-right">
            <p
              className={`font-mono text-xl sm:text-2xl font-bold tabular-nums leading-tight ${
                isDepleted ? 'text-rose-700' : 'text-slate-900'
              }`}
            >
              {locator.saldoActual}
            </p>
            <p className="font-mono text-[11px] text-slate-400 tabular-nums">
              de {locator.cantidadInicial} pzs
            </p>
          </div>
          <ChevronRight
            className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-transform duration-150 group-hover:translate-x-0.5"
            aria-hidden="true"
          />
        </div>
        </div>
        {locator.cantidadInicial > 0 && (
          <div className="stock-meter-track" aria-hidden="true">
            <motion.div
              initial={{ scaleX: 0 }}
              animate={{
                scaleX: Math.max(0, Math.min(1, locator.saldoActual / locator.cantidadInicial)),
              }}
              transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
              className={`h-full w-full origin-left rounded-full ${
                exp.status === 'expired' || isDepleted
                  ? 'bg-rose-500'
                  : exp.status === 'soon'
                    ? 'bg-amber-500'
                    : 'bg-blue-600'
              }`}
            />
          </div>
        )}
      </motion.button>
    );
  }

  const totalSaldo = items.reduce((sum, l) => sum + l.saldoActual, 0);
  const totalInicial = items.reduce((sum, l) => sum + l.cantidadInicial, 0);
  const hasAlert = items.some(
    (l) => !isLocatorEmpty(l) && (l.saldoActual === 0 || getExpirationStatus(l.caducidad).status === 'expired')
  );
  const hasSoon =
    !hasAlert && items.some((l) => !isLocatorEmpty(l) && getExpirationStatus(l.caducidad).status === 'soon');

  const uniqueResponsables = Array.from(
    new Set(items.map((l) => l.responsableFijo.trim()).filter(Boolean))
  );

  return (
    <motion.div
      layout
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -8 }}
      transition={{
        duration: 0.2,
        delay: Math.min(index * 0.025, 0.2),
        ease: [0.16, 1, 0.3, 1],
      }}
      className={`glass-panel rounded-2xl p-4 sm:p-6 space-y-4 ${
        hasAlert
          ? 'border-rose-300/90'
          : hasSoon
            ? 'border-amber-300/90'
            : ''
      }`}
    >
      <div className="flex items-center justify-between gap-4">
        <div className="min-w-0">
          <div className="flex items-center flex-wrap gap-x-2.5 gap-y-0.5">
            <span className="font-mono text-lg sm:text-xl font-bold text-slate-900 tracking-tight tabular-nums">
              {ubicacion}
            </span>
            <span className="text-slate-300" aria-hidden="true">
              ·
            </span>
            <span className="text-xs sm:text-sm font-semibold text-blue-700">
              {items.length} SKUs
            </span>
          </div>
          {uniqueResponsables.length > 0 && (
            <p className="text-xs text-slate-500 leading-relaxed break-words mt-0.5">
              Resp. {uniqueResponsables.join(' · ')}
            </p>
          )}
        </div>

        <div className="text-right shrink-0">
          <p className="font-mono text-lg sm:text-xl font-bold text-slate-900 tabular-nums leading-tight">
            {totalSaldo}
          </p>
          <p className="font-mono text-[11px] text-slate-400 tabular-nums">
            de {totalInicial} pzs
          </p>
        </div>
      </div>

      {totalInicial > 0 && (
        <div className="stock-meter-track" aria-hidden="true">
          <motion.div
            initial={{ scaleX: 0 }}
            animate={{ scaleX: Math.max(0, Math.min(1, totalSaldo / totalInicial)) }}
            transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
            className={`h-full w-full origin-left rounded-full ${
              hasAlert ? 'bg-rose-500' : hasSoon ? 'bg-amber-500' : 'bg-blue-600'
            }`}
          />
        </div>
      )}

      <div className="divide-y divide-slate-100 border-t border-slate-100">
        {items.map((locator) => {
          const exp = getExpirationStatus(locator.caducidad);
          const isDepleted = locator.saldoActual === 0;
          const metaParts = [
            locator.lote ? `Lote ${locator.lote}` : '',
            locator.talla ? `Talla ${locator.talla}` : '',
            locator.caducidad ? `Cad. ${formatCaducidadDisplay(locator.caducidad)}` : '',
          ].filter(Boolean);

          return (
            <button
              key={locator.id}
              type="button"
              onClick={() => onOpenMarbete(locator)}
              className="w-full min-h-[48px] py-3 px-2 -mx-2 flex items-center justify-between gap-3 text-left hover:bg-white/70 rounded-xl transition-colors cursor-pointer group"
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center flex-wrap gap-x-2 gap-y-0.5">
                  <span className="font-mono text-sm sm:text-base font-semibold text-blue-700 group-hover:underline break-all">
                    {locator.sku}
                  </span>
                  {isDepleted && <Badge tone="danger">Agotado</Badge>}
                  {exp.status === 'expired' && <Badge tone="danger">{exp.label}</Badge>}
                  {exp.status === 'soon' && <Badge tone="warning">{exp.label}</Badge>}
                </div>
                <p
                  className={`text-xs leading-snug break-words mt-0.5 ${
                    locator.descripcion ? 'text-slate-700' : 'text-slate-400 italic'
                  }`}
                >
                  {locator.descripcion || 'Sin descripción de producto'}
                </p>
                {metaParts.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-xs text-slate-500 mt-0.5">
                    {metaParts.map((part) => (
                      <span key={part}>{part}</span>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <div className="text-right font-mono tabular-nums">
                  <span
                    className={`text-base font-bold ${
                      isDepleted ? 'text-rose-700' : 'text-slate-900'
                    }`}
                  >
                    {locator.saldoActual}
                  </span>
                  <span className="text-xs text-slate-400 ml-1">pzs</span>
                </div>
                <ChevronRight
                  className="w-4 h-4 text-slate-300 group-hover:text-blue-600 transition-transform duration-150 group-hover:translate-x-0.5"
                  aria-hidden="true"
                />
              </div>
            </button>
          );
        })}
      </div>
    </motion.div>
  );
}
