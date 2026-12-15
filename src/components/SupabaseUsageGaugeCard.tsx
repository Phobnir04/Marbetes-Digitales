import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Database,
  Fuel,
  HardDrive,
  RefreshCw,
  Wifi,
} from 'lucide-react';
import type { SupabaseUsageMetrics } from '../types/warehouse';
import { Badge } from './ui/Primitives';

interface SupabaseUsageGaugeCardProps {
  onLoadMetrics: () => Promise<SupabaseUsageMetrics>;
}

function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(kb >= 100 ? 0 : 1)} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb.toFixed(mb >= 100 ? 1 : 2)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}

function formatMonthLabel(monthKey: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(monthKey.trim());
  if (!match) return monthKey || 'Mes actual';
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const date = new Date(year, monthIdx, 1);
  if (Number.isNaN(date.getTime())) return monthKey;
  const formatted = date.toLocaleDateString('es-MX', {
    month: 'long',
    year: 'numeric',
  });
  return formatted.charAt(0).toUpperCase() + formatted.slice(1);
}

function clampPct(val: number): number {
  if (!Number.isFinite(val)) return 100;
  return Math.max(0, Math.min(100, val));
}

function getTankColor(remainingPct: number): {
  stroke: string;
  barClass: string;
  tone: 'success' | 'warning' | 'danger';
  label: string;
} {
  if (remainingPct >= 50) {
    return {
      stroke: '#059669',
      barClass: 'bg-emerald-600',
      tone: 'success',
      label: 'Tanque óptimo',
    };
  }
  if (remainingPct >= 20) {
    return {
      stroke: '#d97706',
      barClass: 'bg-amber-500',
      tone: 'warning',
      label: 'Precaución',
    };
  }
  return {
    stroke: '#e11d48',
    barClass: 'bg-rose-600',
    tone: 'danger',
    label: 'Reserva baja',
  };
}

