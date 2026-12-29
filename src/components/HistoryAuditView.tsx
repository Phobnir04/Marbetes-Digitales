import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeftRight,
  ArrowRight,
  Download,
  ExternalLink,
  History,
  RefreshCw,
  Repeat,
  Search,
  X,
} from 'lucide-react';
import {
  RELOCATE_HISTORY_SQL_MISSING_ERROR,
  warehouseRepository,
} from '../repositories/supabaseWarehouseAdapter';
import {
  RACK_LETTERS,
  type AuditMovementEntry,
  type Locator,
  type RackLetter,
  type SkuChangeHistoryEntry,
  type WarehouseActivityEvent,
  type ZeroStockActionType,
} from '../types/warehouse';
import {
  exportAuditMovementsCsv,
  exportRelocateHistoryCsv,
  exportSkuChangeHistoryCsv,
} from '../utils/csvExport';
import { normalizeSearchText } from '../utils/rackSearch';
import { ROLE_LABELS } from '../utils/roles';
import { extractRackLetter } from '../utils/validation';
import { SPRING_TAB } from '../utils/motionTokens';
import { HistoryKpiPanel } from './HistoryKpiPanel';
import { Badge, EmptyState, Pagination } from './ui/Primitives';

const GLOBAL_MOVEMENTS_LIMIT = 500;

function formatRoleLabel(role: string): string {
  const clean = role.trim();
  if (!clean) return '';
  return ROLE_LABELS[clean as keyof typeof ROLE_LABELS] ?? clean;
}

