import { useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  BarChart3,
  Layers,
  Package,
  Users,
} from 'lucide-react';
import type { AuditMovementEntry, RackLetter } from '../types/warehouse';
import { extractRackLetter } from '../utils/validation';

type TrendRange = '7d' | '14d' | '30d' | 'all';

interface HistoryKpiPanelProps {
  entries: AuditMovementEntry[];
  loading: boolean;
  selectedRack: RackLetter | 'TODOS';
  searchQuery: string;
  onSelectRack: (rack: RackLetter | 'TODOS') => void;
  onSelectSearch: (term: string) => void;
}

function getLocalDateKey(iso: string): string | null {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return null;
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatShortDay(dateKey: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
  })
    .format(new Date(y, m - 1, d))
    .replace('.', '');
}

function formatAxisTick(value: number): string {
  if (value >= 1000) {
    const k = value / 1000;
    return `${k % 1 === 0 ? k.toFixed(0) : k.toFixed(1)}k`;
  }
  return String(Math.round(value));
}

function niceCeil(rawMax: number): number {
  if (rawMax <= 5) return 5;
  const magnitude = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const normalized = rawMax / magnitude;
  if (normalized <= 1.2) return 1.2 * magnitude;
  if (normalized <= 2) return 2 * magnitude;
  if (normalized <= 4) return 4 * magnitude;
  if (normalized <= 5) return 5 * magnitude;
  if (normalized <= 8) return 8 * magnitude;
  return 10 * magnitude;
}

function formatNumber(n: number): string {
  return new Intl.NumberFormat('es-MX').format(n);
}

interface DayBucket {
  dateKey: string;
  label: string;
  piecesPicked: number;
  discountsCount: number;
  adjustmentsCount: number;
  adjustmentNet: number;
  ordersCount: number;
}

interface RankedBucket {
  key: string;
  label: string;
  pieces: number;
  movements: number;
  adjustments: number;
  pct: number;
  sublabel: string;
}

