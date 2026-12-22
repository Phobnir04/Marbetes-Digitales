import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Boxes,
  Download,
  FileSpreadsheet,
  Layers,
  MoreHorizontal,
  PackagePlus,
  Printer,
  RefreshCw,
  Search,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import { RACK_LETTERS, type Locator, type RackLetter } from '../types/warehouse';
import { compareCaducidad, getExpirationStatus } from '../utils/expiration';
import type { RolePermissions } from '../utils/roles';
import {
  compareLocators,
  compareUbicaciones,
  extractBayNumber,
  extractRackLetter,
  isLocatorEmpty,
} from '../utils/validation';
import type { RackStockFilterPreset } from './BentoSummary';
import { LocatorCard } from './LocatorCard';
import type { RangeModalMode } from './RangeLocatorModal';
import { EmptyState, Pagination, Popover } from './ui/Primitives';

interface RackListViewProps {
  locators: Locator[];
  loading: boolean;
  permissions: RolePermissions;
  presetStockFilter?: RackStockFilterPreset;
  selectedRack?: RackLetter | 'TODOS';
  loadedRacks?: ReadonlySet<RackLetter>;
  allRacksLoaded?: boolean;
  rackCountsOverride?: Partial<Record<RackLetter, number>>;
  totalAllCountOverride?: number;
  onSelectedRackChange?: (rack: RackLetter | 'TODOS') => void;
  onRefresh: () => Promise<void>;
  onOpenRangeCreate?: (rack: RackLetter, mode?: RangeModalMode) => void;
  onOpenCsvImport?: () => void;
  onOpenBatchQr?: (visibleLocators: Locator[]) => void;
  onExportCsv?: (visibleLocators: Locator[]) => void;
  onOpenMarbete: (locator: Locator) => void;
}