export function SupabaseUsageGaugeCard({
  onLoadMetrics,
}: SupabaseUsageGaugeCardProps) {
  const [metrics, setMetrics] = useState<SupabaseUsageMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await onLoadMetrics();
      setMetrics(data);
    } catch (err) {
      const msg =
        err instanceof Error
          ? err.message
          : 'No se pudo consultar el consumo de Supabase.';
      if (
        msg.includes('warehouse_usage_metrics_get') ||
        msg.includes('Could not find the function')
      ) {
        setError(
          'Falta ejecutar el código SQL del medidor mensual de Supabase en SQL Editor.'
        );
      } else {
        setError(msg);
      }
    } finally {
      setLoading(false);
    }
  }, [onLoadMetrics]);

  useEffect(() => {
    void load();
  }, [load]);

  const computed = useMemo(() => {
    if (!metrics) return null;

    const dbUsedPct = clampPct((metrics.dbSizeBytes / Math.max(1, metrics.dbLimitBytes)) * 100);
    const dbRemainingPct = clampPct(100 - dbUsedPct);
    const dbFreeBytes = Math.max(0, metrics.dbLimitBytes - metrics.dbSizeBytes);

    const egressUsedPct = clampPct(
      (metrics.estimatedEgressBytes / Math.max(1, metrics.egressLimitBytes)) * 100
    );
    const egressRemainingPct = clampPct(100 - egressUsedPct);
    const egressFreeBytes = Math.max(
      0,
      metrics.egressLimitBytes - metrics.estimatedEgressBytes
    );

    const realtimeUsedPct = clampPct(
      (metrics.realtimeEvents / Math.max(1, metrics.realtimeLimitEvents)) * 100
    );
    const realtimeRemainingPct = clampPct(100 - realtimeUsedPct);
    const realtimeRemainingCount = Math.max(
      0,
      metrics.realtimeLimitEvents - metrics.realtimeEvents
    );

    // El medidor tipo gasolina marca el recurso más cercano a agotarse
    const overallRemainingPct = Math.min(
      dbRemainingPct,
      egressRemainingPct,
      realtimeRemainingPct
    );

    // Estimación de solicitudes equivalentes restantes dentro de los 5 GB de Egress
    const avgBytesPerRpc =
      metrics.rpcRequests > 0
        ? Math.max(512, metrics.estimatedEgressBytes / metrics.rpcRequests)
        : 2048;
    const estimatedRemainingRpcByEgress = Math.floor(egressFreeBytes / avgBytesPerRpc);

    // Ángulo de aguja: -90deg (E = 0%) a +90deg (F = 100%)
    const needleAngle = -90 + (overallRemainingPct / 100) * 180;

    return {
      dbUsedPct,
      dbRemainingPct,
      dbFreeBytes,
      egressUsedPct,
      egressRemainingPct,
      egressFreeBytes,
      realtimeUsedPct,
      realtimeRemainingPct,
      realtimeRemainingCount,
      overallRemainingPct,
      avgBytesPerRpc,
      estimatedRemainingRpcByEgress,
      needleAngle,
      status: getTankColor(overallRemainingPct),
    };
  }, [metrics]);

  // Semicírculo SVG (r = 84 -> longitud pi * r ~= 263.89)
  const radius = 84;
  const semiCircumference = Math.PI * radius;
  const filledArcLength = computed
    ? (computed.overallRemainingPct / 100) * semiCircumference
    : 0;

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <Fuel className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900 leading-snug">
                Medidor de uso Supabase
              </h2>
              {computed && <Badge tone={computed.status.tone}>{computed.status.label}</Badge>}
            </div>
            <p className="text-xs text-slate-500 mt-0.5 leading-snug break-words">
              {metrics
                ? `${formatMonthLabel(metrics.monthKey)} · Solo Administrador`
                : 'Capacidad disponible del plan actual'}
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => void load()}
          disabled={loading}
          className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          <span>Actualizar</span>
        </button>
      </div>

      {error ? (
        <div className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-900 text-xs sm:text-sm space-y-2">
          <p className="font-medium leading-relaxed">{error}</p>
          <button
            type="button"
            onClick={() => void load()}
            className="text-xs font-bold underline cursor-pointer"
          >
            Volver a consultar
          </button>
        </div>
      ) : loading && !metrics ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4" aria-busy="true">
          <div className="lg:col-span-5 h-56 rounded-2xl skeleton-shimmer" />
          <div className="lg:col-span-7 h-56 rounded-2xl skeleton-shimmer" />
        </div>
      ) : metrics && computed ? (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
            {/* Medidor semicircular tipo gasolina */}
            <div className="lg:col-span-5 rounded-2xl bg-slate-950 text-white p-5 flex flex-col items-center justify-between relative overflow-hidden">
              <div
                aria-hidden="true"
                className="absolute inset-0 pointer-events-none opacity-35"
                style={{
                  backgroundImage:
                    'radial-gradient(circle at 50% 0%, rgba(37,99,235,0.45), transparent 65%)',
                }}
              />

              <div className="relative z-10 w-full flex items-center justify-between text-[11px] font-mono text-slate-400">
                <span>RESERVA GENERAL</span>
                <span>SUPABASE FREE</span>
              </div>

              <div className="relative z-10 w-full max-w-[260px] pt-2 pb-1 flex flex-col items-center">
                <svg
                  viewBox="0 0 240 138"
                  className="w-full h-auto overflow-visible"
                  role="img"
                  aria-label={`Reserva disponible de Supabase: ${computed.overallRemainingPct.toFixed(1)}%`}
                >
                  {/* Pista de fondo E -> F */}
                  <path
                    d="M 36 116 A 84 84 0 0 1 204 116"
                    fill="none"
                    stroke="rgba(148, 163, 184, 0.22)"
                    strokeWidth="18"
                    strokeLinecap="round"
                  />

                  {/* Zona roja de reserva baja (primer ~20% del arco desde la izquierda) */}
                  <path
                    d="M 36 116 A 84 84 0 0 1 204 116"
                    fill="none"
                    stroke="rgba(225, 29, 72, 0.35)"
                    strokeWidth="18"
                    strokeLinecap="round"
                    strokeDasharray={`${semiCircumference * 0.2} ${semiCircumference}`}
                  />

                  {/* Nivel actual de combustible */}
                  <motion.path
                    d="M 36 116 A 84 84 0 0 1 204 116"
                    fill="none"
                    stroke={computed.status.stroke}
                    strokeWidth="18"
                    strokeLinecap="round"
                    initial={{ strokeDasharray: `0 ${semiCircumference}` }}
                    animate={{
                      strokeDasharray: `${filledArcLength} ${semiCircumference}`,
                    }}
                    transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
                  />

                  {/* Marcas E, 1/2, F */}
                  <text
                    x="18"
                    y="124"
                    fill="#fb7185"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    E
                  </text>
                  <text
                    x="120"
                    y="18"
                    fill="#94a3b8"
                    fontSize="11"
                    fontWeight="600"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    1/2
                  </text>
                  <text
                    x="222"
                    y="124"
                    fill="#34d399"
                    fontSize="12"
                    fontWeight="700"
                    fontFamily="monospace"
                    textAnchor="middle"
                  >
                    F
                  </text>

                  {/* Aguja animada */}
                  <motion.g
                    style={{ originX: '120px', originY: '116px' }}
                    initial={{ rotate: -90 }}
                    animate={{ rotate: computed.needleAngle }}
                    transition={{ duration: 0.75, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <line
                      x1="120"
                      y1="116"
                      x2="120"
                      y2="46"
                      stroke="#f8fafc"
                      strokeWidth="3.5"
                      strokeLinecap="round"
                    />
                  </motion.g>
                  <circle cx="120" cy="116" r="7" fill="#f8fafc" />
                  <circle cx="120" cy="116" r="3" fill="#0f172a" />
                </svg>

                <div className="text-center -mt-1">
                  <p className="font-mono text-3xl font-bold tabular-nums text-white leading-none">
                    {computed.overallRemainingPct.toFixed(1)}%
                  </p>
                  <p className="text-xs text-slate-300 mt-1">
                    capacidad libre disponible
                  </p>
                </div>
              </div>

              <div className="relative z-10 w-full pt-3 mt-2 border-t border-white/10 grid grid-cols-2 gap-2 text-xs">
                <div>
                  <span className="text-slate-400 block text-[11px]">Llamadas RPC (mes)</span>
                  <span className="font-mono font-bold text-white tabular-nums">
                    {metrics.rpcRequests.toLocaleString('es-MX')}
                  </span>
                </div>
                <div className="text-right">
                  <span className="text-slate-400 block text-[11px]">Restan aprox. (Egress)</span>
                  <span className="font-mono font-bold text-emerald-300 tabular-nums">
                    ~{computed.estimatedRemainingRpcByEgress.toLocaleString('es-MX')}
                  </span>
                </div>
              </div>
            </div>

            {/* Desglose de los 3 tanques reales de cuota */}
            <div className="lg:col-span-7 flex flex-col justify-between gap-3.5">
              {/* 1. Base de datos */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Database className="w-4 h-4 text-blue-700 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      Base de datos (real en PostgreSQL)
                    </span>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {formatBytes(metrics.dbSizeBytes)} / {formatBytes(metrics.dbLimitBytes)}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${getTankColor(computed.dbRemainingPct).barClass}`}
                    style={{ width: `${Math.max(2, computed.dbRemainingPct)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    Quedan libres:{' '}
                    <strong className="font-mono text-slate-900">
                      {formatBytes(computed.dbFreeBytes)}
                    </strong>
                  </span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {computed.dbRemainingPct.toFixed(1)}% disponible
                  </span>
                </div>
              </div>

              {/* 2. Transferencia / Egress mensual */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <HardDrive className="w-4 h-4 text-blue-700 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      Transferencia del mes (Egress)
                    </span>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {formatBytes(metrics.estimatedEgressBytes)} /{' '}
                    {formatBytes(metrics.egressLimitBytes)}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${getTankColor(computed.egressRemainingPct).barClass}`}
                    style={{ width: `${Math.max(2, computed.egressRemainingPct)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    Quedan libres:{' '}
                    <strong className="font-mono text-slate-900">
                      {formatBytes(computed.egressFreeBytes)}
                    </strong>{' '}
                    (~{formatBytes(computed.avgBytesPerRpc)}/llamada)
                  </span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {computed.egressRemainingPct.toFixed(2)}% disponible
                  </span>
                </div>
              </div>

              {/* 3. Mensajes Realtime */}
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Wifi className="w-4 h-4 text-blue-700 shrink-0" />
                    <span className="text-xs sm:text-sm font-bold text-slate-900">
                      Mensajes Realtime del mes
                    </span>
                  </div>
                  <span className="font-mono text-xs font-bold text-slate-900 tabular-nums">
                    {metrics.realtimeEvents.toLocaleString('es-MX')} /{' '}
                    {metrics.realtimeLimitEvents.toLocaleString('es-MX')}
                  </span>
                </div>
                <div className="h-2.5 w-full rounded-full bg-slate-200 overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-500 ${getTankColor(computed.realtimeRemainingPct).barClass}`}
                    style={{ width: `${Math.max(2, computed.realtimeRemainingPct)}%` }}
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600">
                  <span>
                    Quedan:{' '}
                    <strong className="font-mono text-slate-900">
                      {computed.realtimeRemainingCount.toLocaleString('es-MX')}
                    </strong>{' '}
                    mensajes
                  </span>
                  <span className="font-mono font-semibold text-emerald-700 tabular-nums">
                    {computed.realtimeRemainingPct.toFixed(2)}% disponible
                  </span>
                </div>
              </div>
            </div>
          </div>

          {/* Cifras reales registradas este mes en tablas de Supabase */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3.5 rounded-2xl border border-slate-200/80 bg-white">
              <p className="text-[11px] text-slate-500 flex items-center gap-1">
                <Activity className="w-3.5 h-3.5 text-blue-700 shrink-0" />
                <span>Lecturas / Escrituras</span>
              </p>
              <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-1">
                {metrics.readRequests.toLocaleString('es-MX')} /{' '}
                {metrics.writeRequests.toLocaleString('es-MX')}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200/80 bg-white">
              <p className="text-[11px] text-slate-500">Movimientos (este mes)</p>
              <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-1">
                {metrics.monthlyMovements.toLocaleString('es-MX')}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200/80 bg-white">
              <p className="text-[11px] text-slate-500">Sesiones (este mes)</p>
              <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-1">
                {metrics.monthlySessions.toLocaleString('es-MX')}
              </p>
            </div>

            <div className="p-3.5 rounded-2xl border border-slate-200/80 bg-white">
              <p className="text-[11px] text-slate-500">Localizadores · Usuarios</p>
              <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-1">
                {metrics.totalLocators.toLocaleString('es-MX')} ·{' '}
                {metrics.totalUsers.toLocaleString('es-MX')}
              </p>
            </div>
          </div>

          <p className="text-[11px] text-slate-500 leading-relaxed">
            En Supabase Free las solicitudes API/RPC no tienen un tope numérico fijo; los límites reales son{' '}
            <strong className="text-slate-700">500 MB</strong> de base de datos,{' '}
            <strong className="text-slate-700">5 GB/mes</strong> de transferencia y{' '}
            <strong className="text-slate-700">2,000,000</strong> mensajes Realtime. Los registros de almacenamiento, movimientos y sesiones reflejan el histórico real ya guardado en Supabase; el contador detallado de llamadas RPC y bytes acumula desde la activación del SQL.
            {metrics.pgTableWrites > 0 && (
              <>
                {' '}
                Actividad acumulada de PostgreSQL ({metrics.pgTableReads.toLocaleString('es-MX')} lecturas ·{' '}
                {metrics.pgTableWrites.toLocaleString('es-MX')} escrituras de filas).
              </>
            )}
          </p>
        </>
      ) : null}
    </div>
  );
}
