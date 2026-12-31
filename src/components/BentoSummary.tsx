import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  CheckCircle2,
  ChevronRight,
  PackageX,
  ScanLine,
} from 'lucide-react';
import heroBannerImg from '../assets/images/warehouse_hero_banner_1798556535732.jpg';
import type {
  Locator,
  RackLetter,
  WarehouseActivityEvent,
  WarehouseSummaryData,
} from '../types/warehouse';
import {
  formatAbsoluteActivityTime,
  formatRelativeActivityTime,
  getActivityEventMeta,
} from '../utils/activityEvents';
import { formatCaducidadDisplay, getExpirationStatus } from '../utils/expiration';
import {
  ID_REGEX,
  isLocatorEmpty,
  isValidRackLetter,
  normalizeUbicacion,
  UBICACION_REGEX,
} from '../utils/validation';
import {
  ActivityEventIcon,
  activityIconContainerClass,
} from './NotificationsCenterPopover';
import { InventoryHealthPieChart, StockByZoneBarChart } from './ui/Charts';
import { Badge, EmptyState } from './ui/Primitives';

export type RackStockFilterPreset = 'todos' | 'con_saldo' | 'por_vencer' | 'agotados' | 'vacios';

interface BentoSummaryProps {
  locators: Locator[];
  summaryData?: WarehouseSummaryData | null;
  recentEvents?: WarehouseActivityEvent[];
  recentEventsLoading?: boolean;
  recentEventsSqlMissing?: boolean;
  loading: boolean;
  responsibleOnly?: boolean;
  responsibleUserName?: string;
  hideScannerButton?: boolean;
  scannerArmed?: boolean;
  onGoToRack: (presetFilter?: RackStockFilterPreset) => void;
  onOpenMarbete: (locator: Locator) => void;
  onOpenLocation?: (ubicacion: string) => void;
  onOpenRack?: (rack: RackLetter) => void;
  onOpenScanner: () => void;
}