export function RackListView({
  locators,
  loading,
  permissions,
  presetStockFilter = 'todos',
  selectedRack: controlledRack,
  loadedRacks,
  allRacksLoaded = false,
  rackCountsOverride,
  totalAllCountOverride,
  onSelectedRackChange,
  onRefresh,
  onOpenRangeCreate,
  onOpenCsvImport,
  onOpenBatchQr,
  onExportCsv,
  onOpenMarbete,
}: RackListViewProps) {
  const [internalRack, setInternalRack] = useState<RackLetter | 'TODOS'>('A');
  const selectedRack = controlledRack ?? internalRack;

  const updateSelectedRack = (rack: RackLetter | 'TODOS') => {
    setInternalRack(rack);
    onSelectedRackChange?.(rack);
    setSelectedBay(0);
  };

  const [searchQuery, setSearchQuery] = useState('');
  const [showSuggestions, setShowSuggestions] = useState(false);
  const [selectedBay, setSelectedBay] = useState<number>(0); // 0 = todas
  const [stockFilter, setStockFilter] = useState<RackStockFilterPreset>(presetStockFilter);
  const [sortBy, setSortBy] = useState<'ubicacion' | 'caducidad' | 'menor_saldo'>('ubicacion');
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

  const rackStats = useMemo(() => {
    const localMap = new Map<RackLetter, number>();
    for (const r of RACK_LETTERS) localMap.set(r, 0);
    for (const loc of locators) {
      const r = extractRackLetter(loc.ubicacion);
      localMap.set(r, (localMap.get(r) ?? 0) + 1);
    }
    const finalMap = new Map<RackLetter, number>();
    for (const r of RACK_LETTERS) {
      const isLoaded = allRacksLoaded || loadedRacks?.has(r);
      if (isLoaded || rackCountsOverride?.[r] === undefined) {
        finalMap.set(r, localMap.get(r) ?? 0);
      } else {
        finalMap.set(r, rackCountsOverride[r] ?? 0);
      }
    }
    return finalMap;
  }, [locators, loadedRacks, allRacksLoaded, rackCountsOverride]);

  const todosTabCount =
    allRacksLoaded || totalAllCountOverride === undefined
      ? locators.length
      : totalAllCountOverride;

  const rackScopedLocators = useMemo(() => {
    if (selectedRack === 'TODOS') return locators;
    return locators.filter((loc) => extractRackLetter(loc.ubicacion) === selectedRack);
  }, [locators, selectedRack]);

  const uniqueLocationsInScope = useMemo(
    () => new Set(rackScopedLocators.map((l) => l.ubicacion)).size,
    [rackScopedLocators]
  );

  const counts = useMemo(() => {
    let conSaldo = 0;
    let porVencer = 0;
    let agotados = 0;
    let vacios = 0;
    let skus = 0;
    for (const loc of rackScopedLocators) {
      if (isLocatorEmpty(loc)) {
        vacios += 1;
        continue;
      }
      skus += 1;
      if (loc.saldoActual > 0) conSaldo += 1;
      else agotados += 1;
      if (getExpirationStatus(loc.caducidad).status !== 'ok') porVencer += 1;
    }
    return {
      todos: rackScopedLocators.length,
      skus,
      conSaldo,
      porVencer,
      agotados,
      vacios,
    };
  }, [rackScopedLocators]);

  const occupiedBays = useMemo(() => {
    const set = new Set<number>();
    for (const loc of rackScopedLocators) {
      const bay = extractBayNumber(loc.ubicacion);
      if (bay >= 1 && bay <= 54) set.add(bay);
    }
    return Array.from(set).sort((a, b) => a - b);
  }, [rackScopedLocators]);

  const autocompleteOptions = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    const results: { key: string; label: string; desc?: string; sub: string; value: string }[] = [];
    for (const loc of rackScopedLocators) {
      if (
        loc.ubicacion.toLowerCase().includes(q) ||
        loc.sku.toLowerCase().includes(q) ||
        loc.descripcion.toLowerCase().includes(q) ||
        loc.responsableFijo.toLowerCase().includes(q)
      ) {
        const empty = isLocatorEmpty(loc);
        results.push({
          key: loc.id,
          label: empty ? `${loc.ubicacion} · Vacío` : `${loc.ubicacion} · ${loc.sku}`,
          desc: loc.descripcion.trim() || undefined,
          sub: empty ? 'Sin SKU' : `${loc.saldoActual} pzs`,
          value: loc.ubicacion,
        });
      }
      if (results.length >= 5) break;
    }
    return results;
  }, [rackScopedLocators, searchQuery]);

  const filteredLocators = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const list = rackScopedLocators.filter((loc) => {
      const empty = isLocatorEmpty(loc);
      if (stockFilter === 'con_saldo' && loc.saldoActual <= 0) return false;
      if (
        stockFilter === 'por_vencer' &&
        (empty || getExpirationStatus(loc.caducidad).status === 'ok')
      ) {
        return false;
      }
      if (stockFilter === 'agotados' && (empty || loc.saldoActual > 0)) return false;
      if (stockFilter === 'vacios' && !empty) return false;
      if (selectedBay > 0 && extractBayNumber(loc.ubicacion) !== selectedBay) return false;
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
        return expDiff !== 0 ? expDiff : compareLocators(a, b);
      });
    }
    if (sortBy === 'menor_saldo') {
      return [...list].sort((a, b) => {
        const saldoDiff = a.saldoActual - b.saldoActual;
        return saldoDiff !== 0 ? saldoDiff : compareLocators(a, b);
      });
    }
    return [...list].sort(compareLocators);
  }, [rackScopedLocators, searchQuery, selectedBay, stockFilter, sortBy]);

  const groupedLocations = useMemo(() => {
    const map = new Map<string, Locator[]>();
    for (const loc of filteredLocators) {
      const group = map.get(loc.ubicacion);
      if (group) {
        group.push(loc);
      } else {
        map.set(loc.ubicacion, [loc]);
      }
    }

    const groups = Array.from(map.entries()).map(([ubicacion, items]) => ({
      ubicacion,
      items: [...items].sort(compareLocators),
    }));

    if (sortBy === 'ubicacion') {
      groups.sort((a, b) => compareUbicaciones(a.ubicacion, b.ubicacion));
    }
    return groups;
  }, [filteredLocators, sortBy]);

  useEffect(() => {
    setCurrentPage(1);
  }, [selectedRack, searchQuery, selectedBay, stockFilter, sortBy, pageSize]);

  const totalPages = Math.max(1, Math.ceil(groupedLocations.length / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedGroups = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return groupedLocations.slice(start, start + pageSize);
  }, [groupedLocations, safePage, pageSize]);

  const hasToolsMenu = Boolean(
    (permissions.canCreateLocators && (onOpenRangeCreate || onOpenCsvImport)) ||
      (permissions.canGenerateQr && onOpenBatchQr) ||
      (permissions.canExportCsv && onExportCsv)
  );

  const headingTitle = selectedRack === 'TODOS' ? 'Racks A–L' : `Rack ${selectedRack}`;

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
          <span>{refreshing ? 'Actualizando...' : 'Suelta para actualizar'}</span>
        </div>
      )}

      <div className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            {headingTitle}
          </h1>
          <p className="text-xs sm:text-sm text-slate-500">
            {uniqueLocationsInScope}{' '}
            {uniqueLocationsInScope === 1 ? 'ubicación' : 'ubicaciones'} ·{' '}
            {counts.skus} {counts.skus === 1 ? 'SKU' : 'SKUs'}
            {counts.vacios > 0
              ? ` · ${counts.vacios} ${counts.vacios === 1 ? 'vacío' : 'vacíos'}`
              : ''}
          </p>
        </div>

        {hasToolsMenu && (
          <Popover
            ariaLabel="Opciones de inventario"
            widthClass="w-64"
            trigger={
              <button
                type="button"
                className="min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-2 shrink-0 cursor-pointer"
              >
                <MoreHorizontal className="w-4 h-4 text-slate-600" />
                <span>Opciones</span>
              </button>
            }
          >
            {(close) => {
              const targetRack: RackLetter = selectedRack === 'TODOS' ? 'A' : selectedRack;
              return (
                <div className="space-y-1">
                  {permissions.canCreateLocators && onOpenRangeCreate && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onOpenRangeCreate(targetRack, 'create');
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                      >
                        <Layers className="w-4 h-4 shrink-0" />
                        <span>Crear vacíos por rango</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onOpenRangeCreate(targetRack, 'assign_sku');
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                      >
                        <PackagePlus className="w-4 h-4 text-blue-700 shrink-0" />
                        <span>Asignar SKU por rango</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onOpenRangeCreate(targetRack, 'assign_responsible');
                        }}
                        className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                      >
                        <UserCheck className="w-4 h-4 text-blue-700 shrink-0" />
                        <span>Asignar responsable por rango</span>
                      </button>

                      {permissions.canDeleteLocators && (
                        <button
                          type="button"
                          onClick={() => {
                            close();
                            onOpenRangeCreate(targetRack, 'delete');
                          }}
                          className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4 shrink-0" />
                          <span>Borrar por rango</span>
                        </button>
                      )}

                      <div className="my-1 border-t border-slate-100" />
                    </>
                  )}

                  {permissions.canCreateLocators && onOpenCsvImport && (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        onOpenCsvImport();
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                    >
                      <FileSpreadsheet className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>Subir archivo CSV</span>
                    </button>
                  )}

                {permissions.canGenerateQr && onOpenBatchQr && (
                  <button
                    type="button"
                    onClick={() => {
                      close();
                      onOpenBatchQr(filteredLocators);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                  >
                    <Printer className="w-4 h-4 text-slate-600 shrink-0" />
                    <span>Imprimir etiquetas QR</span>
                  </button>
                )}

                {permissions.canExportCsv && onExportCsv && (
                  <button
                    type="button"
                    disabled={filteredLocators.length === 0}
                    onClick={() => {
                      close();
                      onExportCsv(filteredLocators);
                    }}
                    className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 disabled:opacity-40 flex items-center gap-2.5 cursor-pointer"
                  >
                    <Download className="w-4 h-4 text-slate-600 shrink-0" />
                    <span>Descargar inventario CSV</span>
                  </button>
                )}
                </div>
              );
            }}
          </Popover>
        )}
      </div>

      {/* Selector de Rack A–L */}
      <div
        role="tablist"
        aria-label="Seleccionar rack"
        className="flex items-center gap-1.5 overflow-x-auto pb-1 -mx-1 px-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={selectedRack === 'TODOS'}
          onClick={() => updateSelectedRack('TODOS')}
          className={`min-h-[40px] px-3.5 rounded-xl text-xs font-semibold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
            selectedRack === 'TODOS'
              ? 'bg-slate-900 text-white border-slate-900'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`}
        >
          Todos ({todosTabCount})
        </button>

        {RACK_LETTERS.map((letter) => {
          const active = selectedRack === letter;
          const count = rackStats.get(letter) ?? 0;
          return (
            <button
              key={letter}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => updateSelectedRack(letter)}
              className={`min-h-[40px] min-w-[46px] px-2.5 rounded-xl font-mono text-xs font-bold whitespace-nowrap shrink-0 border transition-colors cursor-pointer ${
                active
                  ? 'bg-blue-700 text-white border-blue-700'
                  : count > 0
                    ? 'bg-white text-slate-800 border-slate-200 hover:bg-slate-50'
                    : 'bg-slate-50 text-slate-400 border-slate-200/80 hover:text-slate-700 hover:bg-white'
              }`}
            >
              {letter}
              {count > 0 ? ` · ${count}` : ''}
            </button>
          );
        })}
      </div>

      {/* Buscador y filtros */}
      <div className="bg-white rounded-2xl border border-slate-200/90 p-4 space-y-3">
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
            placeholder="Buscar ubicación, SKU, descripción, lote o responsable..."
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
                  key={opt.key}
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    setSearchQuery(opt.value);
                    setShowSuggestions(false);
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl text-left hover:bg-blue-50 flex items-center justify-between gap-2 cursor-pointer"
                >
                  <div className="min-w-0">
                    <span className="font-mono text-sm font-bold text-slate-900 block">
                      {opt.label}
                    </span>
                    {opt.desc && (
                      <span className="text-xs text-slate-500 block break-words">
                        {opt.desc}
                      </span>
                    )}
                  </div>
                  <span className="text-xs text-slate-500 font-mono shrink-0">{opt.sub}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div
          role="tablist"
          aria-label="Filtrar por estado"
          className="grid grid-cols-2 sm:grid-cols-5 gap-1.5 p-1 rounded-xl bg-slate-100"
        >
          {(
            [
              { id: 'todos', label: `Todos (${counts.todos})` },
              { id: 'con_saldo', label: `Con saldo (${counts.conSaldo})` },
              { id: 'por_vencer', label: `Por vencer (${counts.porVencer})` },
              { id: 'agotados', label: `Agotados (${counts.agotados})` },
              { id: 'vacios', label: `Vacíos (${counts.vacios})` },
            ] as const
          ).map((tab, tabIdx) => {
            const active = stockFilter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStockFilter(tab.id)}
                className={`relative min-h-[38px] px-2 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                  tabIdx === 4 ? 'col-span-2 sm:col-span-1' : ''
                } ${active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'}`}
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

        <div className="grid grid-cols-2 gap-2.5">
          <select
            aria-label="Filtrar por columna"
            value={selectedBay}
            onChange={(e) => setSelectedBay(Number(e.target.value))}
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value={0}>Todas las columnas</option>
            {occupiedBays.map((bay) => (
              <option key={bay} value={bay}>
                {selectedRack === 'TODOS'
                  ? `Columna ${String(bay).padStart(2, '0')}`
                  : `Columna ${selectedRack}-${String(bay).padStart(2, '0')}`}
              </option>
            ))}
          </select>

          <select
            id="rack-sort"
            aria-label="Ordenar"
            value={sortBy}
            onChange={(e) =>
              setSortBy(e.target.value as 'ubicacion' | 'caducidad' | 'menor_saldo')
            }
            className="min-h-[42px] px-3 rounded-xl border border-slate-200 bg-slate-50 text-xs font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="ubicacion">Orden: Rack y columna</option>
            <option value="caducidad">Orden: Caducidad</option>
            <option value="menor_saldo">Orden: Menor saldo</option>
          </select>
        </div>
      </div>

      {/* Lista de ubicaciones y SKUs */}
      {loading ? (
        <div className="space-y-3" aria-busy="true" aria-label="Cargando localizadores">
          {[1, 2, 3, 4].map((n) => (
            <div
              key={n}
              className="rounded-2xl bg-white border border-slate-200 p-4 sm:p-5 flex items-center justify-between gap-4"
            >
              <div className="space-y-2 flex-1">
                <div className="h-5 w-36 rounded-md skeleton-shimmer" />
                <div className="h-3.5 w-48 rounded-md skeleton-shimmer" />
              </div>
              <div className="h-9 w-16 rounded-lg skeleton-shimmer" />
            </div>
          ))}
        </div>
      ) : paginatedGroups.length === 0 ? (
        <EmptyState
          icon={<Boxes className="w-6 h-6" />}
          title={
            rackScopedLocators.length === 0
              ? `Sin localizadores en ${headingTitle}`
              : 'Sin coincidencias'
          }
          description={
            rackScopedLocators.length === 0
              ? permissions.canCreateLocators
                ? 'Crea uno con + o genera todo un rango vacío de columnas.'
                : 'Aún no hay ubicaciones registradas.'
              : 'Prueba cambiando el filtro o la búsqueda.'
          }
          actionLabel={
            rackScopedLocators.length === 0
              ? permissions.canCreateLocators && onOpenRangeCreate
                ? 'Crear por rango'
                : undefined
              : searchQuery || selectedBay > 0 || stockFilter !== 'todos'
                ? 'Ver todos'
                : undefined
          }
          onAction={
            rackScopedLocators.length === 0
              ? permissions.canCreateLocators && onOpenRangeCreate
                ? () => onOpenRangeCreate(selectedRack === 'TODOS' ? 'A' : selectedRack)
                : undefined
              : () => {
                  setSearchQuery('');
                  setSelectedBay(0);
                  setStockFilter('todos');
                }
          }
        />
      ) : (
        <>
          <div className="space-y-2.5">
            <AnimatePresence initial={false}>
              {paginatedGroups.map((group, idx) => (
                <LocatorCard
                  key={group.ubicacion}
                  ubicacion={group.ubicacion}
                  items={group.items}
                  onOpenMarbete={onOpenMarbete}
                  index={idx}
                />
              ))}
            </AnimatePresence>
          </div>

          <Pagination
            currentPage={safePage}
            totalItems={groupedLocations.length}
            pageSize={pageSize}
            onPageChange={setCurrentPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}
    </div>
  );
}
