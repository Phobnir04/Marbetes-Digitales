import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Boxes,
  Download,
  FileSpreadsheet,
  Printer,
  RefreshCw,
  Search,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { compareCaducidad, getExpirationStatus } from '../utils/expiration';
import type { RolePermissions } from '../utils/roles';
import { compareUbicaciones, extractBayNumber } from '../utils/validation';
import type { RackStockFilterPreset } from './BentoSummary';
import { LocatorCard } from './LocatorCard';
import { Breadcrumb, EmptyState, Pagination, Popover, Switch } from './ui/Primitives';

interface RackListViewProps {
  locators: Locator[];
  loading: boolean;
  permissions: RolePermissions;
  presetStockFilter?: RackStockFilterPreset;
  onRefresh: () => Promise<void>;
  onOpenCsvImport?: () => void;
  onOpenBatchQr?: (visibleLocators: Locator[]) => void;
  onExportCsv?: (visibleLocators: Locator[]) => void;
  onViewDetail: (locator: Locator) => void;
  onEdit: (locator: Locator) => void;
  onShowQr: (locator: Locator) => void;
}

export function RackListView({
  locators,
  loading,
  permissions,
  presetStockFilter = 'todos',
  onRefresh,
  onOpenCsvImport,
  onOpenBatchQr,
  onExportCsv,
  onViewDetail,
  onEdit,
  onShowQr,
}: RackListViewProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [filterByBay, setFilterByBay] = useState(false);
  const [selectedBay, setSelectedBay] = useState(1);
  const [stockFilter, setStockFilter] = useState<RackStockFilterPreset>(presetStockFilter);
  const [sortBy, setSortBy] = useState<'ubicacion' | 'caducidad' | 'menor_saldo'>('ubicacion');
  const [compactCards, setCompactCards] = useState(false);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [refreshing, setRefreshing] = useState(false);

  useEffect(() => {
    setStockFilter(presetStockFilter);
    if (presetStockFilter === 'por_vencer') {
      setSortBy('caducidad');
    }
    setCurrentPage(1);
  }, [presetStockFilter]);

  const touchStartY = useRef<number | null>(null);
  const [pullDistance, setPullDistance] = useState(0);

  const handleManualRefresh = async () => {
    if (refreshing) return;
    setRefreshing(true);
    try {
      await onRefresh();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  const handleTouchStart = (e: React.TouchEvent) => {
    if (window.scrollY <= 2) {
      touchStartY.current = e.touches[0].clientY;
    } else {
      touchStartY.current = null;
    }
  };

  const handleTouchMove = (e: React.TouchEvent) => {
    if (touchStartY.current === null) return;
    const delta = e.touches[0].clientY - touchStartY.current;
    if (delta > 0 && window.scrollY <= 2) {
      setPullDistance(Math.min(72, delta * 0.45));
    }
  };

  const handleTouchEnd = () => {
    if (pullDistance >= 52) {
      void handleManualRefresh();
    }
    touchStartY.current = null;
    setPullDistance(0);
  };

  const counts = useMemo(() => {
    let conSaldo = 0;
    let porVencer = 0;
    let agotados = 0;
    for (const loc of locators) {
      if (loc.saldoActual > 0) conSaldo += 1;
      else agotados += 1;
      if (getExpirationStatus(loc.caducidad).status !== 'ok') porVencer += 1;
    }
    return {
      todos: locators.length,
      conSaldo,
      porVencer,
      agotados,
    };
  }, [locators]);

  const autocompleteOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { label: string; sub: string; value: string }[] = [];
    for (const loc of locators) {
      if (
        loc.ubicacion.toLowerCase().includes(q) ||
        loc.sku.toLowerCase().includes(q) ||
        loc.responsableFijo.toLowerCase().includes(q)
      ) {
        results.push({
          label: `${loc.ubicacion} · ${loc.sku}`,
          sub: `${loc.responsableFijo} (${loc.saldoActual} pzs)`,
          value: loc.ubicacion,
        });
      }
      if (results.length >= 5) break;
    }
    return results;
  }, [locators, searchQuery]);

  const filteredLocators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = locators.filter((loc) => {
      if (stockFilter === 'con_saldo' && loc.saldoActual <= 0) {
        return false;
      }
      if (stockFilter === 'por_vencer' && getExpirationStatus(loc.caducidad).status === 'ok') {
        return false;
      }
      if (stockFilter === 'agotados' && loc.saldoActual > 0) {
        return false;
      }
      if (filterByBay && extractBayNumber(loc.ubicacion) !== selectedBay) {
        return false;
      }
      if (!q) return true;
      return (
        loc.ubicacion.toLowerCase().includes(q) ||
        loc.sku.toLowerCase().includes(q) ||
        loc.lote.toLowerCase().includes(q) ||
        loc.responsableFijo.toLowerCase().includes(q) ||
        loc.descripcion.toLowerCase().includes(q)
      );
    });

    if (sortBy === 'caducidad') {
      return [...list].sort((a, b) => {
        const expDiff = compareCaducidad(a.caducidad, b.caducidad);
        return expDiff !== 0 ? expDiff : compareUbicaciones(a.ubicacion, b.ubicacion);
      });
    }
    if (sortBy === 'menor_saldo') {
      return [...list].sort((a, b) => {
        const saldoDiff = a.saldoActual - b.saldoActual;
        return saldoDiff !== 0 ? saldoDiff : compareUbicaciones(a.ubicacion, b.ubicacion);
      });
    }
    return list;
  }, [locators, searchQuery, filterByBay, selectedBay, stockFilter, sortBy]);

  // Reiniciar o ajustar página cuando cambian filtros
  useEffect(() => {
    setCurrentPage(1);
  }, [searchQuery, filterByBay, selectedBay, stockFilter, sortBy, pageSize]);

  const totalPages = Math.max(1, Math.ceil(filteredLocators.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedLocators = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredLocators.slice(start, start + pageSize);
  }, [filteredLocators, safePage, pageSize]);

  return (
    <div
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className="space-y-4 pb-16"
    >
      {(pullDistance > 8 || refreshing) && (
        <div
          style={{ height: refreshing ? 44 : pullDistance }}
          className="flex items-center justify-center text-xs font-medium text-blue-700 overflow-hidden transition-all"
        >
          <RefreshCw className={`w-4 h-4 mr-2 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Sincronizando Rack A...' : 'Suelta para actualizar'}</span>
        </div>
      )}

      {filterByBay && (
        <Breadcrumb
          items={[
            {
              label: 'Rack A',
              onClick: () => setFilterByBay(false),
            },
            {
              label: `Columna A-${String(selectedBay).padStart(2, '0')}`,
              mono: true,
            },
          ]}
        />
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Localizadores Rack A
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {filteredLocators.length} de {locators.length} marbetes mostrados
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {permissions.canEditLocators && onOpenCsvImport && (
            <button
              type="button"
              onClick={onOpenCsvImport}
              aria-label="Importar localizadores desde CSV"
              className="min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <FileSpreadsheet className="w-4 h-4 text-blue-700" />
              <span className="hidden sm:inline">Importar CSV</span>
            </button>
          )}

          {permissions.canGenerateQr && onOpenBatchQr && (
            <button
              type="button"
              disabled={filteredLocators.length === 0}
              onClick={() => onOpenBatchQr(filteredLocators)}
              aria-label="Imprimir lote de códigos QR"
              className="min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span className="hidden sm:inline">QRs</span>
            </button>
          )}

          {permissions.canExportCsv && onExportCsv && (
            <button
              type="button"
              disabled={filteredLocators.length === 0}
              onClick={() => onExportCsv(filteredLocators)}
              aria-label="Exportar inventario Rack A a CSV"
              className="min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer"
            >
              <Download className="w-4 h-4" />
              <span className="hidden sm:inline">CSV</span>
            </button>
          )}

          <button
            type="button"
            onClick={handleManualRefresh}
            aria-label="Actualizar lista de localizadores"
            className="min-w-[44px] min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-700 text-xs font-semibold flex items-center gap-2 shrink-0 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin text-blue-700' : ''}`} />
            <span className="hidden sm:inline">Actualizar</span>
          </button>
        </div>
      </div>

      {/* Buscador, tabs segmentadas y controles */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-4">
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onFocus={() => setShowSuggestions(true)}
            onBlur={() => setTimeout(() => setShowSuggestions(false), 160)}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSuggestions(true);
            }}
            placeholder="Buscar ubicación (A-12-1), SKU, lote o responsable..."
            className="w-full min-h-[48px] pl-11 pr-10 rounded-xl border border-slate-200 bg-slate-50 focus:bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              aria-label="Limpiar búsqueda"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {showSuggestions && autocompleteOptions.length > 0 && (
            <div className="absolute left-0 right-0 top-[54px] z-30 bg-white rounded-2xl border border-slate-200 shadow-xl p-1.5">
              {autocompleteOptions.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchQuery(opt.value);
                    setShowSuggestions(false);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-left hover:bg-blue-50 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <span className="font-mono text-sm font-bold text-slate-900">{opt.label}</span>
                  <span className="text-xs text-slate-500 truncate">{opt.sub}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Filtrar por saldo o caducidad"
          className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100"
        >
          {(
            [
              { id: 'todos', label: `Todos (${counts.todos})` },
              { id: 'con_saldo', label: `Con saldo (${counts.conSaldo})` },
              { id: 'por_vencer', label: `Por vencer (${counts.porVencer})` },
              { id: 'agotados', label: `Agotados (${counts.agotados})` },
            ] as const
          ).map((tab) => {
            const active = stockFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStockFilter(tab.id)}
                className={`relative min-h-[38px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="rackStockFilterTab"
                    transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
                    className="absolute inset-0 bg-white rounded-lg shadow-sm"
                  />
                )}
                <span className="relative z-10">{tab.label}</span>
              </button>
            );
          })}
        </div>

        <div className="pt-2 border-t border-slate-100 flex flex-col gap-3">
          <div className="flex flex-wrap items-center justify-between gap-3 w-full">
            <Switch
              checked={filterByBay}
              onChange={setFilterByBay}
              label={
                filterByBay
                  ? `Solo columna A-${String(selectedBay).padStart(2, '0')}`
                  : 'Filtrar por columna'
              }
            />

            <div className="flex items-center gap-2 ml-auto">
              <Popover
                ariaLabel="Preferencias de vista"
                trigger={
                  <button
                    type="button"
                    aria-label="Opciones de visualización"
                    className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                    <span>Vista</span>
                  </button>
                }
              >
                <div className="space-y-3">
                  <p className="text-xs font-bold text-slate-900">Preferencias de lista</p>
                  <Switch
                    checked={compactCards}
                    onChange={setCompactCards}
                    label="Modo compacto"
                    description="Muestra más ubicaciones por pantalla en handheld"
                  />
                </div>
              </Popover>

              <select
                id="rack-sort"
                aria-label="Ordenar localizadores"
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'ubicacion' | 'caducidad' | 'menor_saldo')
                }
                className="min-h-[40px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/20"
              >
                <option value="ubicacion">Ubicación (A-01 → A-54)</option>
                <option value="caducidad">Caducidad (FEFO)</option>
                <option value="menor_saldo">Menor saldo</option>
              </select>
            </div>
          </div>

          {filterByBay && (
            <div className="w-full flex items-center gap-3 pt-1">
              <span className="font-mono text-xs text-slate-500 tabular-nums">A-01</span>
              <input
                type="range"
                min={1}
                max={54}
                value={selectedBay}
                onChange={(e) => setSelectedBay(parseInt(e.target.value, 10))}
                aria-label="Seleccionar columna de Rack A"
                className="flex-1 warehouse-slider cursor-pointer"
              />
              <span className="font-mono text-xs text-slate-500 tabular-nums">A-54</span>
            </div>
          )}
        </div>
      </div>

      {/* Lista de localizadores */}
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando localizadores">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4"
            >
              <div className="space-y-2.5 flex-1">
                <div className="flex items-center gap-3">
                  <div className="h-5 w-20 rounded-md skeleton-shimmer" />
                  <div className="h-4 w-28 rounded-md skeleton-shimmer" />
                </div>
                <div className="h-3.5 w-56 rounded-md skeleton-shimmer" />
                <div className="h-3.5 w-36 rounded-md skeleton-shimmer" />
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="h-9 w-20 rounded-lg skeleton-shimmer" />
                <div className="h-11 w-20 rounded-xl skeleton-shimmer" />
              </div>
            </div>
          ))}
        </div>
      ) : filteredLocators.length === 0 ? (
        <EmptyState
          icon={<Boxes className="w-6 h-6" />}
          title={
            locators.length === 0
              ? 'No hay localizadores creados en Rack A'
              : 'Sin coincidencias para tu filtro'
          }
          description={
            locators.length === 0
              ? permissions.canEditLocators
                ? 'Usa el botón + para registrar el primer marbete digital o importa un CSV.'
                : 'Aún no hay localizadores registrados en Rack A.'
              : 'Ajusta el texto de búsqueda o cambia la pestaña de filtro.'
          }
          actionLabel={
            locators.length > 0 && (searchQuery || filterByBay || stockFilter !== 'todos')
              ? 'Mostrar todo Rack A'
              : undefined
          }
          onAction={() => {
            setSearchQuery('');
            setFilterByBay(false);
            setStockFilter('todos');
          }}
        />
      ) : (
        <>
          <div className="space-y-3">
            <AnimatePresence initial={false}>
              {paginatedLocators.map((locator, idx) => (
                <LocatorCard
                  key={locator.id}
                  locator={locator}
                  canEdit={permissions.canEditLocators}
                  canGenerateQr={permissions.canGenerateQr}
                  compact={compactCards}
                  onViewDetail={onViewDetail}
                  onEdit={onEdit}
                  onShowQr={onShowQr}
                  index={idx}
                />
              ))}
            </AnimatePresence>
          </div>

          <Pagination
            currentPage={safePage}
            totalItems={filteredLocators.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}
    </div>
  );
}
