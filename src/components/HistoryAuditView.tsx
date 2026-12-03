import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import { Download, ExternalLink, History, RefreshCw, Search, X } from 'lucide-react';
import { warehouseRepository } from '../repositories/supabaseWarehouseAdapter';
import type { AuditMovementEntry, Locator } from '../types/warehouse';
import { exportAuditMovementsCsv } from '../utils/csvExport';
import { MovementsTrendLineChart } from './ui/Charts';
import { Badge, EmptyState, Pagination, Tooltip } from './ui/Primitives';

interface HistoryAuditViewProps {
  locators: Locator[];
  onOpenMarbeteById: (locatorId: string) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function formatAuditDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function HistoryAuditView({
  locators,
  onOpenMarbeteById,
  onNotify,
}: HistoryAuditViewProps) {
  const [entries, setEntries] = useState<AuditMovementEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'todos' | 'descuento' | 'ajuste'>('todos');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const movementSignature = useMemo(
    () => locators.map((l) => `${l.id}:${l.movimientosCount}`).join('|'),
    [locators]
  );

  const loadHistory = useCallback(
    async (manual = false) => {
      setLoading(true);
      try {
        const rows = await warehouseRepository.fetchGlobalMovements(locators);
        setEntries(rows);
        if (manual) {
          onNotify('info', `Bitácora actualizada (${rows.length} movimientos).`);
        }
      } catch (err) {
        onNotify(
          'error',
          err instanceof Error ? err.message : 'No se pudo consultar la bitácora global.'
        );
      } finally {
        setLoading(false);
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [movementSignature, onNotify]
  );

  useEffect(() => {
    void loadHistory(false);
  }, [loadHistory]);

  const filteredEntries = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((item) => {
      if (typeFilter !== 'todos' && item.tipo !== typeFilter) return false;
      if (!q) return true;
      return (
        item.ubicacion.toLowerCase().includes(q) ||
        item.sku.toLowerCase().includes(q) ||
        item.pedido.toLowerCase().includes(q) ||
        item.usuarioNombre.toLowerCase().includes(q) ||
        item.responsableFijoSnapshot.toLowerCase().includes(q) ||
        item.observaciones.toLowerCase().includes(q)
      );
    });
  }, [entries, searchQuery, typeFilter]);

  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, typeFilter, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredEntries.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEntries = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredEntries.slice(start, start + pageSize);
  }, [filteredEntries, safePage, pageSize]);

  const stats = useMemo(() => {
    let discountsCount = 0;
    let discountedPieces = 0;
    let adjustmentsCount = 0;
    for (const item of filteredEntries) {
      if (item.tipo === 'descuento') {
        discountsCount += 1;
        discountedPieces += Math.abs(item.cantidad);
      } else {
        adjustmentsCount += 1;
      }
    }
    return {
      total: filteredEntries.length,
      discountsCount,
      discountedPieces,
      adjustmentsCount,
    };
  }, [filteredEntries]);

  const handleExportCsv = () => {
    if (filteredEntries.length === 0) {
      onNotify('info', 'No hay movimientos para exportar con el filtro actual.');
      return;
    }
    exportAuditMovementsCsv(filteredEntries);
    onNotify('success', `Bitácora CSV exportada (${filteredEntries.length} registros).`);
  };

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Bitácora Global · Rack A
          </h1>
          <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
            Trazabilidad inmutable de descuentos por pedido y ajustes de supervisión
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleExportCsv}
            disabled={loading || filteredEntries.length === 0}
            className="min-h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Exportar CSV</span>
          </button>

          <button
            type="button"
            onClick={() => void loadHistory(true)}
            aria-label="Actualizar bitácora global"
            className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin text-blue-700' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* KPIs */}
      <div className="grid grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <div className="flex items-center gap-1.5">
            <p className="text-xs text-slate-500">Movimientos</p>
            <Tooltip content="Total de registros inmutables que coinciden con los filtros activos." />
          </div>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {loading ? '—' : stats.total}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <p className="text-xs text-slate-500">Piezas surtidas</p>
          <p className="font-mono text-2xl font-bold text-blue-700 tabular-nums mt-1">
            {loading ? '—' : stats.discountedPieces}
          </p>
        </div>
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4">
          <p className="text-xs text-slate-500">Ajustes</p>
          <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
            {loading ? '—' : stats.adjustmentsCount}
          </p>
        </div>
      </div>

      {/* Gráfica de tendencia lineal (Line Chart) */}
      <MovementsTrendLineChart entries={filteredEntries} loading={loading} />

      {/* Buscador + Control segmentado */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Buscar por # de pedido, ubicación (A-08-1), SKU, operador o responsable..."
            className="w-full min-h-[48px] pl-11 pr-10 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda de bitácora"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Filtrar tipo de movimiento"
          className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100"
        >
          {(
            [
              { id: 'todos', label: 'Todos' },
              { id: 'descuento', label: 'Descuentos' },
              { id: 'ajuste', label: 'Ajustes' },
            ] as const
          ).map((tab) => {
            const active = typeFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setTypeFilter(tab.id)}
                className={`relative min-h-[40px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors cursor-pointer ${
                  active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="historyTypeTab"
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 bg-white rounded-lg shadow-sm"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Listado paginado de movimientos */}
      <div className="bg-white rounded-3xl border border-slate-200/90 overflow-hidden">
        {loading ? (
          <div className="p-5 space-y-3" aria-busy="true" aria-label="Cargando bitácora">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-20 rounded-2xl skeleton-shimmer" />
            ))}
          </div>
        ) : filteredEntries.length === 0 ? (
          <EmptyState
            icon={<History className="w-6 h-6" />}
            title={
              entries.length === 0
                ? 'Sin movimientos registrados en Rack A'
                : 'Sin movimientos que coincidan con el filtro'
            }
            description={
              entries.length === 0
                ? 'Cada descuento de Picker o ajuste de Supervisor aparecerá aquí automáticamente.'
                : 'Prueba limpiando la búsqueda o cambiando el tipo de movimiento.'
            }
            actionLabel={
              entries.length > 0 && (searchQuery || typeFilter !== 'todos')
                ? 'Limpiar filtros'
                : undefined
            }
            onAction={() => {
              setSearchQuery('');
              setTypeFilter('todos');
            }}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {paginatedEntries.map((entry, idx) => {
              const isPositive = entry.cantidad > 0;
              const deltaText = isPositive ? `+${entry.cantidad}` : `${entry.cantidad}`;
              return (
                <motion.div
                  key={`${entry.locatorId}-${entry.id}`}
                  initial={{ opacity: 0, y: 10 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{
                    duration: 0.2,
                    delay: Math.min(idx * 0.025, 0.2),
                    ease: [0.16, 1, 0.3, 1],
                  }}
                  className="p-4 sm:p-5 hover:bg-slate-50/80 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-3"
                >
                  <div className="min-w-0 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                      <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                        {entry.ubicacion}
                      </span>
                      <span aria-hidden="true" className="text-slate-300">
                        /
                      </span>
                      <span className="font-mono text-sm font-semibold text-blue-700">
                        {entry.sku}
                      </span>
                      <Badge tone={entry.tipo === 'ajuste' ? 'neutral' : 'info'}>
                        {entry.tipo === 'ajuste' ? 'Ajuste' : 'Descuento'}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        Pedido:{' '}
                        <strong className="font-mono text-slate-900">{entry.pedido}</strong>
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      <span>
                        Registrado por:{' '}
                        <strong className="text-slate-900">{entry.usuarioNombre}</strong>
                      </span>
                      <span>
                        Responsable fijo:{' '}
                        <strong className="text-slate-900">
                          {entry.responsableFijoSnapshot}
                        </strong>
                      </span>
                      <span className="font-mono text-slate-500 tabular-nums">
                        {formatAuditDate(entry.createdAt)}
                      </span>
                    </div>

                    {entry.observaciones && (
                      <p className="text-xs text-slate-600">
                        <span className="font-semibold">Obs.:</span> {entry.observaciones}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center justify-between lg:justify-end gap-4 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                    <div className="text-left lg:text-right">
                      <p
                        className={`font-mono text-base font-bold tabular-nums ${
                          isPositive ? 'text-emerald-700' : 'text-blue-700'
                        }`}
                      >
                        {deltaText} pzs
                      </p>
                      <p className="font-mono text-xs text-slate-500 tabular-nums">
                        {entry.saldoAnterior} → {entry.saldoResultante} pzs
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={() => onOpenMarbeteById(entry.locatorId)}
                      className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                    >
                      <span>Marbete</span>
                      <ExternalLink className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      <Pagination
        currentPage={safePage}
        totalItems={filteredEntries.length}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={[12, 25, 50]}
      />
    </div>
  );
}
