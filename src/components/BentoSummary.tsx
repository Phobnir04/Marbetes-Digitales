import { useMemo } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  Boxes,
  HelpCircle,
  PackageX,
  QrCode,
  ShieldCheck,
} from 'lucide-react';
import type { Locator, UserRole } from '../types/warehouse';
import { getExpirationStatus } from '../utils/expiration';
import { getRoleLabel, type RolePermissions } from '../utils/roles';
import { extractBayNumber } from '../utils/validation';
import { InventoryHealthPieChart, StockByZoneBarChart } from './ui/Charts';
import { Badge, EmptyState, Popover, Tooltip } from './ui/Primitives';

export type RackStockFilterPreset = 'todos' | 'con_saldo' | 'por_vencer' | 'agotados';

interface BentoSummaryProps {
  locators: Locator[];
  loading: boolean;
  userRole: UserRole;
  permissions: RolePermissions;
  onGoToRack: (presetFilter?: RackStockFilterPreset) => void;
  onViewDetail: (locator: Locator) => void;
  onShowQr: (locator: Locator) => void;
}

export function BentoSummary({
  locators,
  loading,
  userRole,
  permissions,
  onGoToRack,
  onViewDetail,
  onShowQr,
}: BentoSummaryProps) {
  const stats = useMemo(() => {
    const totalLocators = locators.length;
    const totalSaldo = locators.reduce((sum, l) => sum + l.saldoActual, 0);
    const totalInicial = locators.reduce((sum, l) => sum + l.cantidadInicial, 0);
    const uniqueBays = new Set(
      locators.map((l) => extractBayNumber(l.ubicacion)).filter((n) => n > 0)
    );
    const uniqueResponsibles = new Set(
      locators.map((l) => l.responsableFijo.trim()).filter(Boolean)
    );
    const depletedCount = locators.filter((l) => l.saldoActual === 0).length;
    const expiringCount = locators.filter(
      (l) => getExpirationStatus(l.caducidad).status !== 'ok'
    ).length;
    const stockRatio =
      totalInicial > 0 ? Math.round((totalSaldo / totalInicial) * 100) : 0;

    const recent = [...locators]
      .sort((a, b) => {
        const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
        const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
        return tB - tA;
      })
      .slice(0, 4);

    return {
      totalLocators,
      totalSaldo,
      totalInicial,
      stockRatio,
      depletedCount,
      expiringCount,
      baysCount: uniqueBays.size,
      responsiblesCount: uniqueResponsibles.size,
      recent,
    };
  }, [locators]);

  return (
    <div className="space-y-6">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
            Resumen operativo · Rack A
          </h1>
          <p className="text-sm text-slate-600 mt-1">
            Control visual de saldos, caducidades FEFO y trazabilidad · A-01-1 hasta A-54-1
          </p>
        </div>

        <Popover
          ariaLabel="Guía rápida operativa"
          trigger={
            <button
              type="button"
              aria-label="Ayuda operativa FEFO y Rack A"
              className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-1.5 shrink-0 cursor-pointer"
            >
              <HelpCircle className="w-4 h-4 text-blue-700" />
              <span className="hidden sm:inline">Guía FEFO</span>
            </button>
          }
        >
          <div className="space-y-2.5 text-xs text-slate-600">
            <p className="font-bold text-slate-900 text-sm">Reglas de operación Rack A</p>
            <p>
              <strong className="text-slate-900">FEFO:</strong> Primero en caducar, primero en salir.
              Las ubicaciones con menos de 30 días se resaltan en ámbar.
            </p>
            <p>
              <strong className="text-slate-900">Stock híbrido:</strong> Cada descuento descuenta saldo
              y crea un registro inmutable en bitácora; nunca permite saldos negativos.
            </p>
          </div>
        </Popover>
      </div>

      {/* Bento Grid KPI */}
      <div className="grid grid-cols-1 md:grid-cols-12 gap-4 sm:gap-5">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-7 bg-slate-900 text-white rounded-3xl p-6 sm:p-7 flex flex-col justify-between relative overflow-hidden"
        >
          <div
            aria-hidden="true"
            className="absolute inset-0 pointer-events-none opacity-45"
            style={{
              backgroundImage:
                'radial-gradient(circle at 90% 10%, rgba(37,99,235,0.5), transparent 50%)',
            }}
          />

          <div className="relative z-10 flex items-start justify-between gap-4">
            <div>
              <p className="text-xs font-medium text-blue-200">Localizadores activos en Rack A</p>
              <div className="flex items-baseline gap-3 mt-2">
                <span className="font-mono text-4xl sm:text-5xl font-bold tabular-nums tracking-tight">
                  {loading ? '—' : stats.totalLocators}
                </span>
                <span className="text-sm text-slate-300">marbetes digitales</span>
              </div>
            </div>
            <div className="w-11 h-11 rounded-2xl bg-white/10 flex items-center justify-center shrink-0">
              <Boxes className="w-5 h-5 text-blue-300" />
            </div>
          </div>

          <div className="relative z-10 mt-8 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-6">
              <div>
                <p className="text-xs text-slate-400">Saldo disponible</p>
                <p className="font-mono text-xl font-bold tabular-nums">
                  {loading ? '—' : stats.totalSaldo}{' '}
                  <span className="text-xs font-normal text-slate-400">pzs</span>
                </p>
              </div>
              <div>
                <p className="text-xs text-slate-400">Cantidad inicial</p>
                <p className="font-mono text-xl font-bold tabular-nums">
                  {loading ? '—' : stats.totalInicial}{' '}
                  <span className="text-xs font-normal text-slate-400">pzs</span>
                </p>
              </div>
              <div>
                <div className="flex items-center gap-1">
                  <p className="text-xs text-slate-400">Ocupación</p>
                  <Tooltip content="Porcentaje del inventario inicial que permanece disponible en anaquel." />
                </div>
                <p className="font-mono text-xl font-bold tabular-nums text-blue-300">
                  {loading ? '—' : `${stats.stockRatio}%`}
                </p>
              </div>
            </div>

            <motion.button
              type="button"
              whileTap={{ scale: 0.96 }}
              onClick={() => onGoToRack('todos')}
              className="min-h-[46px] px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <span>Abrir Rack A</span>
              <ArrowRight className="w-4 h-4" />
            </motion.button>
          </div>
        </motion.div>

        {/* Tarjetas KPI accionables */}
        <div className="md:col-span-5 grid grid-cols-2 gap-4 sm:gap-5">
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onGoToRack('por_vencer')}
            className={`text-left rounded-3xl border p-5 flex flex-col justify-between transition-colors cursor-pointer ${
              stats.expiringCount > 0
                ? 'bg-amber-50/70 border-amber-300/90 hover:bg-amber-50'
                : 'bg-white border-slate-200/90 hover:bg-slate-50'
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
              <ArrowRight className="w-4 h-4 text-slate-400" />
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
                Alertas FEFO (por vencer o cad.)
              </p>
            </div>
          </motion.button>

          <motion.button
            type="button"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.09, ease: [0.16, 1, 0.3, 1] }}
            whileHover={{ y: -2 }}
            whileTap={{ scale: 0.98 }}
            onClick={() => onGoToRack('agotados')}
            className={`text-left rounded-3xl border p-5 flex flex-col justify-between transition-colors cursor-pointer ${
              stats.depletedCount > 0
                ? 'bg-rose-50/60 border-rose-200 hover:bg-rose-50'
                : 'bg-white border-slate-200/90 hover:bg-slate-50'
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
              <ArrowRight className="w-4 h-4 text-slate-400" />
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
                Localizadores agotados (0 pzs)
              </p>
            </div>
          </motion.button>

          <motion.div
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.25, delay: 0.13, ease: [0.16, 1, 0.3, 1] }}
            className="col-span-2 bg-white rounded-3xl border border-slate-200/90 p-5 space-y-2.5"
          >
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <ShieldCheck className="w-4 h-4 text-blue-700 shrink-0" />
                <p className="text-sm font-bold text-slate-900 truncate">
                  Perfil {getRoleLabel(userRole)}
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                {loading ? '—' : `${stats.baysCount}/54 columnas · ${stats.responsiblesCount} resp.`}
              </span>
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              {permissions.capabilitiesSummary[0]}
              {permissions.capabilitiesSummary[1]
                ? ` · ${permissions.capabilitiesSummary[1]}`
                : ''}
            </p>
          </motion.div>
        </div>

        {/* Gráficas interactivas reales: Bar Chart + Donut/Pie Chart */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.15, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-7"
        >
          <StockByZoneBarChart locators={locators} loading={loading} />
        </motion.div>

        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.18, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-5"
        >
          <InventoryHealthPieChart
            locators={locators}
            loading={loading}
            onSelectFilter={(preset) => onGoToRack(preset)}
          />
        </motion.div>

        {/* Actividad reciente */}
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.25, delay: 0.2, ease: [0.16, 1, 0.3, 1] }}
          className="md:col-span-12 bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6"
        >
          <div className="mb-4">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Actividad reciente en Rack A
            </h2>
            <p className="text-xs text-slate-500">
              Toca cualquier fila para abrir el panel de detalle del localizador
            </p>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-16 rounded-2xl skeleton-shimmer" />
              ))}
            </div>
          ) : stats.recent.length === 0 ? (
            <EmptyState
              icon={<Boxes className="w-6 h-6" />}
              title="Aún no hay localizadores registrados"
              description="Cuando se den de alta marbetes en Rack A aparecerán aquí para seguimiento rápido."
              actionLabel="Ir a Rack A"
              onAction={() => onGoToRack('todos')}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {stats.recent.map((loc) => {
                const exp = getExpirationStatus(loc.caducidad);
                return (
                  <div
                    key={loc.id}
                    className="py-3.5 first:pt-1 last:pb-1 flex items-center justify-between gap-4"
                  >
                    <button
                      type="button"
                      onClick={() => onViewDetail(loc)}
                      className="min-w-0 flex-1 text-left cursor-pointer hover:opacity-80 transition-opacity"
                    >
                      <div className="flex items-center flex-wrap gap-x-2.5 gap-y-1">
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {loc.ubicacion}
                        </span>
                        <span className="text-slate-300" aria-hidden="true">
                          /
                        </span>
                        <span className="font-mono text-sm font-semibold text-blue-700 truncate">
                          {loc.sku}
                        </span>
                        {loc.saldoActual === 0 && <Badge tone="danger">Agotado</Badge>}
                        {exp.status === 'expired' && <Badge tone="danger">{exp.label}</Badge>}
                        {exp.status === 'soon' && <Badge tone="warning">{exp.label}</Badge>}
                      </div>
                      <p className="text-xs text-slate-500 mt-0.5 truncate">
                        {[
                          loc.lote ? `Lote ${loc.lote}` : '',
                          loc.talla ? `Talla ${loc.talla}` : '',
                          `Resp. ${loc.responsableFijo}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </button>

                    <div className="flex items-center gap-2.5 shrink-0">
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

                      {permissions.canGenerateQr && (
                        <button
                          type="button"
                          onClick={() => onShowQr(loc)}
                          aria-label={`Ver QR de ${loc.ubicacion}`}
                          className="min-w-[44px] min-h-[44px] rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 flex items-center justify-center transition-colors cursor-pointer"
                        >
                          <QrCode className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </motion.div>
      </div>
    </div>
  );
}