export function BentoSummary({
  locators,
  summaryData,
  recentEvents = [],
  recentEventsLoading = false,
  recentEventsSqlMissing = false,
  loading,
  responsibleOnly = false,
  responsibleUserName,
  hideScannerButton = false,
  scannerArmed = false,
  onGoToRack,
  onOpenMarbete,
  onOpenLocation,
  onOpenRack,
  onOpenScanner,
}: BentoSummaryProps) {
  const [heroImageFailed, setHeroImageFailed] = useState(false);
  const stats = useMemo(() => {
    if (summaryData) {
      return {
        skuCount: summaryData.skuCount,
        emptyCount: summaryData.emptyCount,
        uniqueLocations: summaryData.uniqueLocations,
        totalSaldo: summaryData.totalSaldo,
        totalInicial: summaryData.totalInicial,
        withStockCount: summaryData.withStockCount,
        depletedCount: summaryData.depletedCount,
        expiringCount: summaryData.soonCount + summaryData.expiredCount,
        recent: summaryData.recent,
      };
    }

    const emptyCount = locators.filter((l) => isLocatorEmpty(l)).length;
    const skuCount = locators.length - emptyCount;
    const uniqueLocations = new Set(locators.map((l) => l.ubicacion)).size;
    const totalSaldo = locators.reduce((sum, l) => sum + l.saldoActual, 0);
    const totalInicial = locators.reduce((sum, l) => sum + l.cantidadInicial, 0);
    const withStockCount = locators.filter((l) => l.saldoActual > 0).length;
    const depletedCount = locators.filter(
      (l) => !isLocatorEmpty(l) && l.saldoActual === 0
    ).length;
    const expiringCount = locators.filter(
      (l) => !isLocatorEmpty(l) && getExpirationStatus(l.caducidad).status !== 'ok'
    ).length;

    const recent = [...locators]
      .filter((l) => !isLocatorEmpty(l))
      .sort((a, b) => {
        const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return tB - tA;
      })
      .slice(0, 4);

    return {
      skuCount,
      emptyCount,
      uniqueLocations,
      totalSaldo,
      totalInicial,
      withStockCount,
      depletedCount,
      expiringCount,
      recent,
    };
  }, [locators, summaryData]);

  return (
    <div className="space-y-6">
      <div className="space-y-2">
        <p className="type-meta font-mono text-blue-700/90 font-semibold">
          {responsibleOnly ? 'Vista de responsable' : 'Operación de almacén'}
        </p>
        <h1 className="type-h1 text-slate-900">
          {responsibleOnly ? 'Mi resumen · Racks A–L' : 'Resumen · Racks A–L'}
        </h1>
        {responsibleOnly && responsibleUserName && (
          <p className="text-sm text-slate-600">
            Localizadores a cargo de{' '}
            <span className="font-semibold text-slate-900">{responsibleUserName}</span>
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-6">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-7 glass-hero-dark text-white rounded-3xl p-6 sm:p-8 flex flex-col justify-between relative overflow-hidden"
        >
          {!heroImageFailed && (
            <img
              src={heroBannerImg}
              alt=""
              onError={() => setHeroImageFailed(true)}
              className="absolute inset-0 w-full h-full object-cover object-right opacity-68 pointer-events-none"
            />
          )}
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none bg-gradient-to-r from-slate-950/92 via-slate-900/76 to-slate-900/46"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none"
            style={{
              backgroundImage:
                'radial-gradient(circle at 88% 12%, rgba(56,189,248,0.24), transparent 48%)',
            }}
          />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <div className="space-y-2">
              <p className="type-meta font-medium text-blue-200">
                {responsibleOnly ? 'Mis ubicaciones asignadas' : 'Ubicaciones ocupadas (A–L)'}
              </p>
              <div className="flex items-baseline gap-3">
                <span className="type-kpi-hero text-white">
                  {loading ? '—' : stats.uniqueLocations}
                </span>
                {!responsibleOnly && (
                  <span className="font-mono text-lg text-slate-300/80 tabular-nums">/ 648</span>
                )}
              </div>
              {!loading && (stats.skuCount > 0 || stats.emptyCount > 0) && (
                <p className="type-meta text-slate-200/90 font-mono tabular-nums">
                  {stats.skuCount} {stats.skuCount === 1 ? 'SKU' : 'SKUs'}
                  {stats.emptyCount > 0
                    ? ` · ${stats.emptyCount} ${stats.emptyCount === 1 ? 'vacío' : 'vacíos'}`
                    : ''}
                </p>
              )}
            </div>
            <div className="w-12 h-12 rounded-2xl glass-dark-chip flex items-center justify-center shrink-0">
              <Boxes className="w-5 h-5 text-blue-200" />
            </div>
          </div>

          <div className="relative z-10 mt-8 pt-6 border-t border-white/15 space-y-5">
            {!loading && stats.totalInicial > 0 && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-4 type-meta text-slate-300/90 font-mono tabular-nums">
                  <span>Nivel de surtido disponible</span>
                  <span>
                    {Math.min(100, Math.round((stats.totalSaldo / stats.totalInicial) * 100))}%
                  </span>
                </div>
                <div className="h-1.5 w-full rounded-full bg-white/12 overflow-hidden">
                  <motion.div
                    initial={{ scaleX: 0 }}
                    animate={{
                      scaleX: Math.max(
                        0.02,
                        Math.min(1, stats.totalSaldo / Math.max(1, stats.totalInicial))
                      ),
                    }}
                    transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                    className="h-full w-full origin-left rounded-full bg-gradient-to-r from-blue-400 to-sky-300"
                  />
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex flex-wrap items-center gap-6">
                <div>
                  <p className="type-meta text-slate-300">Disponibles</p>
                  <p className="font-mono text-2xl font-bold tabular-nums text-white mt-0.5">
                    {loading ? '—' : stats.totalSaldo}{' '}
                    <span className="text-xs font-normal text-slate-300">pzs</span>
                  </p>
                </div>
                <div>
                  <p className="type-meta text-slate-300">Iniciales</p>
                  <p className="font-mono text-2xl font-bold tabular-nums text-white mt-0.5">
                    {loading ? '—' : stats.totalInicial}{' '}
                    <span className="text-xs font-normal text-slate-300">pzs</span>
                  </p>
                </div>
              </div>

              {!hideScannerButton && (
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.96 }}
                  onClick={onOpenScanner}
                  aria-pressed={scannerArmed}
                  className={`min-h-[48px] px-6 py-2.5 rounded-xl text-white text-sm font-semibold flex items-center gap-2 transition-all whitespace-nowrap shrink-0 cursor-pointer shadow-lg ${
                    scannerArmed
                      ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-950/35 ring-2 ring-emerald-300/60'
                      : 'bg-blue-600 hover:bg-blue-500 shadow-slate-950/35 hover:shadow-blue-500/25'
                  }`}
                >
                  <ScanLine className={`w-4 h-4 ${scannerArmed ? 'animate-pulse' : ''}`} />
                  <span>{scannerArmed ? 'Escáner activo' : 'Escanear QR'}</span>
                </motion.button>
              )}
            </div>
          </div>
        </motion.div>

        <div className="md:col-span-5 grid grid-cols-2 gap-4">
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onGoToRack('por_vencer')}
            className={`group text-left rounded-3xl p-6 flex flex-col justify-between cursor-pointer glass-panel glass-interactive ${
              stats.expiringCount > 0
                ? '!bg-amber-50/82 !border-amber-200/80 hover:!bg-amber-50/95'
                : 'hover:bg-white/95'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  stats.expiringCount > 0
                    ? 'bg-amber-100 text-amber-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <AlertTriangle className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-slate-700" />
            </div>
            <div className="mt-4">
              <p
                className={`font-mono text-3xl font-bold tabular-nums ${
                  stats.expiringCount > 0 ? 'text-amber-900' : 'text-slate-900'
                }`}
              >
                {loading ? '—' : stats.expiringCount}
              </p>
              <p className="text-xs font-medium text-slate-600 mt-1">
                Por vencer o caducados
              </p>
            </div>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.09, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onGoToRack('agotados')}
            className={`group text-left rounded-3xl p-6 flex flex-col justify-between cursor-pointer glass-panel glass-interactive ${
              stats.depletedCount > 0
                ? '!bg-rose-50/80 !border-rose-200/80 hover:!bg-rose-50/95'
                : 'hover:bg-white/95'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  stats.depletedCount > 0
                    ? 'bg-rose-100 text-rose-700'
                    : 'bg-slate-100 text-slate-600'
                }`}
              >
                <PackageX className="w-5 h-5" />
              </div>
              <ArrowRight className="w-4 h-4 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-slate-700" />
            </div>
            <div className="mt-4">
              <p
                className={`font-mono text-3xl font-bold tabular-nums ${
                  stats.depletedCount > 0 ? 'text-rose-800' : 'text-slate-900'
                }`}
              >
                {loading ? '—' : stats.depletedCount}
              </p>
              <p className="text-xs font-medium text-slate-600 mt-1">
                Agotados (0 pzs)
              </p>
            </div>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.13, ease: [0.16, 1, 0.3, 1] }}
            onClick={() => onGoToRack('con_saldo')}
            className="group col-span-2 glass-panel glass-interactive hover:bg-white/95 rounded-3xl p-6 flex items-center justify-between gap-4 cursor-pointer"
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                <CheckCircle2 className="w-5 h-5" />
              </div>
              <div className="text-left min-w-0">
                <p className="text-sm font-bold text-slate-900">
                  Listos para surtir
                </p>
                <p className="text-xs text-slate-500">
                  Ver ubicaciones con piezas disponibles
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums">
                {loading ? '—' : stats.withStockCount}
              </span>
              <ArrowRight className="w-4 h-4 text-slate-400 transition-transform duration-150 group-hover:translate-x-0.5 group-hover:text-blue-700" />
            </div>
          </motion.button>
        </div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-7"
        >
          <StockByZoneBarChart locators={locators} summaryData={summaryData} loading={loading} />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-5"
        >
          <InventoryHealthPieChart
            locators={locators}
            summaryData={summaryData}
            loading={loading}
            onSelectFilter={(preset) => onGoToRack(preset)}
          />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-12 glass-panel rounded-3xl p-6"
        >
          <div className="flex flex-wrap items-center justify-between gap-2 mb-4">
            <div>
              <h2 className="type-h2 text-slate-900">
                Últimos actualizados
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                {recentEvents.length > 0
                  ? 'Movimientos recientes con tipo de operación, responsable y hora'
                  : 'Últimos localizadores modificados en el almacén'}
              </p>
            </div>
            {recentEvents.length > 0 && (
              <Badge tone="neutral">
                {recentEvents.length} {recentEvents.length === 1 ? 'evento' : 'eventos'}
              </Badge>
            )}
          </div>

          {recentEventsSqlMissing && (
            <div
              role="status"
              className="mb-4 p-3 rounded-2xl bg-amber-50/90 border border-amber-200/80 text-amber-950 text-xs flex items-start gap-2"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <span>
                Para mostrar explícitamente qué tipo de cambio ocurrió (descuento, traspaso, intercambio o ajuste), ejecuta{' '}
                <span className="font-mono font-semibold">sql/activity_and_notifications.sql</span> en Supabase.
              </span>
            </div>
          )}

          {loading || (recentEventsLoading && recentEvents.length === 0 && stats.recent.length === 0) ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-2xl skeleton-shimmer" />
              ))}
            </div>
          ) : recentEvents.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {recentEvents.map((ev) => {
                const meta = getActivityEventMeta(ev);
                const normalizedLoc = ev.ubicacion ? normalizeUbicacion(ev.ubicacion) : '';
                const isSingleLocation = Boolean(
                  normalizedLoc &&
                    (UBICACION_REGEX.test(normalizedLoc) || ID_REGEX.test(ev.ubicacion))
                );
                const cleanRack = ev.rack.trim().toUpperCase();
                const canOpenSingle = Boolean(
                  !meta.isDeletion && onOpenLocation && isSingleLocation
                );
                const canOpenRack = Boolean(
                  !meta.isDeletion &&
                    !canOpenSingle &&
                    onOpenRack &&
                    isValidRackLetter(cleanRack)
                );
                const isClickable = canOpenSingle || canOpenRack;
                const relativeTime = formatRelativeActivityTime(ev.createdAt);
                const absoluteTime = formatAbsoluteActivityTime(ev.createdAt);

                const content = (
                  <>
                    <div className="flex items-start gap-3 min-w-0 flex-1">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 mt-0.5 ${activityIconContainerClass(meta.tone)}`}
                      >
                        <ActivityEventIcon iconKey={meta.iconKey} className="w-4 h-4" />
                      </div>

                      <div className="min-w-0 flex-1">
                        <div className="flex items-center flex-wrap gap-x-2 gap-y-1">
                          <Badge tone={meta.tone}>{meta.label}</Badge>
                          {ev.ubicacion && (
                            <span className="font-mono text-sm font-bold text-slate-900 tabular-nums">
                              {ev.ubicacion}
                            </span>
                          )}
                          {!ev.ubicacion && cleanRack && (
                            <span className="font-mono text-sm font-bold text-slate-900">
                              Rack {cleanRack}
                            </span>
                          )}
                          {ev.sku && (
                            <span className="font-mono text-xs font-semibold text-blue-700 break-all">
                              {ev.sku}
                            </span>
                          )}
                        </div>

                        <p className="text-xs sm:text-sm text-slate-800 font-medium leading-snug break-words mt-1">
                          {ev.summary}
                        </p>

                        <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 type-meta text-slate-500 mt-1">
                          {ev.actorName && (
                            <span>
                              Realizado por{' '}
                              <span className="font-semibold text-slate-700">{ev.actorName}</span>
                            </span>
                          )}
                          {ev.responsableFijo && (
                            <span>
                              · Resp.{' '}
                              <span className="font-medium text-slate-600">{ev.responsableFijo}</span>
                            </span>
                          )}
                          {ev.affectedCount > 1 && (
                            <span className="font-mono tabular-nums">
                              · {ev.affectedCount} registros
                            </span>
                          )}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0 self-center">
                      <div className="text-right">
                        {relativeTime && (
                          <p className="text-xs font-semibold text-slate-700 whitespace-nowrap">
                            {relativeTime}
                          </p>
                        )}
                        {absoluteTime && (
                          <p className="font-mono text-[11px] text-slate-400 tabular-nums whitespace-nowrap">
                            {absoluteTime}
                          </p>
                        )}
                      </div>
                      {isClickable && (
                        <ChevronRight className="w-4 h-4 text-slate-300" aria-hidden="true" />
                      )}
                    </div>
                  </>
                );

                if (isClickable) {
                  return (
                    <button
                      key={ev.id}
                      type="button"
                      onClick={() => {
                        if (canOpenSingle) {
                          onOpenLocation?.(normalizedLoc || ev.ubicacion);
                        } else if (canOpenRack && isValidRackLetter(cleanRack)) {
                          onOpenRack?.(cleanRack);
                        }
                      }}
                      className="w-full py-3.5 first:pt-1 last:pb-1 flex items-start sm:items-center justify-between gap-4 text-left hover:bg-slate-50/70 rounded-xl px-2 -mx-2 transition-colors cursor-pointer"
                    >
                      {content}
                    </button>
                  );
                }

                return (
                  <div
                    key={ev.id}
                    className="w-full py-3.5 first:pt-1 last:pb-1 flex items-start sm:items-center justify-between gap-4 text-left"
                  >
                    {content}
                  </div>
                );
              })}
            </div>
          ) : stats.recent.length === 0 ? (
            <EmptyState
              icon={<Boxes className="w-6 h-6" />}
              title="Sin localizadores registrados"
              description="Registra el primero en la pestaña Racks."
              actionLabel="Ir a Racks"
              onAction={() => onGoToRack('todos')}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {stats.recent.map((loc) => {
                const exp = getExpirationStatus(loc.caducidad);
                return (
                  <button
                    key={loc.id}
                    type="button"
                    onClick={() => onOpenMarbete(loc)}
                    className="w-full py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4 text-left hover:bg-slate-50/70 rounded-xl px-2 -mx-2 transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
                        <Badge tone="neutral">Actualización de localizador</Badge>
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {loc.ubicacion}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          /
                        </span>
                        <span className="font-mono text-sm font-semibold text-blue-700 break-all">
                          {loc.sku}
                        </span>
                        {loc.saldoActual === 0 && <Badge tone="danger">Agotado</Badge>}
                        {exp.status === 'expired' && <Badge tone="danger">{exp.label}</Badge>}
                        {exp.status === 'soon' && <Badge tone="warning">{exp.label}</Badge>}
                      </div>
                      <p
                        className={`text-xs leading-snug break-words mt-0.5 ${
                          loc.descripcion ? 'text-slate-700' : 'text-slate-400 italic'
                        }`}
                      >
                        {loc.descripcion || 'Sin descripción de producto'}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 type-meta text-slate-500 mt-1">
                        {loc.lote && <span>Lote {loc.lote}</span>}
                        {loc.talla && <span>· Talla {loc.talla}</span>}
                        {loc.caducidad && (
                          <span>· Cad. {formatCaducidadDisplay(loc.caducidad)}</span>
                        )}
                        {loc.responsableFijo && (
                          <span className="text-slate-600 font-medium break-words">
                            · Resp. {loc.responsableFijo}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <div className="text-right">
                        <span
                          className={`font-mono text-base font-bold tabular-nums ${
                            loc.saldoActual === 0 ? 'text-rose-700' : 'text-slate-900'
                          }`}
                        >
                          {loc.saldoActual}
                        </span>
                        <span className="text-xs text-slate-400 ml-1">pzs</span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-300" aria-hidden="true" />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