export function HistoryKpiPanel({
  entries,
  loading,
  selectedRack,
  searchQuery,
  onSelectRack,
  onSelectSearch,
}: HistoryKpiPanelProps) {
  const [trendRange, setTrendRange] = useState<TrendRange>('all');
  const [activeDayKey, setActiveDayKey] = useState<string | null>(null);

  const summaryStats = useMemo(() => {
    let discountsCount = 0;
    let adjustmentsCount = 0;
    let discountedPieces = 0;
    let adjustmentAdded = 0;
    let adjustmentSubtracted = 0;
    const uniqueOrders = new Set<string>();
    const discountActiveDays = new Set<string>();

    for (const item of entries) {
      const dayKey = getLocalDateKey(item.createdAt);

      if (item.tipo === 'descuento') {
        if (dayKey) discountActiveDays.add(dayKey);
        discountsCount += 1;
        discountedPieces += Math.abs(item.cantidad);
        const orderKey = item.pedido.trim().toUpperCase();
        if (orderKey) uniqueOrders.add(orderKey);
      } else {
        adjustmentsCount += 1;
        if (item.cantidad > 0) adjustmentAdded += item.cantidad;
        else adjustmentSubtracted += Math.abs(item.cantidad);
      }
    }

    const avgPiecesPerDay =
      discountActiveDays.size > 0
        ? Math.round(discountedPieces / discountActiveDays.size)
        : 0;

    return {
      totalMovements: entries.length,
      discountsCount,
      adjustmentsCount,
      discountedPieces,
      adjustmentAdded,
      adjustmentSubtracted,
      uniqueOrdersCount: uniqueOrders.size,
      activeDaysCount: discountActiveDays.size,
      avgPiecesPerDay,
    };
  }, [entries]);

  const dailyBuckets: DayBucket[] = useMemo(() => {
    const map = new Map<
      string,
      {
        piecesPicked: number;
        discountsCount: number;
        adjustmentsCount: number;
        adjustmentNet: number;
        orders: Set<string>;
      }
    >();

    for (const item of entries) {
      const key = getLocalDateKey(item.createdAt);
      if (!key) continue;
      const bucket = map.get(key) ?? {
        piecesPicked: 0,
        discountsCount: 0,
        adjustmentsCount: 0,
        adjustmentNet: 0,
        orders: new Set<string>(),
      };

      if (item.tipo === 'descuento') {
        bucket.piecesPicked += Math.abs(item.cantidad);
        bucket.discountsCount += 1;
        const cleanPedido = item.pedido.trim().toUpperCase();
        if (cleanPedido) bucket.orders.add(cleanPedido);
      } else {
        bucket.adjustmentsCount += 1;
        bucket.adjustmentNet += item.cantidad;
      }
      map.set(key, bucket);
    }

    let sortedKeys = Array.from(map.keys()).sort();

    if (trendRange !== 'all') {
      const daysLimit = trendRange === '7d' ? 7 : trendRange === '14d' ? 14 : 30;
      const cutoff = new Date();
      cutoff.setHours(0, 0, 0, 0);
      cutoff.setDate(cutoff.getDate() - (daysLimit - 1));
      const cutoffKey = getLocalDateKey(cutoff.toISOString());
      if (cutoffKey) {
        sortedKeys = sortedKeys.filter((k) => k >= cutoffKey);
      }
    }

    return sortedKeys.map((dateKey) => {
      const b = map.get(dateKey)!;
      return {
        dateKey,
        label: formatShortDay(dateKey),
        piecesPicked: b.piecesPicked,
        discountsCount: b.discountsCount,
        adjustmentsCount: b.adjustmentsCount,
        adjustmentNet: b.adjustmentNet,
        ordersCount: b.orders.size,
      };
    });
  }, [entries, trendRange]);

  const maxDailyPieces = useMemo(
    () => niceCeil(Math.max(5, ...dailyBuckets.map((d) => d.piecesPicked))),
    [dailyBuckets]
  );

  const selectedDay = useMemo(() => {
    if (dailyBuckets.length === 0) return null;
    if (activeDayKey) {
      const match = dailyBuckets.find((d) => d.dateKey === activeDayKey);
      if (match) return match;
    }
    return dailyBuckets[dailyBuckets.length - 1];
  }, [dailyBuckets, activeDayKey]);

  const rackRanking: RankedBucket[] = useMemo(() => {
    const map = new Map<
      RackLetter,
      { pieces: number; movements: number; adjustments: number; locations: Set<string> }
    >();
    let totalVolume = 0;

    for (const item of entries) {
      const rack = extractRackLetter(item.ubicacion);
      const curr = map.get(rack) ?? {
        pieces: 0,
        movements: 0,
        adjustments: 0,
        locations: new Set<string>(),
      };
      curr.movements += 1;
      if (item.ubicacion) curr.locations.add(item.ubicacion);
      if (item.tipo === 'descuento') {
        const qty = Math.abs(item.cantidad);
        curr.pieces += qty;
        totalVolume += qty;
      } else {
        curr.adjustments += 1;
      }
      map.set(rack, curr);
    }

    return Array.from(map.entries())
      .map(([rack, data]) => ({
        key: rack,
        label: `Rack ${rack}`,
        pieces: data.pieces,
        movements: data.movements,
        adjustments: data.adjustments,
        pct: totalVolume > 0 ? Math.round((data.pieces / totalVolume) * 100) : 0,
        sublabel: `${data.movements} mov. · ${data.locations.size} ${data.locations.size === 1 ? 'ubic.' : 'ubics.'}`,
      }))
      .sort((a, b) => b.pieces - a.pieces || b.movements - a.movements)
      .slice(0, 6);
  }, [entries]);

  const operatorRanking: RankedBucket[] = useMemo(() => {
    const map = new Map<
      string,
      { label: string; pieces: number; movements: number; adjustments: number }
    >();
    let totalVolume = 0;

    for (const item of entries) {
      const rawName = (item.usuarioNombre || 'Sin identificar').trim();
      const key = rawName.toLowerCase();
      const curr = map.get(key) ?? {
        label: rawName,
        pieces: 0,
        movements: 0,
        adjustments: 0,
      };
      curr.movements += 1;
      if (item.tipo === 'descuento') {
        const qty = Math.abs(item.cantidad);
        curr.pieces += qty;
        totalVolume += qty;
      } else {
        curr.adjustments += 1;
      }
      map.set(key, curr);
    }

    return Array.from(map.entries())
      .map(([key, data]) => ({
        key,
        label: data.label,
        pieces: data.pieces,
        movements: data.movements,
        adjustments: data.adjustments,
        pct: totalVolume > 0 ? Math.round((data.pieces / totalVolume) * 100) : 0,
        sublabel: `${data.movements} mov.${data.adjustments > 0 ? ` · ${data.adjustments} aj.` : ''}`,
      }))
      .sort((a, b) => b.pieces - a.pieces || b.movements - a.movements)
      .slice(0, 6);
  }, [entries]);

  const skuRanking: RankedBucket[] = useMemo(() => {
    const map = new Map<
      string,
      { label: string; pieces: number; movements: number; adjustments: number; racks: Set<string> }
    >();
    let totalVolume = 0;

    for (const item of entries) {
      const rawSku = (item.sku || 'Sin SKU').trim().toUpperCase();
      const curr = map.get(rawSku) ?? {
        label: rawSku,
        pieces: 0,
        movements: 0,
        adjustments: 0,
        racks: new Set<string>(),
      };
      curr.movements += 1;
      if (item.ubicacion) curr.racks.add(extractRackLetter(item.ubicacion));
      if (item.tipo === 'descuento') {
        const qty = Math.abs(item.cantidad);
        curr.pieces += qty;
        totalVolume += qty;
      } else {
        curr.adjustments += 1;
      }
      map.set(rawSku, curr);
    }

    return Array.from(map.entries())
      .map(([key, data]) => ({
        key,
        label: data.label,
        pieces: data.pieces,
        movements: data.movements,
        adjustments: data.adjustments,
        pct: totalVolume > 0 ? Math.round((data.pieces / totalVolume) * 100) : 0,
        sublabel: `${data.movements} mov. · Rack ${Array.from(data.racks).sort().join(', ')}`,
      }))
      .sort((a, b) => b.pieces - a.pieces || b.movements - a.movements)
      .slice(0, 6);
  }, [entries]);

  const hasDiscountVolume = summaryStats.discountedPieces > 0;
  const maxRackScale = hasDiscountVolume
    ? Math.max(1, ...rackRanking.map((r) => r.pieces))
    : Math.max(1, ...rackRanking.map((r) => r.movements));
  const maxOperatorScale = hasDiscountVolume
    ? Math.max(1, ...operatorRanking.map((o) => o.pieces))
    : Math.max(1, ...operatorRanking.map((o) => o.movements));
  const maxSkuScale = hasDiscountVolume
    ? Math.max(1, ...skuRanking.map((s) => s.pieces))
    : Math.max(1, ...skuRanking.map((s) => s.movements));

  const normalizedSearch = searchQuery.trim().toLowerCase();

  return (
    <div className="space-y-4">
      {/* Fila 1: 4 indicadores clave (KPIs) */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <p className="text-xs font-medium text-slate-500">Movimientos</p>
          <p className="font-mono text-2xl sm:text-[26px] font-bold text-slate-900 tabular-nums mt-1 leading-none">
            {loading ? '—' : formatNumber(summaryStats.totalMovements)}
          </p>
          <p className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums">
            {loading
              ? 'Cargando...'
              : `${summaryStats.discountsCount} desc. · ${summaryStats.adjustmentsCount} aj.`}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <p className="text-xs font-medium text-slate-500">Piezas surtidas</p>
          <p className="font-mono text-2xl sm:text-[26px] font-bold text-blue-700 tabular-nums mt-1 leading-none">
            {loading ? '—' : formatNumber(summaryStats.discountedPieces)}
          </p>
          <p className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums">
            {loading
              ? 'Cargando...'
              : `${summaryStats.uniqueOrdersCount} ${summaryStats.uniqueOrdersCount === 1 ? 'pedido' : 'pedidos'}`}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <p className="text-xs font-medium text-slate-500">Ritmo diario</p>
          <p className="font-mono text-2xl sm:text-[26px] font-bold text-slate-900 tabular-nums mt-1 leading-none">
            {loading ? '—' : formatNumber(summaryStats.avgPiecesPerDay)}
          </p>
          <p className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums">
            {loading
              ? 'Cargando...'
              : `pzs/día · ${summaryStats.activeDaysCount} ${summaryStats.activeDaysCount === 1 ? 'día activo' : 'días activos'}`}
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <p className="text-xs font-medium text-slate-500">Ajustes aplicados</p>
          <p className="font-mono text-2xl sm:text-[26px] font-bold text-slate-900 tabular-nums mt-1 leading-none">
            {loading ? '—' : formatNumber(summaryStats.adjustmentsCount)}
          </p>
          <p className="text-[11px] text-slate-500 mt-2 font-mono tabular-nums">
            {loading
              ? 'Cargando...'
              : summaryStats.adjustmentsCount === 0
                ? 'Sin ajustes en vista'
                : `+${summaryStats.adjustmentAdded} / -${summaryStats.adjustmentSubtracted} pzs`}
          </p>
        </div>
      </div>

      {/* Fila 2: Gráfico 1 — Piezas surtidas por día (barras con eje Y y valores visibles) */}
      <section className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-700 shrink-0" />
              <h2 className="text-base font-bold text-slate-900">
                Piezas surtidas por día
              </h2>
            </div>
            <p className="text-xs text-slate-600 font-mono tabular-nums">
              {selectedDay ? (
                <>
                  <strong className="text-slate-900">{selectedDay.label}</strong>
                  {' · '}
                  <span className="text-blue-700 font-semibold">
                    {formatNumber(selectedDay.piecesPicked)} pzs
                  </span>
                  {' · '}
                  {selectedDay.ordersCount}{' '}
                  {selectedDay.ordersCount === 1 ? 'pedido' : 'pedidos'}
                  {' · '}
                  {selectedDay.discountsCount} desc.
                  {selectedDay.adjustmentsCount > 0 && (
                    <>
                      {' · '}
                      <span className="text-amber-700 font-semibold">
                        {selectedDay.adjustmentsCount} aj. (
                        {selectedDay.adjustmentNet >= 0 ? '+' : ''}
                        {selectedDay.adjustmentNet})
                      </span>
                    </>
                  )}
                </>
              ) : (
                'Sin movimientos registrados en el filtro actual'
              )}
            </p>
          </div>

          <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 shrink-0 self-start">
            {(
              [
                { id: '7d', label: '7 días' },
                { id: '14d', label: '14 días' },
                { id: '30d', label: '30 días' },
                { id: 'all', label: 'Todo' },
              ] as const
            ).map((opt) => {
              const active = trendRange === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setTrendRange(opt.id)}
                  className={`min-h-[34px] px-2.5 sm:px-3 rounded-lg text-[11px] sm:text-xs font-semibold transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {opt.label}
                </button>
              );
            })}
          </div>
        </div>

        {loading ? (
          <div className="h-56 rounded-2xl skeleton-shimmer" />
        ) : dailyBuckets.length === 0 ? (
          <div className="h-44 rounded-2xl bg-slate-50 flex items-center justify-center text-xs text-slate-500 px-4 text-center">
            {trendRange === 'all'
              ? 'No hay datos diarios para graficar con los filtros actuales.'
              : `No hay movimientos registrados en los últimos ${
                  trendRange === '7d' ? '7' : trendRange === '14d' ? '14' : '30'
                } días con los filtros actuales.`}
          </div>
        ) : (
          <div className="space-y-2">
            <div className="flex gap-2 sm:gap-3 pt-2">
              {/* Eje Y */}
              <div className="h-48 sm:h-56 flex flex-col justify-between items-end pr-1.5 text-[10px] sm:text-[11px] font-mono text-slate-400 tabular-nums shrink-0 pb-7">
                <span>{formatAxisTick(maxDailyPieces)}</span>
                <span>{formatAxisTick(maxDailyPieces * 0.75)}</span>
                <span>{formatAxisTick(maxDailyPieces * 0.5)}</span>
                <span>{formatAxisTick(maxDailyPieces * 0.25)}</span>
                <span>0</span>
              </div>

              {/* Área de barras con líneas guía */}
              <div className="relative flex-1 min-w-0">
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-x-0 top-0 bottom-7 flex flex-col justify-between"
                >
                  {[0, 1, 2, 3, 4].map((row) => (
                    <div
                      key={row}
                      className={`w-full ${
                        row === 4
                          ? 'border-b border-slate-200'
                          : 'border-b border-dashed border-slate-200/80'
                      }`}
                    />
                  ))}
                </div>

                <div className="relative z-10 h-48 sm:h-56 flex items-end gap-2 sm:gap-3 overflow-x-auto pb-0.5">
                  {dailyBuckets.map((day, idx) => {
                    const heightPct =
                      day.piecesPicked > 0
                        ? Math.max(4, Math.round((day.piecesPicked / maxDailyPieces) * 100))
                        : 0;
                    const isSelected = selectedDay?.dateKey === day.dateKey;
                    const hasOnlyAdjustments =
                      day.piecesPicked === 0 && day.adjustmentsCount > 0;

                    return (
                      <button
                        key={day.dateKey}
                        type="button"
                        onMouseEnter={() => setActiveDayKey(day.dateKey)}
                        onFocus={() => setActiveDayKey(day.dateKey)}
                        onClick={() => setActiveDayKey(day.dateKey)}
                        className="flex-1 min-w-[44px] h-full flex flex-col items-center justify-end group cursor-pointer focus:outline-none"
                      >
                        <div className="w-full flex-1 flex flex-col items-center justify-end pb-1">
                          <span
                            className={`font-mono text-[10px] sm:text-[11px] font-bold tabular-nums mb-1 transition-colors ${
                              isSelected
                                ? 'text-blue-700'
                                : hasOnlyAdjustments
                                  ? 'text-amber-700'
                                  : 'text-slate-600 group-hover:text-slate-900'
                            }`}
                          >
                            {day.piecesPicked > 0
                              ? formatNumber(day.piecesPicked)
                              : hasOnlyAdjustments
                                ? `${day.adjustmentsCount} aj.`
                                : '0'}
                          </span>

                          <div className="relative w-full flex-1 max-h-[calc(100%-20px)] flex items-end justify-center px-1 sm:px-2">
                            {day.adjustmentsCount > 0 && (
                              <span
                                title={`${day.adjustmentsCount} ajuste(s)`}
                                className="absolute -top-1 right-1 sm:right-2 w-2 h-2 rounded-full bg-amber-500 ring-2 ring-white"
                              />
                            )}
                            {heightPct > 0 ? (
                              <motion.div
                                initial={{ scaleY: 0 }}
                                animate={{ scaleY: 1 }}
                                transition={{
                                  duration: 0.32,
                                  delay: Math.min(idx * 0.03, 0.25),
                                  ease: [0.16, 1, 0.3, 1],
                                }}
                                style={{
                                  height: `${heightPct}%`,
                                  transformOrigin: 'bottom',
                                }}
                                className={`w-full max-w-[52px] rounded-t-lg transition-colors ${
                                  isSelected
                                    ? 'bg-blue-700'
                                    : 'bg-blue-200/90 group-hover:bg-blue-400'
                                }`}
                              />
                            ) : hasOnlyAdjustments ? (
                              <div className="w-full max-w-[52px] h-1.5 rounded-t-md bg-amber-400" />
                            ) : (
                              <div className="w-full max-w-[52px] h-0.5 bg-slate-200" />
                            )}
                          </div>
                        </div>

                        <span
                          className={`h-6 flex items-center font-mono text-[10px] sm:text-[11px] tabular-nums whitespace-nowrap transition-colors ${
                            isSelected
                              ? 'font-bold text-slate-900'
                              : 'font-medium text-slate-500'
                          }`}
                        >
                          {day.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-slate-500">
              <span>Haz clic o pasa el cursor sobre un día para ver el desglose.</span>
              <span className="inline-flex items-center gap-3">
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2.5 h-2.5 rounded-sm bg-blue-700" />
                  Piezas surtidas
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="w-2 h-2 rounded-full bg-amber-500" />
                  Día con ajustes
                </span>
              </span>
            </div>
          </div>
        )}
      </section>

      {/* Fila 3: 3 gráficos operativos comparativos en grid de 3 columnas */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-4 items-stretch">
        {/* Gráfico 2: Demanda por Rack */}
        <section className="bg-white rounded-3xl border border-slate-200/90 p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Layers className="w-4 h-4 text-slate-700 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Salida por Rack
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Toca un rack para filtrar el historial
              </p>
            </div>
            {selectedRack !== 'TODOS' && (
              <button
                type="button"
                onClick={() => onSelectRack('TODOS')}
                className="text-[11px] font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer"
              >
                Ver todos
              </button>
            )}
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-9 rounded-xl skeleton-shimmer" />
              ))}
            </div>
          ) : rackRanking.length === 0 ? (
            <div className="flex-1 min-h-[140px] rounded-2xl bg-slate-50 flex items-center justify-center text-xs text-slate-500 text-center px-3">
              Sin movimientos por rack.
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {rackRanking.map((item, idx) => {
                const metric = hasDiscountVolume ? item.pieces : item.movements;
                const widthPct =
                  metric > 0 ? Math.max(6, Math.round((metric / maxRackScale) * 100)) : 4;
                const isActive = selectedRack === item.key;

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() =>
                      onSelectRack(isActive ? 'TODOS' : (item.key as RackLetter))
                    }
                    className={`w-full text-left space-y-1.5 rounded-xl px-2 py-1.5 -mx-2 transition-colors cursor-pointer ${
                      isActive ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span
                        className={`font-semibold ${
                          isActive ? 'text-blue-800' : 'text-slate-900'
                        }`}
                      >
                        {item.label}
                        <span className="font-normal text-slate-500 ml-1.5 font-mono text-[11px]">
                          {item.sublabel}
                        </span>
                      </span>
                      <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {formatNumber(item.pieces)} pzs
                        <span className="font-normal text-slate-400 ml-1 text-[11px]">
                          {item.pct}%
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.35,
                          delay: idx * 0.04,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        style={{
                          width: `${widthPct}%`,
                          transformOrigin: 'left',
                        }}
                        className={`h-full rounded-full ${
                          isActive
                            ? 'bg-blue-700'
                            : hasDiscountVolume && item.pieces === 0
                              ? 'bg-amber-400'
                              : 'bg-slate-900'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Gráfico 3: Productividad por operador */}
        <section className="bg-white rounded-3xl border border-slate-200/90 p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Users className="w-4 h-4 text-emerald-700 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Productividad por operador
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Toca un nombre para ver sus movimientos
              </p>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-9 rounded-xl skeleton-shimmer" />
              ))}
            </div>
          ) : operatorRanking.length === 0 ? (
            <div className="flex-1 min-h-[140px] rounded-2xl bg-slate-50 flex items-center justify-center text-xs text-slate-500 text-center px-3">
              Sin actividad de operadores.
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {operatorRanking.map((item, idx) => {
                const metric = hasDiscountVolume ? item.pieces : item.movements;
                const widthPct =
                  metric > 0
                    ? Math.max(6, Math.round((metric / maxOperatorScale) * 100))
                    : 4;
                const isActive =
                  normalizedSearch.length > 0 &&
                  normalizedSearch === item.label.trim().toLowerCase();

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onSelectSearch(isActive ? '' : item.label)}
                    className={`w-full text-left space-y-1.5 rounded-xl px-2 py-1.5 -mx-2 transition-colors cursor-pointer ${
                      isActive ? 'bg-emerald-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p
                          className={`font-semibold break-words leading-snug ${
                            isActive ? 'text-emerald-800' : 'text-slate-900'
                          }`}
                        >
                          {item.label}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {item.sublabel}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {formatNumber(item.pieces)} pzs
                        <span className="font-normal text-slate-400 ml-1 text-[11px]">
                          {item.pct}%
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.35,
                          delay: idx * 0.04,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        style={{
                          width: `${widthPct}%`,
                          transformOrigin: 'left',
                        }}
                        className={`h-full rounded-full ${
                          isActive
                            ? 'bg-emerald-600'
                            : hasDiscountVolume && item.pieces === 0
                              ? 'bg-amber-400'
                              : 'bg-emerald-700/85'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        {/* Gráfico 4: Top SKUs con más movimiento */}
        <section className="bg-white rounded-3xl border border-slate-200/90 p-5 flex flex-col gap-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="flex items-center gap-2">
                <Package className="w-4 h-4 text-blue-700 shrink-0" />
                <h2 className="text-sm sm:text-base font-bold text-slate-900">
                  Top SKUs con más salida
                </h2>
              </div>
              <p className="text-xs text-slate-500 mt-0.5">
                Toca un SKU para filtrar su trazabilidad
              </p>
            </div>
          </div>

          {loading ? (
            <div className="space-y-3">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-9 rounded-xl skeleton-shimmer" />
              ))}
            </div>
          ) : skuRanking.length === 0 ? (
            <div className="flex-1 min-h-[140px] rounded-2xl bg-slate-50 flex items-center justify-center text-xs text-slate-500 text-center px-3">
              Sin movimientos por SKU.
            </div>
          ) : (
            <div className="space-y-3 flex-1">
              {skuRanking.map((item, idx) => {
                const metric = hasDiscountVolume ? item.pieces : item.movements;
                const widthPct =
                  metric > 0 ? Math.max(6, Math.round((metric / maxSkuScale) * 100)) : 4;
                const isActive =
                  normalizedSearch.length > 0 &&
                  normalizedSearch === item.label.trim().toLowerCase();

                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onSelectSearch(isActive ? '' : item.label)}
                    className={`w-full text-left space-y-1.5 rounded-xl px-2 py-1.5 -mx-2 transition-colors cursor-pointer ${
                      isActive ? 'bg-blue-50/90' : 'hover:bg-slate-50'
                    }`}
                  >
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <div className="min-w-0">
                        <p
                          className={`font-mono font-bold break-all leading-snug ${
                            isActive ? 'text-blue-800' : 'text-blue-700'
                          }`}
                        >
                          {item.label}
                        </p>
                        <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                          {item.sublabel}
                        </p>
                      </div>
                      <span className="font-mono font-bold text-slate-900 tabular-nums shrink-0">
                        {formatNumber(item.pieces)} pzs
                        <span className="font-normal text-slate-400 ml-1 text-[11px]">
                          {item.pct}%
                        </span>
                      </span>
                    </div>
                    <div className="w-full h-2.5 rounded-full bg-slate-100 overflow-hidden">
                      <motion.div
                        initial={{ scaleX: 0 }}
                        animate={{ scaleX: 1 }}
                        transition={{
                          duration: 0.35,
                          delay: idx * 0.04,
                          ease: [0.16, 1, 0.3, 1],
                        }}
                        style={{
                          width: `${widthPct}%`,
                          transformOrigin: 'left',
                        }}
                        className={`h-full rounded-full ${
                          isActive
                            ? 'bg-blue-700'
                            : hasDiscountVolume && item.pieces === 0
                              ? 'bg-amber-400'
                              : 'bg-blue-600'
                        }`}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
