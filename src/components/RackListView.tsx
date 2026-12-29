import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  ArrowUpRight,
  Boxes,
  BookText,
  Download,
  FileSpreadsheet,
  Layers,
  Loader2,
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
import { SPRING_TAB } from '../utils/motionTokens';
import {
  buildHighlightSegments,
  buildRackSearchSuggestions,
  getSearchFieldLabel,
  matchesLocatorSearch,
  type LocatorPredictionSuggestion,
  type RackSearchSuggestion,
  type SearchMatchField,
  type TermPredictionSuggestion,
} from '../utils/rackSearch';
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

function HighlightedText({
  text,
  query,
  className = '',
}: {
  text: string;
  query: string;
  className?: string;
}) {
  const segments = buildHighlightSegments(text, query);
  return (
    <span className={className}>
      {segments.map((seg, i) =>
        seg.match ? (
          <mark
            key={i}
            className="bg-blue-100 text-blue-900 rounded-sm px-0.5 font-semibold"
          >
            {seg.text}
          </mark>
        ) : (
          <span key={i}>{seg.text}</span>
        )
      )}
    </span>
  );
}

function getFieldBadgeClasses(field: SearchMatchField): string {
  switch (field) {
    case 'ubicacion':
      return 'bg-slate-900 text-white';
    case 'sku':
      return 'bg-blue-50 text-blue-800 border border-blue-200/80';
    case 'lote':
      return 'bg-amber-50 text-amber-800 border border-amber-200/80';
    case 'descripcion':
      return 'bg-emerald-50 text-emerald-800 border border-emerald-200/80';
    case 'responsable':
      return 'bg-slate-100 text-slate-700 border border-slate-200';
  }
}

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
  onRequestAllRacks?: () => Promise<void>;
  onRefresh: () => Promise<void>;
  onOpenRangeCreate?: (rack: RackLetter, mode?: RangeModalMode) => void;
  onOpenCsvImport?: () => void;
  onOpenSkuCatalog?: () => void;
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
  onRequestAllRacks,
  onRefresh,
  onOpenRangeCreate,
  onOpenCsvImport,
  onOpenSkuCatalog,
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
  const [activeSuggestionIndex, setActiveSuggestionIndex] = useState(-1);
  const [loadingAllRacks, setLoadingAllRacks] = useState(false);
  const [selectedBay, setSelectedBay] = useState<number>(0); // 0 = todas
  const [stockFilter, setStockFilter] = useState<RackStockFilterPreset>(presetStockFilter);
  const [sortBy, setSortBy] = useState<'ubicacion' | 'caducidad' | 'menor_saldo'>('ubicacion');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [refreshing, setRefreshing] = useState(false);

  const searchContainerRef = useRef<HTMLDivElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const requestedAllRacksRef = useRef(false);

  const triggerAllRacksLoad = () => {
    if (allRacksLoaded || !onRequestAllRacks || requestedAllRacksRef.current) return;
    requestedAllRacksRef.current = true;
    setLoadingAllRacks(true);
    void onRequestAllRacks()
      .catch(() => {
        requestedAllRacksRef.current = false;
      })
      .finally(() => {
        setLoadingAllRacks(false);
      });
  };

  useEffect(() => {
    if (!showSuggestions) return;
    const handleOutside = (event: PointerEvent) => {
      if (
        searchContainerRef.current &&
        !searchContainerRef.current.contains(event.target as Node)
      ) {
        setShowSuggestions(false);
        setActiveSuggestionIndex(-1);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  }, [showSuggestions]);

  useEffect(() => {
    setActiveSuggestionIndex(-1);
  }, [searchQuery, selectedRack]);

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

  const suggestionGroups = useMemo(
    () =>
      buildRackSearchSuggestions(locators, searchQuery, selectedRack, {
        maxTerms: 4,
        maxCurrentLocators: 5,
        maxOtherLocators: 4,
      }),
    [locators, searchQuery, selectedRack]
  );

  const flatSuggestions = useMemo<RackSearchSuggestion[]>(
    () => [
      ...suggestionGroups.terms,
      ...suggestionGroups.currentRackLocators,
      ...suggestionGroups.otherRackLocators,
    ],
    [suggestionGroups]
  );

  const handleSelectTerm = (term: TermPredictionSuggestion) => {
    if (selectedRack !== 'TODOS' && !term.racks.includes(selectedRack)) {
      if (term.racks.length === 1) {
        updateSelectedRack(term.racks[0]);
      } else {
        updateSelectedRack('TODOS');
      }
    } else if (selectedRack !== 'TODOS' && term.racks.length > 1) {
      updateSelectedRack('TODOS');
    }
    setSelectedBay(0);
    setStockFilter('todos');
    setSearchQuery(term.value);
    setShowSuggestions(false);
    setActiveSuggestionIndex(-1);
    searchInputRef.current?.blur();
  };

  const handleSelectLocator = (opt: LocatorPredictionSuggestion) => {
    if (selectedRack !== 'TODOS' && opt.rack !== selectedRack) {
      updateSelectedRack(opt.rack);
    }
    setSelectedBay(0);
    setStockFilter('todos');
    setSearchQuery(opt.locator.ubicacion);
    setShowSuggestions(false);
    setActiveSuggestionIndex(-1);
    searchInputRef.current?.blur();
  };

  const handleSelectSuggestion = (item: RackSearchSuggestion) => {
    if (item.kind === 'term') {
      handleSelectTerm(item);
    } else {
      handleSelectLocator(item);
    }
  };

  const handleSearchKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Escape') {
      setShowSuggestions(false);
      setActiveSuggestionIndex(-1);
      return;
    }
    if (e.key === 'ArrowDown') {
      if (!showSuggestions) {
        setShowSuggestions(true);
        triggerAllRacksLoad();
      }
      if (flatSuggestions.length > 0) {
        e.preventDefault();
        setActiveSuggestionIndex((prev) =>
          prev < flatSuggestions.length - 1 ? prev + 1 : 0
        );
      }
      return;
    }
    if (e.key === 'ArrowUp') {
      if (flatSuggestions.length > 0 && showSuggestions) {
        e.preventDefault();
        setActiveSuggestionIndex((prev) =>
          prev > 0 ? prev - 1 : flatSuggestions.length - 1
        );
      }
      return;
    }
    if (e.key === 'Enter') {
      if (showSuggestions && activeSuggestionIndex >= 0 && flatSuggestions[activeSuggestionIndex]) {
        e.preventDefault();
        handleSelectSuggestion(flatSuggestions[activeSuggestionIndex]);
      } else {
        setShowSuggestions(false);
        setActiveSuggestionIndex(-1);
      }
    }
  };

  const filteredLocators = useMemo(() => {
    const hasQuery = searchQuery.trim().length > 0;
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
      if (!hasQuery) return true;
      return matchesLocatorSearch(loc, searchQuery);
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
    (permissions.canCreateLocators && (onOpenRangeCreate || onOpenCsvImport || onOpenSkuCatalog)) ||
      (permissions.canEditLocators && onOpenSkuCatalog) ||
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

                  {(permissions.canCreateLocators || permissions.canEditLocators) && onOpenSkuCatalog && (
                    <button
                      type="button"
                      onClick={() => {
                        close();
                        onOpenSkuCatalog();
                      }}
                      className="w-full min-h-[42px] px-3 rounded-xl text-left text-xs font-semibold text-slate-800 hover:bg-slate-100 flex items-center gap-2.5 whitespace-nowrap cursor-pointer"
                    >
                      <BookText className="w-4 h-4 text-blue-700 shrink-0" />
                      <span>Plantilla descripciones SKU</span>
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
      <div className="glass-panel rounded-2xl p-4 space-y-4">
        <div ref={searchContainerRef} className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            inputMode="search"
            enterKeyHint="search"
            role="combobox"
            aria-label="Buscar localizador, SKU, descripción, lote o responsable"
            aria-autocomplete="list"
            aria-expanded={showSuggestions}
            aria-controls={showSuggestions ? 'rack-search-listbox' : undefined}
            aria-activedescendant={
              showSuggestions && activeSuggestionIndex >= 0
                ? `rack-search-option-${activeSuggestionIndex}`
                : undefined
            }
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            value={searchQuery}
            onFocus={() => {
              setShowSuggestions(true);
              triggerAllRacksLoad();
            }}
            onKeyDown={handleSearchKeyDown}
            onChange={(e) => {
              setSearchQuery(e.target.value);
              setShowSuggestions(true);
              triggerAllRacksLoad();
            }}
            placeholder="Buscar ubicación, SKU, descripción, lote o responsable..."
            className="w-full min-h-[48px] pl-11 pr-10 rounded-xl command-input text-sm text-slate-900"
          />
          {searchQuery && (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('');
                setActiveSuggestionIndex(-1);
                searchInputRef.current?.focus();
              }}
              aria-label="Limpiar búsqueda"
              className="w-9 h-9 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 hover:bg-slate-100 absolute right-1.5 top-1/2 -translate-y-1/2 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          )}

          {showSuggestions && (() => {
            const trimmed = searchQuery.trim();
            const termOffset = 0;
            const currentOffset = suggestionGroups.terms.length;
            const otherOffset = currentOffset + suggestionGroups.currentRackLocators.length;

            const renderLocatorOption = (
              opt: LocatorPredictionSuggestion,
              flatIndex: number,
              showRackBadge: boolean
            ) => {
              const isActive = activeSuggestionIndex === flatIndex;
              const loc = opt.locator;
              const empty = opt.empty;
              const secondaryParts: Array<{ key: string; label: string; text: string }> = [];
              if (loc.lote && (opt.matchedField === 'lote' || !empty)) {
                secondaryParts.push({ key: 'lote', label: 'Lote', text: loc.lote });
              }
              if (opt.matchedField === 'responsable' && loc.responsableFijo) {
                secondaryParts.push({
                  key: 'resp',
                  label: 'Resp.',
                  text: loc.responsableFijo,
                });
              }

              return (
                <div
                  key={opt.key}
                  id={`rack-search-option-${flatIndex}`}
                  role="option"
                  aria-selected={isActive}
                  onMouseEnter={() => setActiveSuggestionIndex(flatIndex)}
                  className={`w-full rounded-xl flex items-stretch gap-1 transition-colors ${
                    isActive ? 'bg-blue-50' : 'hover:bg-slate-50'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => handleSelectLocator(opt)}
                    className="flex-1 min-w-0 min-h-[48px] px-3 py-2 text-left flex items-center justify-between gap-2.5 cursor-pointer"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <HighlightedText
                          text={loc.ubicacion}
                          query={searchQuery}
                          className="font-mono text-sm font-bold text-slate-900"
                        />
                        {showRackBadge && (
                          <span className="font-mono text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-900 text-white">
                            Rack {opt.rack}
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-semibold px-1.5 py-0.5 rounded ${getFieldBadgeClasses(opt.matchedField)}`}
                        >
                          {getSearchFieldLabel(opt.matchedField)}
                        </span>
                      </div>

                      <div className="text-xs text-slate-700 break-words leading-snug">
                        {empty ? (
                          <span className="italic text-slate-400">Localizador vacío</span>
                        ) : (
                          <>
                            <HighlightedText
                              text={loc.sku}
                              query={searchQuery}
                              className="font-mono font-semibold text-blue-700 break-all"
                            />
                            {loc.descripcion.trim() && (
                              <>
                                <span className="text-slate-300 mx-1.5">·</span>
                                <HighlightedText
                                  text={loc.descripcion.trim()}
                                  query={searchQuery}
                                  className="text-slate-600"
                                />
                              </>
                            )}
                          </>
                        )}
                      </div>

                      {secondaryParts.length > 0 && (
                        <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-slate-500">
                          {secondaryParts.map((part) => (
                            <span key={part.key} className="break-words">
                              <span className="text-slate-400">{part.label}: </span>
                              <HighlightedText
                                text={part.text}
                                query={searchQuery}
                                className="font-mono font-medium text-slate-700"
                              />
                            </span>
                          ))}
                        </div>
                      )}
                    </div>

                    <div className="text-right shrink-0">
                      <span
                        className={`font-mono text-xs font-bold tabular-nums ${
                          empty
                            ? 'text-slate-400'
                            : loc.saldoActual <= 0
                              ? 'text-rose-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {empty ? 'Vacío' : `${loc.saldoActual} pzs`}
                      </span>
                    </div>
                  </button>

                  <button
                    type="button"
                    aria-label={`Abrir marbete ${loc.ubicacion}${empty ? '' : ` ${loc.sku}`}`}
                    onClick={() => {
                      setShowSuggestions(false);
                      setActiveSuggestionIndex(-1);
                      onOpenMarbete(loc);
                    }}
                    className="px-2.5 mr-1 my-1.5 rounded-lg text-[11px] font-semibold text-blue-700 hover:bg-blue-100/80 border border-transparent hover:border-blue-200 flex items-center gap-1 shrink-0 cursor-pointer"
                  >
                    <span className="hidden sm:inline">Abrir</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            };

            return (
              <div
                id="rack-search-listbox"
                role="listbox"
                aria-label="Sugerencias de búsqueda"
                className="absolute left-0 right-0 top-[54px] z-30 glass-panel-elevated rounded-2xl p-1.5 max-h-[60vh] sm:max-h-[420px] overflow-y-auto overscroll-contain"
              >
                {!trimmed ? (
                  <div className="px-3 py-2.5 text-xs text-slate-500 flex items-center gap-2">
                    <Search className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                    <span>
                      Escribe un localizador (ej. <strong className="font-mono text-slate-700">B-08-1</strong>), SKU, descripción, lote o responsable.
                    </span>
                  </div>
                ) : flatSuggestions.length === 0 ? (
                  <div className="px-3 py-4 text-center space-y-1">
                    {loadingAllRacks && !allRacksLoaded ? (
                      <div className="flex items-center justify-center gap-2 text-xs text-slate-600">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                        <span>Buscando en todos los racks (A–L)...</span>
                      </div>
                    ) : (
                      <>
                        <p className="text-xs font-semibold text-slate-800">
                          Sin sugerencias para &ldquo;{trimmed}&rdquo;
                        </p>
                        <p className="text-[11px] text-slate-500">
                          Prueba con otra parte del SKU, localizador, lote o descripción.
                        </p>
                      </>
                    )}
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {suggestionGroups.terms.length > 0 && (
                      <div className="space-y-0.5">
                        <p className="px-3 pt-1.5 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          Sugerencias
                        </p>
                        {suggestionGroups.terms.map((term, idx) => {
                          const flatIndex = termOffset + idx;
                          const isActive = activeSuggestionIndex === flatIndex;
                          const rackInfo =
                            term.racks.length > 1
                              ? `Racks ${term.racks.join(', ')}`
                              : `Rack ${term.racks[0]}`;
                          return (
                            <button
                              key={term.key}
                              id={`rack-search-option-${flatIndex}`}
                              type="button"
                              role="option"
                              aria-selected={isActive}
                              onMouseEnter={() => setActiveSuggestionIndex(flatIndex)}
                              onClick={() => handleSelectTerm(term)}
                              className={`w-full min-h-[44px] px-3 py-2 rounded-xl text-left flex items-center justify-between gap-2.5 transition-colors cursor-pointer ${
                                isActive ? 'bg-blue-50' : 'hover:bg-slate-50'
                              }`}
                            >
                              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`text-[10px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${getFieldBadgeClasses(term.field)}`}
                                >
                                  {getSearchFieldLabel(term.field)}
                                </span>
                                <HighlightedText
                                  text={term.label}
                                  query={searchQuery}
                                  className={`text-xs sm:text-sm font-semibold text-slate-900 break-words ${
                                    term.field === 'sku' || term.field === 'lote'
                                      ? 'font-mono break-all'
                                      : ''
                                  }`}
                                />
                              </div>
                              <div className="text-right shrink-0">
                                <span className="block text-[11px] font-semibold text-slate-700">
                                  {term.locationCount}{' '}
                                  {term.locationCount === 1 ? 'ubicación' : 'ubicaciones'}
                                </span>
                                <span className="block font-mono text-[10px] text-slate-400">
                                  {rackInfo} · {term.totalSaldo} pzs
                                </span>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {suggestionGroups.currentRackLocators.length > 0 && (
                      <div
                        className={`space-y-0.5 ${
                          suggestionGroups.terms.length > 0
                            ? 'pt-1.5 border-t border-slate-100'
                            : ''
                        }`}
                      >
                        <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {selectedRack === 'TODOS'
                            ? 'Localizadores coincidentes'
                            : `En Rack ${selectedRack}`}
                        </p>
                        {suggestionGroups.currentRackLocators.map((opt, idx) =>
                          renderLocatorOption(opt, currentOffset + idx, selectedRack === 'TODOS')
                        )}
                      </div>
                    )}

                    {suggestionGroups.otherRackLocators.length > 0 && (
                      <div
                        className={`space-y-0.5 ${
                          suggestionGroups.terms.length > 0 ||
                          suggestionGroups.currentRackLocators.length > 0
                            ? 'pt-1.5 border-t border-slate-100'
                            : ''
                        }`}
                      >
                        <p className="px-3 pt-1 pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          En otros racks
                        </p>
                        {suggestionGroups.otherRackLocators.map((opt, idx) =>
                          renderLocatorOption(opt, otherOffset + idx, true)
                        )}
                      </div>
                    )}

                    {loadingAllRacks && !allRacksLoaded && (
                      <div className="px-3 py-2 border-t border-slate-100 flex items-center gap-2 text-[11px] text-slate-500">
                        <Loader2 className="w-3 h-3 animate-spin text-blue-700 shrink-0" />
                        <span>Cargando los demás racks (A–L) para completar sugerencias...</span>
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })()}
        </div>

        {selectedRack !== 'TODOS' &&
          searchQuery.trim().length > 0 &&
          filteredLocators.length === 0 &&
          suggestionGroups.totalMatchingOtherRacks > 0 && (
            <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 rounded-xl bg-blue-50 border border-blue-200/80 text-xs text-blue-900">
              <span>
                No hay coincidencias en <strong>Rack {selectedRack}</strong>, pero hay{' '}
                <strong>{suggestionGroups.totalMatchingOtherRacks}</strong>{' '}
                {suggestionGroups.totalMatchingOtherRacks === 1
                  ? 'coincidencia en otro rack.'
                  : 'coincidencias en otros racks.'}
              </span>
              <button
                type="button"
                onClick={() => updateSelectedRack('TODOS')}
                className="min-h-[34px] px-3 rounded-lg bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold shrink-0 cursor-pointer"
              >
                Ver en Todos
              </button>
            </div>
          )}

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
                    transition={SPRING_TAB}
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