interface HistoryAuditViewProps {
  locators: Locator[];
  allRacksLoaded?: boolean;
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
  allRacksLoaded = false,
  onOpenMarbeteById,
  onNotify,
}: HistoryAuditViewProps) {
  const [historyMode, setHistoryMode] = useState<'movimientos' | 'cambios_clave' | 'reubicaciones'>(
    'movimientos'
  );
  const [entries, setEntries] = useState<AuditMovementEntry[]>([]);
  const [skuChanges, setSkuChanges] = useState<SkuChangeHistoryEntry[]>([]);
  const [relocateEvents, setRelocateEvents] = useState<WarehouseActivityEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [skuChangesLoading, setSkuChangesLoading] = useState(false);
  const [relocateLoading, setRelocateLoading] = useState(false);
  const [relocateError, setRelocateError] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [typeFilter, setTypeFilter] = useState<'todos' | 'descuento' | 'ajuste'>('todos');
  const [skuActionFilter, setSkuActionFilter] = useState<'todos' | ZeroStockActionType>('todos');
  const [relocateFilter, setRelocateFilter] = useState<'todos' | 'relocate' | 'relocate_alert'>(
    'todos'
  );
  const [rackFilter, setRackFilter] = useState<RackLetter | 'TODOS'>('TODOS');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(12);

  const locatorsRef = useRef(locators);
  locatorsRef.current = locators;

  const loadHistory = useCallback(async () => {
    setLoading(true);
    try {
      const rows = await warehouseRepository.fetchGlobalMovements(locatorsRef.current);
      setEntries(rows);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error ? err.message : 'No se pudo cargar el historial.'
      );
    } finally {
      setLoading(false);
    }
  }, [onNotify]);

  const loadSkuChanges = useCallback(async () => {
    setSkuChangesLoading(true);
    try {
      const rows = await warehouseRepository.fetchSkuChangeHistory();
      setSkuChanges(rows);
    } catch (err) {
      onNotify(
        'error',
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el historial de cambios de clave.'
      );
    } finally {
      setSkuChangesLoading(false);
    }
  }, [onNotify]);

  const loadRelocateEvents = useCallback(async () => {
    setRelocateLoading(true);
    setRelocateError(null);
    try {
      const rows = await warehouseRepository.fetchRelocateHistory(200);
      setRelocateEvents(rows);
    } catch (err) {
      const message =
        err instanceof Error
          ? err.message
          : 'No se pudo cargar el historial de reubicaciones.';
      setRelocateError(message);
      if (message !== RELOCATE_HISTORY_SQL_MISSING_ERROR) {
        onNotify('error', message);
      }
    } finally {
      setRelocateLoading(false);
    }
  }, [onNotify]);

  useEffect(() => {
    if (historyMode === 'movimientos') {
      void loadHistory();
    } else if (historyMode === 'cambios_clave') {
      void loadSkuChanges();
    } else {
      void loadRelocateEvents();
    }
  }, [historyMode, loadHistory, loadSkuChanges, loadRelocateEvents]);

  const activeLocatorIds = useMemo(
    () => new Set(locators.map((loc) => loc.id)),
    [locators]
  );

  const filteredEntries = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    return entries.filter((item) => {
      if (typeFilter !== 'todos' && item.tipo !== typeFilter) return false;
      if (rackFilter !== 'TODOS' && extractRackLetter(item.ubicacion) !== rackFilter) {
        return false;
      }
      if (!q) return true;
      return (
        normalizeSearchText(item.ubicacion).includes(q) ||
        normalizeSearchText(item.sku).includes(q) ||
        normalizeSearchText(item.lote).includes(q) ||
        normalizeSearchText(item.talla).includes(q) ||
        normalizeSearchText(item.pedido).includes(q) ||
        normalizeSearchText(item.usuarioNombre).includes(q) ||
        normalizeSearchText(item.responsableFijoSnapshot).includes(q) ||
        normalizeSearchText(item.observaciones).includes(q)
      );
    });
  }, [entries, searchQuery, typeFilter, rackFilter]);

  const filteredSkuChanges = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    return skuChanges.filter((item) => {
      if (skuActionFilter !== 'todos' && item.action !== skuActionFilter) return false;
      if (rackFilter !== 'TODOS' && item.rack !== rackFilter) return false;
      if (!q) return true;
      return (
        normalizeSearchText(item.ubicacion).includes(q) ||
        normalizeSearchText(item.previousSku).includes(q) ||
        normalizeSearchText(item.newSku).includes(q) ||
        normalizeSearchText(item.previousDescripcion).includes(q) ||
        normalizeSearchText(item.newDescripcion).includes(q) ||
        normalizeSearchText(item.previousLote).includes(q) ||
        normalizeSearchText(item.newLote).includes(q) ||
        normalizeSearchText(item.previousTalla).includes(q) ||
        normalizeSearchText(item.newTalla).includes(q) ||
        normalizeSearchText(item.actorName).includes(q) ||
        normalizeSearchText(formatRoleLabel(item.actorRole)).includes(q) ||
        normalizeSearchText(item.motivo).includes(q)
      );
    });
  }, [skuChanges, searchQuery, skuActionFilter, rackFilter]);

  const skuChangeStats = useMemo(() => {
    let restocks = 0;
    let replacements = 0;
    let cleared = 0;
    for (const item of filteredSkuChanges) {
      if (item.action === 'restock_same_sku') restocks += 1;
      else if (item.action === 'clear_empty') cleared += 1;
      else replacements += 1;
    }
    return { total: filteredSkuChanges.length, restocks, replacements, cleared };
  }, [filteredSkuChanges]);

  const filteredRelocateEvents = useMemo(() => {
    const q = normalizeSearchText(searchQuery);
    return relocateEvents.filter((item) => {
      if (relocateFilter !== 'todos' && item.eventType !== relocateFilter) return false;
      const itemRack = item.rack || (item.ubicacion ? extractRackLetter(item.ubicacion) : '');
      if (rackFilter !== 'TODOS' && itemRack !== rackFilter) return false;
      if (!q) return true;
      return (
        normalizeSearchText(item.ubicacion).includes(q) ||
        normalizeSearchText(item.sku).includes(q) ||
        normalizeSearchText(item.summary).includes(q) ||
        normalizeSearchText(item.actorName).includes(q) ||
        normalizeSearchText(item.responsableFijo).includes(q)
      );
    });
  }, [relocateEvents, searchQuery, relocateFilter, rackFilter]);

  const relocateStats = useMemo(() => {
    let authorized = 0;
    let alerts = 0;
    const racks = new Set<string>();
    for (const item of filteredRelocateEvents) {
      if (item.eventType === 'relocate_alert') alerts += 1;
      else authorized += 1;
      const r = item.rack || (item.ubicacion ? extractRackLetter(item.ubicacion) : '');
      if (r) racks.add(r);
    }
    return {
      total: filteredRelocateEvents.length,
      authorized,
      alerts,
      racksCount: racks.size,
    };
  }, [filteredRelocateEvents]);

  useEffect(() => {
    setCurrentPage(1);
  }, [historyMode, searchQuery, typeFilter, skuActionFilter, relocateFilter, rackFilter, pageSize]);

  const activeListCount =
    historyMode === 'movimientos'
      ? filteredEntries.length
      : historyMode === 'cambios_clave'
        ? filteredSkuChanges.length
        : filteredRelocateEvents.length;
  const totalPages = Math.max(1, Math.ceil(activeListCount / pageSize));
  const safePage = Math.min(currentPage, totalPages);
  const paginatedEntries = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredEntries.slice(start, start + pageSize);
  }, [filteredEntries, safePage, pageSize]);

  const paginatedSkuChanges = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredSkuChanges.slice(start, start + pageSize);
  }, [filteredSkuChanges, safePage, pageSize]);

  const paginatedRelocateEvents = useMemo(() => {
    const start = (safePage - 1) * pageSize;
    return filteredRelocateEvents.slice(start, start + pageSize);
  }, [filteredRelocateEvents, safePage, pageSize]);

  const handleExportCsv = () => {
    if (historyMode === 'cambios_clave') {
      if (filteredSkuChanges.length === 0) {
        onNotify('info', 'No hay cambios de clave para exportar.');
        return;
      }
      exportSkuChangeHistoryCsv(filteredSkuChanges);
      onNotify(
        'success',
        `Cambios de clave exportados (${filteredSkuChanges.length} registros).`
      );
      return;
    }
    if (historyMode === 'reubicaciones') {
      if (filteredRelocateEvents.length === 0) {
        onNotify('info', 'No hay reubicaciones para exportar.');
        return;
      }
      exportRelocateHistoryCsv(filteredRelocateEvents);
      onNotify(
        'success',
        `Reubicaciones exportadas (${filteredRelocateEvents.length} registros).`
      );
      return;
    }
    if (filteredEntries.length === 0) {
      onNotify('info', 'No hay movimientos para exportar.');
      return;
    }
    exportAuditMovementsCsv(filteredEntries);
    onNotify('success', `Historial exportado (${filteredEntries.length} registros).`);
  };

  const isActiveLoading =
    historyMode === 'movimientos'
      ? loading
      : historyMode === 'cambios_clave'
        ? skuChangesLoading
        : relocateLoading;

  return (
    <div className="space-y-5 pb-10">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
          Historial · Racks A–L
        </h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              void (historyMode === 'movimientos'
                ? loadHistory()
                : historyMode === 'cambios_clave'
                  ? loadSkuChanges()
                  : loadRelocateEvents())
            }
            disabled={isActiveLoading}
            className="min-h-[44px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${isActiveLoading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          <button
            type="button"
            onClick={handleExportCsv}
            disabled={isActiveLoading || activeListCount === 0}
            className="min-h-[44px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold flex items-center gap-2 cursor-pointer"
          >
            <Download className="w-4 h-4" />
            <span>Descargar CSV</span>
          </button>
        </div>
      </div>

      {/* Selector de vista (solo usuarios especiales) */}
      <div
        role="tablist"
        aria-label="Sección de historial"
        className="grid sm:inline-grid grid-cols-1 sm:grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-200/75 w-full sm:w-auto"
      >
        {(
          [
            { id: 'movimientos', label: 'Movimientos y KPIs', icon: History },
            { id: 'cambios_clave', label: 'Cambios de clave', icon: Repeat },
            { id: 'reubicaciones', label: 'Reubicaciones', icon: ArrowLeftRight },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon;
          const active = historyMode === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setHistoryMode(tab.id)}
              className={`min-h-[42px] px-4 rounded-xl text-xs sm:text-sm font-semibold inline-flex items-center justify-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
                active
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {historyMode === 'movimientos' ? (
        <>
          {!loading && entries.length >= GLOBAL_MOVEMENTS_LIMIT && (
            <div
              role="status"
              className="p-3.5 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs font-medium"
            >
              Mostrando los {GLOBAL_MOVEMENTS_LIMIT} movimientos más recientes. Los indicadores,
              filtros y la descarga CSV se calculan sobre ese límite.
            </div>
          )}
          <HistoryKpiPanel
            entries={filteredEntries}
            loading={loading}
            selectedRack={rackFilter}
            searchQuery={searchQuery}
            onSelectRack={setRackFilter}
            onSelectSearch={setSearchQuery}
          />
        </>
      ) : historyMode === 'cambios_clave' ? (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <div className="glass-panel rounded-2xl p-4">
            <p className="type-meta font-medium text-slate-500">Registros</p>
            <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
              {skuChangesLoading ? '—' : skuChangeStats.total}
            </p>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <p className="type-meta font-medium text-slate-500">Resurtidos</p>
            <p className="font-mono text-2xl font-bold text-blue-700 tabular-nums mt-1">
              {skuChangesLoading ? '—' : skuChangeStats.restocks}
            </p>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <p className="type-meta font-medium text-slate-500">Cambios de SKU</p>
            <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
              {skuChangesLoading ? '—' : skuChangeStats.replacements}
            </p>
          </div>
          <div className="glass-panel rounded-2xl p-4">
            <p className="type-meta font-medium text-slate-500">Vaciados</p>
            <p className="font-mono text-2xl font-bold text-slate-700 tabular-nums mt-1">
              {skuChangesLoading ? '—' : skuChangeStats.cleared}
            </p>
          </div>
        </div>
      ) : (
        <div className="space-y-3">
          {relocateError === RELOCATE_HISTORY_SQL_MISSING_ERROR && (
            <div
              role="alert"
              className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs sm:text-sm font-medium flex items-start gap-2.5"
            >
              <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
              <div>
                <p className="font-semibold">Falta activar la consulta en Supabase</p>
                <p className="mt-0.5 text-amber-900">
                  Ejecuta el archivo <span className="font-mono font-semibold">sql/relocate_history.sql</span>{' '}
                  en el SQL Editor de Supabase para mostrar aquí todos los cambios e intercambios entre localizadores.
                </p>
              </div>
            </div>
          )}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="glass-panel rounded-2xl p-4">
              <p className="type-meta font-medium text-slate-500">Reubicaciones</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {relocateLoading ? '—' : relocateStats.total}
              </p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <p className="type-meta font-medium text-slate-500">Autorizadas / Intercambios</p>
              <p className="font-mono text-2xl font-bold text-blue-700 tabular-nums mt-1">
                {relocateLoading ? '—' : relocateStats.authorized}
              </p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <p className="type-meta font-medium text-slate-500">Sin autorización</p>
              <p className="font-mono text-2xl font-bold text-amber-700 tabular-nums mt-1">
                {relocateLoading ? '—' : relocateStats.alerts}
              </p>
            </div>
            <div className="glass-panel rounded-2xl p-4">
              <p className="type-meta font-medium text-slate-500">Racks con cambios</p>
              <p className="font-mono text-2xl font-bold text-slate-700 tabular-nums mt-1">
                {relocateLoading ? '—' : relocateStats.racksCount}
              </p>
            </div>
          </div>
        </div>
      )}

      <div className="glass-panel rounded-2xl p-4 space-y-4">
        <div className="relative">
          <Search className="w-5 h-5 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder={
              historyMode === 'movimientos'
                ? 'Buscar pedido, ubicación, SKU o persona...'
                : historyMode === 'cambios_clave'
                  ? 'Buscar ubicación, SKU anterior/nuevo, descripción o persona...'
                  : 'Buscar ubicación origen/destino, SKU, responsable o persona...'
            }
            className="w-full min-h-[48px] pl-11 pr-10 rounded-xl command-input text-sm text-slate-900"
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
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          {historyMode === 'movimientos' ? (
            <div
              role="tablist"
              aria-label="Filtrar movimientos"
              className="sm:col-span-8 grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100"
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
                        transition={SPRING_TAB}
                        className="absolute inset-0 bg-white rounded-lg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ) : historyMode === 'cambios_clave' ? (
            <div
              role="tablist"
              aria-label="Filtrar cambios de clave"
              className="sm:col-span-8 grid grid-cols-2 sm:grid-cols-4 gap-1.5 p-1 rounded-xl bg-slate-100"
            >
              {(
                [
                  { id: 'todos', label: 'Todos' },
                  { id: 'restock_same_sku', label: 'Resurtido' },
                  { id: 'replace_sku', label: 'Cambio SKU' },
                  { id: 'clear_empty', label: 'Vaciado' },
                ] as const
              ).map((tab) => {
                const active = skuActionFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setSkuActionFilter(tab.id)}
                    className={`relative min-h-[40px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="skuChangeFilterTab"
                        transition={SPRING_TAB}
                        className="absolute inset-0 bg-white rounded-lg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          ) : (
            <div
              role="tablist"
              aria-label="Filtrar reubicaciones"
              className="sm:col-span-8 grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100"
            >
              {(
                [
                  { id: 'todos', label: 'Todas' },
                  { id: 'relocate', label: 'Autorizadas' },
                  { id: 'relocate_alert', label: 'Sin autorización' },
                ] as const
              ).map((tab) => {
                const active = relocateFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setRelocateFilter(tab.id)}
                    className={`relative min-h-[40px] px-2.5 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                      active ? 'text-slate-900' : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {active && (
                      <motion.span
                        layoutId="relocateFilterTab"
                        transition={SPRING_TAB}
                        className="absolute inset-0 bg-white rounded-lg shadow-sm"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </div>
          )}

          <select
            aria-label="Filtrar por rack"
            value={rackFilter}
            onChange={(e) => setRackFilter(e.target.value as RackLetter | 'TODOS')}
            className="sm:col-span-4 min-h-[48px] px-3.5 rounded-xl border border-slate-200 bg-slate-50 text-xs sm:text-sm font-semibold text-slate-800 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/20"
          >
            <option value="TODOS">Todos los racks</option>
            {RACK_LETTERS.map((letter) => (
              <option key={letter} value={letter}>
                Rack {letter}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="glass-panel rounded-3xl overflow-hidden">
        {historyMode === 'movimientos' ? (
          loading ? (
            <div className="p-5 space-y-3" aria-busy="true" aria-label="Cargando historial">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-20 rounded-2xl skeleton-shimmer" />
              ))}
            </div>
          ) : filteredEntries.length === 0 ? (
            <EmptyState
              icon={<History className="w-6 h-6" />}
              title={
                entries.length === 0
                  ? 'Sin movimientos registrados'
                  : 'Sin coincidencias'
              }
              description={
                entries.length === 0
                  ? 'Los descuentos y ajustes aparecerán aquí automáticamente.'
                  : 'Prueba otro texto o quita el filtro.'
              }
              actionLabel={
                entries.length > 0 && (searchQuery || typeFilter !== 'todos' || rackFilter !== 'TODOS')
                  ? 'Ver todos'
                  : undefined
              }
              onAction={() => {
                setSearchQuery('');
                setTypeFilter('todos');
                setRackFilter('TODOS');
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
                    <div className="min-w-0 space-y-1">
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
                        <span className="font-mono text-xs font-semibold text-slate-800">
                          {entry.pedido}
                        </span>
                      </div>

                      <p className="text-xs text-slate-500">
                        Por <strong className="text-slate-800">{entry.usuarioNombre}</strong>
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className="font-mono tabular-nums">{formatAuditDate(entry.createdAt)}</span>
                      </p>

                      {entry.observaciones && (
                        <p className="text-xs text-slate-600">{entry.observaciones}</p>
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

                      {allRacksLoaded && !activeLocatorIds.has(entry.locatorId) ? (
                        <span className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-500 text-xs font-medium inline-flex items-center whitespace-nowrap">
                          Eliminado
                        </span>
                      ) : (
                        <button
                          type="button"
                          onClick={() => onOpenMarbeteById(entry.locatorId)}
                          className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                        >
                          <span>Abrir</span>
                          <ExternalLink className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )
        ) : historyMode === 'cambios_clave' ? (
          skuChangesLoading ? (
            <div className="p-5 space-y-3" aria-busy="true" aria-label="Cargando cambios de clave">
              {[1, 2, 3, 4].map((n) => (
                <div key={n} className="h-24 rounded-2xl skeleton-shimmer" />
              ))}
            </div>
          ) : filteredSkuChanges.length === 0 ? (
            <EmptyState
              icon={<Repeat className="w-6 h-6" />}
              title={
                skuChanges.length === 0
                  ? 'Sin cambios de clave registrados'
                  : 'Sin coincidencias'
              }
              description={
                skuChanges.length === 0
                  ? 'Cuando un localizador se resurta, vacíe o cambie de SKU aparecerá aquí.'
                  : 'Prueba otro texto o quita el filtro.'
              }
              actionLabel={
                skuChanges.length > 0 &&
                (searchQuery || skuActionFilter !== 'todos' || rackFilter !== 'TODOS')
                  ? 'Ver todos'
                  : undefined
              }
              onAction={() => {
                setSearchQuery('');
                setSkuActionFilter('todos');
                setRackFilter('TODOS');
              }}
            />
          ) : (
            <div className="divide-y divide-slate-100">
              {paginatedSkuChanges.map((item, idx) => {
                const badgeTone =
                  item.action === 'clear_empty'
                    ? 'neutral'
                    : item.action === 'replace_sku'
                      ? 'info'
                      : 'success';
                const actionLabel =
                  item.action === 'clear_empty'
                    ? 'Vaciado'
                    : item.action === 'replace_sku'
                      ? 'Cambio de SKU'
                      : 'Resurtido mismo SKU';

                return (
                  <motion.div
                    key={item.id}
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
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {item.ubicacion}
                        </span>
                        <Badge tone={badgeTone}>{actionLabel}</Badge>
                        <span className="text-[11px] font-medium text-slate-500">
                          Origen: {item.source === 'edicion' ? 'Edición' : 'Agotado (0 pzs)'}
                        </span>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-xs sm:text-sm font-mono font-bold">
                        <span className="text-slate-700 break-all">
                          {item.previousSku || 'Vacío'}
                        </span>
                        <ArrowRight className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                        <span
                          className={
                            item.newSku ? 'text-blue-700 break-all' : 'text-slate-500'
                          }
                        >
                          {item.newSku || 'Vacío'}
                        </span>
                      </div>

                      {(item.previousDescripcion || item.newDescripcion) && (
                        <p className="text-xs text-slate-600 break-words">
                          {item.action === 'replace_sku' &&
                          item.previousDescripcion !== item.newDescripcion
                            ? `${item.previousDescripcion || 'Sin descripción'} → ${item.newDescripcion || 'Sin descripción'}`
                            : item.newDescripcion || item.previousDescripcion}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono text-slate-500 tabular-nums">
                        {(item.previousLote || item.newLote) && (
                          <span>
                            Lote: {item.previousLote || '—'} → {item.newLote || '—'}
                          </span>
                        )}
                        {(item.previousCaducidad || item.newCaducidad) && (
                          <span>
                            Cad: {item.previousCaducidad || '—'} → {item.newCaducidad || '—'}
                          </span>
                        )}
                        {(item.previousTalla || item.newTalla) && (
                          <span>
                            Talla: {item.previousTalla || '—'} → {item.newTalla || '—'}
                          </span>
                        )}
                      </div>

                      <p className="text-xs text-slate-500">
                        Por <strong className="text-slate-800">{item.actorName}</strong>
                        {item.actorRole ? ` (${formatRoleLabel(item.actorRole)})` : ''}
                        <span aria-hidden="true" className="mx-1.5">·</span>
                        <span className="font-mono tabular-nums">
                          {formatAuditDate(item.createdAt)}
                        </span>
                      </p>

                      {item.motivo && (
                        <p className="text-xs text-slate-600 break-words">{item.motivo}</p>
                      )}
                    </div>

                    <div className="flex items-center justify-between lg:justify-end gap-4 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100 shrink-0">
                      <div className="text-left lg:text-right font-mono tabular-nums">
                        <p className="text-sm font-bold text-slate-900">
                          {item.previousCantidad} → {item.newCantidad} pzs
                        </p>
                      </div>

                      {item.locatorId &&
                        (allRacksLoaded && !activeLocatorIds.has(item.locatorId) ? (
                          <span className="min-h-[36px] px-3 rounded-xl bg-slate-100 text-slate-500 text-xs font-medium inline-flex items-center whitespace-nowrap">
                            Eliminado
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onOpenMarbeteById(item.locatorId)}
                            className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                          >
                            <span>Abrir</span>
                            <ExternalLink className="w-3.5 h-3.5" />
                          </button>
                        ))}
                    </div>
                  </motion.div>
                );
              })}
            </div>
          )
        ) : relocateLoading ? (
          <div className="p-5 space-y-3" aria-busy="true" aria-label="Cargando reubicaciones">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="h-20 rounded-2xl skeleton-shimmer" />
            ))}
          </div>
        ) : filteredRelocateEvents.length === 0 ? (
          <EmptyState
            icon={<ArrowLeftRight className="w-6 h-6" />}
            title={
              relocateError === RELOCATE_HISTORY_SQL_MISSING_ERROR
                ? 'Consulta pendiente en Supabase'
                : relocateEvents.length === 0
                  ? 'Sin reubicaciones registradas'
                  : 'Sin coincidencias'
            }
            description={
              relocateError === RELOCATE_HISTORY_SQL_MISSING_ERROR
                ? 'Ejecuta sql/relocate_history.sql en Supabase y vuelve a presionar Actualizar.'
                : relocateEvents.length === 0
                  ? 'Los cambios de localizador e intercambios entre ubicaciones aparecerán aquí.'
                  : 'Prueba otro texto o quita el filtro.'
            }
            actionLabel={
              relocateEvents.length > 0 &&
              (searchQuery || relocateFilter !== 'todos' || rackFilter !== 'TODOS')
                ? 'Ver todas'
                : undefined
            }
            onAction={() => {
              setSearchQuery('');
              setRelocateFilter('todos');
              setRackFilter('TODOS');
            }}
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {paginatedRelocateEvents.map((item, idx) => {
              const isAlert = item.eventType === 'relocate_alert';
              return (
                <motion.div
                  key={item.id}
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
                      {item.ubicacion && (
                        <span className="font-mono text-base font-bold text-slate-900 tabular-nums">
                          {item.ubicacion}
                        </span>
                      )}
                      {item.sku && (
                        <>
                          {item.ubicacion && (
                            <span aria-hidden="true" className="text-slate-300">
                              /
                            </span>
                          )}
                          <span className="font-mono text-sm font-semibold text-blue-700">
                            {item.sku}
                          </span>
                        </>
                      )}
                      <Badge tone={isAlert ? 'warning' : 'info'}>
                        {isAlert ? 'Sin autorización' : 'Reubicación / Intercambio'}
                      </Badge>
                    </div>

                    <p className="text-sm text-slate-800 break-words">{item.summary}</p>

                    <p className="text-xs text-slate-500">
                      Por <strong className="text-slate-800">{item.actorName || 'Sin identificar'}</strong>
                      {item.responsableFijo && (
                        <>
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          Responsable: <strong className="text-slate-700">{item.responsableFijo}</strong>
                        </>
                      )}
                      <span aria-hidden="true" className="mx-1.5">·</span>
                      <span className="font-mono tabular-nums">
                        {formatAuditDate(item.createdAt)}
                      </span>
                    </p>
                  </div>

                  {item.ubicacion && (
                    <div className="flex items-center justify-end shrink-0 pt-2 lg:pt-0 border-t lg:border-t-0 border-slate-100">
                      <button
                        type="button"
                        onClick={() => onOpenMarbeteById(item.ubicacion)}
                        className="min-h-[44px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
                      >
                        <span>Abrir destino</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}
      </div>

      <Pagination
        currentPage={safePage}
        totalItems={activeListCount}
        pageSize={pageSize}
        onPageChange={setCurrentPage}
        onPageSizeChange={setPageSize}
        pageSizeOptions={[12, 25, 50]}
      />
    </div>
  );
}
