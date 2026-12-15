import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  RACK_LETTERS,
  type AuditMovementEntry,
  type Locator,
  type WarehouseSummaryData,
} from '../../types/warehouse';
import { getExpirationStatus } from '../../utils/expiration';
import { extractRackLetter, isLocatorEmpty } from '../../utils/validation';
import type { RackStockFilterPreset } from '../BentoSummary';

/* -------------------------------------------------------------------------- */
/*                      Bar Chart: Inventario por Rack (A–L)                  */
/* -------------------------------------------------------------------------- */

interface StockByZoneBarChartProps {
  locators: Locator[];
  summaryData?: WarehouseSummaryData | null;
  loading: boolean;
}

interface ZoneBucket {
  label: string;
  saldo: number;
  inicial: number;
  count: number;
}

export function StockByZoneBarChart({
  locators,
  summaryData,
  loading,
}: StockByZoneBarChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const zones: ZoneBucket[] = useMemo(() => {
    if (summaryData) {
      const bucketMap = new Map(summaryData.byRack.map((b) => [b.rack, b]));
      return RACK_LETTERS.map((letter) => {
        const b = bucketMap.get(letter);
        return {
          label: letter,
          saldo: b?.saldo ?? 0,
          inicial: b?.inicial ?? 0,
          count: b?.skus ?? 0,
        };
      });
    }
    return RACK_LETTERS.map((letter) => {
      let saldo = 0;
      let inicial = 0;
      let count = 0;
      for (const loc of locators) {
        if (extractRackLetter(loc.ubicacion) === letter) {
          saldo += loc.saldoActual;
          inicial += loc.cantidadInicial;
          if (!isLocatorEmpty(loc)) count += 1;
        }
      }
      return { label: letter, saldo, inicial, count };
    });
  }, [locators, summaryData]);

  const maxVal = useMemo(
    () => Math.max(10, ...zones.map((z) => Math.max(z.inicial, z.saldo))),
    [zones]
  );

  const activeZone = hoveredIdx !== null ? zones[hoveredIdx] : null;

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Piezas por rack (A–L)
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activeZone
              ? `Rack ${activeZone.label}: ${activeZone.saldo} de ${activeZone.inicial} pzs (${activeZone.count} SKUs)`
              : 'Toca una barra para ver detalle'}
          </p>
        </div>

        <div className="flex items-center gap-3 text-[11px] font-medium text-slate-500 shrink-0">
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-slate-200" />
            Inicial
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="w-2.5 h-2.5 rounded-sm bg-blue-700" />
            Saldo
          </span>
        </div>
      </div>

      {loading ? (
        <div className="h-44 rounded-2xl skeleton-shimmer" />
      ) : (
        <div className="grid grid-cols-6 sm:grid-cols-12 gap-2 items-end min-h-[11rem] pt-4">
          {zones.map((zone, idx) => {
            const inicialPct = Math.round((zone.inicial / maxVal) * 100);
            const saldoPct = Math.round((zone.saldo / maxVal) * 100);
            const isHovered = hoveredIdx === idx;
            return (
              <button
                key={zone.label}
                type="button"
                onMouseEnter={() => setHoveredIdx(idx)}
                onMouseLeave={() => setHoveredIdx(null)}
                onFocus={() => setHoveredIdx(idx)}
                onBlur={() => setHoveredIdx(null)}
                onClick={() => setHoveredIdx(isHovered ? null : idx)}
                className="h-36 sm:h-44 flex flex-col items-center justify-end gap-1.5 group cursor-pointer focus:outline-none"
              >
                <span className="font-mono text-[10px] font-bold text-slate-700 tabular-nums">
                  {zone.saldo}
                </span>
                <div className="w-full flex-1 flex items-end justify-center gap-1 px-0.5">
                  <div className="w-2 sm:w-2.5 h-full flex items-end">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(zone.inicial > 0 ? 6 : 2, inicialPct)}%` }}
                      transition={{ duration: 0.45, delay: idx * 0.03, ease: [0.16, 1, 0.3, 1] }}
                      className="w-full rounded-t-md bg-slate-200 group-hover:bg-slate-300 transition-colors"
                    />
                  </div>
                  <div className="w-2 sm:w-2.5 h-full flex items-end">
                    <motion.div
                      initial={{ height: 0 }}
                      animate={{ height: `${Math.max(zone.saldo > 0 ? 6 : 2, saldoPct)}%` }}
                      transition={{ duration: 0.5, delay: idx * 0.03 + 0.04, ease: [0.16, 1, 0.3, 1] }}
                      className={`w-full rounded-t-md transition-colors ${
                        isHovered ? 'bg-blue-600' : 'bg-blue-700'
                      }`}
                    />
                  </div>
                </div>
                <span
                  className={`font-mono text-[11px] font-bold tabular-nums transition-colors ${
                    isHovered ? 'text-blue-700' : zone.count > 0 ? 'text-slate-700' : 'text-slate-400'
                  }`}
                >
                  {zone.label}
                </span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                     Pie / Donut Chart: Estado de Inventario                */
/* -------------------------------------------------------------------------- */

interface InventoryHealthPieChartProps {
  locators: Locator[];
  summaryData?: WarehouseSummaryData | null;
  loading: boolean;
  onSelectFilter: (preset: RackStockFilterPreset) => void;
}

export function InventoryHealthPieChart({
  locators,
  summaryData,
  loading,
  onSelectFilter,
}: InventoryHealthPieChartProps) {
  const [activeKey, setActiveKey] = useState<string | null>(null);

  const segments = useMemo(() => {
    let healthy = 0;
    let soon = 0;
    let expired = 0;
    let depleted = 0;
    let empty = 0;
    let total = 0;

    if (summaryData) {
      healthy = summaryData.healthyCount;
      soon = summaryData.soonCount;
      expired = summaryData.expiredCount;
      depleted = summaryData.depletedCount;
      empty = summaryData.emptyCount;
      total = summaryData.skuCount + summaryData.emptyCount;
    } else {
      for (const loc of locators) {
        if (isLocatorEmpty(loc)) {
          empty += 1;
          continue;
        }
        if (loc.saldoActual === 0) {
          depleted += 1;
          continue;
        }
        const exp = getExpirationStatus(loc.caducidad);
        if (exp.status === 'expired') expired += 1;
        else if (exp.status === 'soon') soon += 1;
        else healthy += 1;
      }
      total = locators.length;
    }

    const items: {
      key: string;
      label: string;
      count: number;
      color: string;
      filter: RackStockFilterPreset;
    }[] = [
      { key: 'healthy', label: 'Vigentes / Sin cad.', count: healthy, color: '#1d4ed8', filter: 'con_saldo' },
      { key: 'soon', label: 'Por vencer (FEFO)', count: soon, color: '#d97706', filter: 'por_vencer' },
      { key: 'expired', label: 'Caducados', count: expired, color: '#e11d48', filter: 'por_vencer' },
      { key: 'depleted', label: 'Agotados (0 pzs)', count: depleted, color: '#64748b', filter: 'agotados' },
      ...(empty > 0
        ? [{ key: 'empty', label: 'Vacíos', count: empty, color: '#cbd5e1', filter: 'vacios' as const }]
        : []),
    ];

    return { items, total };
  }, [locators, summaryData]);

  const radius = 52;
  const circumference = 2 * Math.PI * radius;

  const arcs = useMemo(() => {
    let offset = 0;
    const safeTotal = Math.max(1, segments.total);
    return segments.items.map((item) => {
      const length = (item.count / safeTotal) * circumference;
      const currentOffset = offset;
      offset += length;
      return {
        ...item,
        length,
        dashOffset: -currentOffset,
        pct: segments.total > 0 ? Math.round((item.count / segments.total) * 100) : 0,
      };
    });
  }, [segments, circumference]);

  const focusedArc = arcs.find((a) => a.key === activeKey);

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 flex flex-col justify-between gap-4">
      <div className="flex items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Estado del inventario
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Toca una fila para filtrar Racks
          </p>
        </div>
      </div>

      {loading ? (
        <div className="h-44 rounded-2xl skeleton-shimmer" />
      ) : (
        <div className="flex flex-col sm:flex-row items-center gap-5">
          <div className="relative w-36 h-36 shrink-0 flex items-center justify-center">
            <svg viewBox="0 0 140 140" className="w-full h-full -rotate-90" aria-label="Gráfica circular de estado del inventario">
              <circle
                cx="70"
                cy="70"
                r={radius}
                fill="none"
                stroke="#f1f5f9"
                strokeWidth="18"
              />
              {segments.total > 0 &&
                arcs.map((arc) =>
                  arc.count > 0 ? (
                    <motion.circle
                      key={arc.key}
                      cx="70"
                      cy="70"
                      r={radius}
                      fill="none"
                      stroke={arc.color}
                      strokeWidth={activeKey === arc.key ? 21 : 18}
                      strokeDasharray={`${arc.length} ${circumference}`}
                      strokeDashoffset={arc.dashOffset}
                      initial={{ opacity: 0 }}
                      animate={{ opacity: 1 }}
                      transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
                      onMouseEnter={() => setActiveKey(arc.key)}
                      onMouseLeave={() => setActiveKey(null)}
                      onClick={() => onSelectFilter(arc.filter)}
                      className="cursor-pointer transition-all"
                    />
                  ) : null
                )}
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none px-3">
              <span className="font-mono text-2xl font-bold text-slate-900 tabular-nums leading-none">
                {focusedArc ? `${focusedArc.pct}%` : segments.total}
              </span>
              <span className="text-[10px] font-semibold text-slate-500 mt-1 leading-tight max-w-[92px] break-words">
                {focusedArc ? focusedArc.label : 'marbetes'}
              </span>
            </div>
          </div>

          <div className="w-full flex-1 space-y-2">
            {arcs.map((arc) => (
              <button
                key={arc.key}
                type="button"
                onMouseEnter={() => setActiveKey(arc.key)}
                onMouseLeave={() => setActiveKey(null)}
                onClick={() => onSelectFilter(arc.filter)}
                className={`w-full min-h-[36px] px-3 py-1.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  activeKey === arc.key
                    ? 'bg-slate-50 border-slate-300'
                    : 'bg-white border-slate-100 hover:bg-slate-50'
                }`}
              >
                <span className="flex items-center gap-2 min-w-0">
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0"
                    style={{ backgroundColor: arc.color }}
                  />
                  <span className="text-xs font-medium text-slate-700 leading-snug break-words">
                    {arc.label}
                  </span>
                </span>
                <span className="font-mono text-xs font-bold text-slate-900 tabular-nums shrink-0">
                  {arc.count} <span className="text-slate-400 font-normal">({arc.pct}%)</span>
                </span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/* -------------------------------------------------------------------------- */
/*                  Line Chart: Tendencia de Movimientos Diarios              */
/* -------------------------------------------------------------------------- */

interface MovementsTrendLineChartProps {
  entries: AuditMovementEntry[];
  loading: boolean;
}

interface DayPoint {
  dateKey: string;
  label: string;
  piecesPicked: number;
  movementsCount: number;
}

export function MovementsTrendLineChart({ entries, loading }: MovementsTrendLineChartProps) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const points: DayPoint[] = useMemo(() => {
    const map = new Map<string, { piecesPicked: number; movementsCount: number }>();

    for (const entry of entries) {
      const dt = new Date(entry.createdAt);
      if (Number.isNaN(dt.getTime())) continue;
      const key = dt.toISOString().slice(0, 10);
      const curr = map.get(key) ?? { piecesPicked: 0, movementsCount: 0 };
      curr.movementsCount += 1;
      if (entry.tipo === 'descuento') {
        curr.piecesPicked += Math.abs(entry.cantidad);
      }
      map.set(key, curr);
    }

    const sortedKeys = Array.from(map.keys()).sort().slice(-7);
    return sortedKeys.map((key) => {
      const val = map.get(key)!;
      const [y, m, d] = key.split('-').map(Number);
      const label = new Intl.DateTimeFormat('es-MX', {
        day: '2-digit',
        month: 'short',
      }).format(new Date(y, m - 1, d));
      return {
        dateKey: key,
        label,
        piecesPicked: val.piecesPicked,
        movementsCount: val.movementsCount,
      };
    });
  }, [entries]);

  const width = 520;
  const height = 150;
  const padX = 28;
  const padY = 20;

  const maxY = useMemo(
    () => Math.max(5, ...points.map((p) => p.piecesPicked)),
    [points]
  );

  const coords = useMemo(() => {
    if (points.length === 0) return [];
    const usableW = width - padX * 2;
    const usableH = height - padY * 2;
    return points.map((pt, i) => {
      const x =
        points.length === 1
          ? width / 2
          : padX + (i / (points.length - 1)) * usableW;
      const y = padY + usableH - (pt.piecesPicked / maxY) * usableH;
      return { ...pt, x, y };
    });
  }, [points, maxY]);

  const linePath = useMemo(() => {
    if (coords.length === 0) return '';
    return coords.map((c, i) => `${i === 0 ? 'M' : 'L'} ${c.x} ${c.y}`).join(' ');
  }, [coords]);

  const areaPath = useMemo(() => {
    if (coords.length === 0) return '';
    const first = coords[0];
    const last = coords[coords.length - 1];
    return `${linePath} L ${last.x} ${height - padY} L ${first.x} ${height - padY} Z`;
  }, [coords, linePath]);

  const activePoint = hoveredIdx !== null ? coords[hoveredIdx] : coords[coords.length - 1] ?? null;

  return (
    <div className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Piezas surtidas por día
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            {activePoint
              ? `${activePoint.label}: ${activePoint.piecesPicked} pzs (${activePoint.movementsCount} mov.)`
              : 'Sin movimientos todavía'}
          </p>
        </div>
      </div>

      {loading ? (
        <div className="h-40 rounded-2xl skeleton-shimmer" />
      ) : coords.length === 0 ? (
        <div className="h-32 rounded-2xl bg-slate-50 border border-slate-100 flex items-center justify-center text-xs text-slate-500">
          Registra descuentos para visualizar la curva diaria de picking.
        </div>
      ) : (
        <div className="w-full overflow-x-auto">
          <svg
            viewBox={`0 0 ${width} ${height + 24}`}
            className="w-full min-w-[320px] h-44"
            aria-label="Gráfica lineal de piezas surtidas por día"
          >
            <defs>
              <linearGradient id="pickingLineGradient" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="#1d4ed8" stopOpacity="0.24" />
                <stop offset="100%" stopColor="#1d4ed8" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal guides */}
            {[0, 0.5, 1].map((ratio) => {
              const y = padY + (height - padY * 2) * ratio;
              return (
                <line
                  key={ratio}
                  x1={padX}
                  x2={width - padX}
                  y1={y}
                  y2={y}
                  stroke="#e2e8f0"
                  strokeDasharray="3 4"
                />
              );
            })}

            {coords.length > 1 && (
              <>
                <path d={areaPath} fill="url(#pickingLineGradient)" />
                <motion.path
                  d={linePath}
                  fill="none"
                  stroke="#1d4ed8"
                  strokeWidth="3"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  initial={{ pathLength: 0 }}
                  animate={{ pathLength: 1 }}
                  transition={{ duration: 0.65, ease: [0.16, 1, 0.3, 1] }}
                />
              </>
            )}

            {coords.map((pt, idx) => {
              const isSelected = hoveredIdx === idx || (hoveredIdx === null && idx === coords.length - 1);
              return (
                <g
                  key={pt.dateKey}
                  className="cursor-pointer"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => setHoveredIdx(idx)}
                >
                  <circle cx={pt.x} cy={pt.y} r="16" fill="transparent" />
                  <circle
                    cx={pt.x}
                    cy={pt.y}
                    r={isSelected ? 6 : 4.5}
                    fill={isSelected ? '#1d4ed8' : '#ffffff'}
                    stroke="#1d4ed8"
                    strokeWidth="2.5"
                  />
                  <text
                    x={pt.x}
                    y={height + 16}
                    textAnchor="middle"
                    className="fill-slate-500 text-[10px] font-mono"
                  >
                    {pt.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      )}
    </div>
  );
}
