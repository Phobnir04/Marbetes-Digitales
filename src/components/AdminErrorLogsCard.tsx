import { useCallback, useEffect, useMemo, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  RefreshCw,
  RotateCcw,
  Trash2,
} from 'lucide-react';
import {
  ERROR_LOGS_SQL_MISSING_ERROR,
  warehouseRepository,
} from '../repositories/supabaseWarehouseAdapter';
import type { AppErrorLogEntry, AppErrorLogStatus } from '../types/warehouse';
import { ROLE_LABELS } from '../utils/roles';
import { flushPendingErrorLogs } from '../utils/errorReporter';
import { Badge, EmptyState } from './ui/Primitives';

interface AdminErrorLogsCardProps {
  onNotify?: (type: 'success' | 'error' | 'info', text: string) => void;
}

function formatErrorDate(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).format(dt);
}

function formatRole(role: string): string {
  if (!role) return '';
  return ROLE_LABELS[role as keyof typeof ROLE_LABELS] ?? role;
}

export function AdminErrorLogsCard({ onNotify }: AdminErrorLogsCardProps) {
  const [logs, setLogs] = useState<AppErrorLogEntry[]>([]);
  const [statusFilter, setStatusFilter] = useState<'all' | AppErrorLogStatus>('pending');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const loadLogs = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      await flushPendingErrorLogs().catch(() => undefined);
      const rows = await warehouseRepository.fetchErrorLogs('all', 150);
      setLogs(rows);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : 'No se pudo cargar el buzón de errores.';
      setLoadError(msg);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLogs();
  }, [loadLogs]);

  const counts = useMemo(() => {
    let pending = 0;
    let resolved = 0;
    for (const item of logs) {
      if (item.status === 'resolved') resolved += 1;
      else pending += 1;
    }
    return { total: logs.length, pending, resolved };
  }, [logs]);

  const visibleLogs = useMemo(() => {
    if (statusFilter === 'all') return logs;
    return logs.filter((item) => item.status === statusFilter);
  }, [logs, statusFilter]);

  const handleToggleResolved = async (entry: AppErrorLogEntry) => {
    const nextResolved = entry.status !== 'resolved';
    setBusyId(entry.id);
    try {
      await warehouseRepository.resolveErrorLog(entry.id, nextResolved);
      setLogs((prev) =>
        prev.map((item) =>
          item.id === entry.id
            ? {
                ...item,
                status: nextResolved ? 'resolved' : 'pending',
                resolvedAt: nextResolved ? new Date().toISOString() : null,
              }
            : item
        )
      );
      onNotify?.(
        'success',
        nextResolved
          ? `Error ${entry.errorCode} marcado como resuelto.`
          : `Error ${entry.errorCode} reabierto.`
      );
    } catch (err) {
      onNotify?.(
        'error',
        err instanceof Error ? err.message : 'No se pudo actualizar el error.'
      );
    } finally {
      setBusyId(null);
    }
  };

  const handleClearResolved = async () => {
    if (counts.resolved === 0) return;
    setClearing(true);
    try {
      const deleted = await warehouseRepository.clearResolvedErrorLogs();
      setLogs((prev) => prev.filter((item) => item.status !== 'resolved'));
      onNotify?.(
        'success',
        `Se eliminaron ${deleted} ${deleted === 1 ? 'error resuelto' : 'errores resueltos'}.`
      );
    } catch (err) {
      onNotify?.(
        'error',
        err instanceof Error ? err.message : 'No se pudieron limpiar los errores resueltos.'
      );
    } finally {
      setClearing(false);
    }
  };

  const isSqlMissing = loadError === ERROR_LOGS_SQL_MISSING_ERROR;

  return (
    <section
      aria-label="Errores reportados por la aplicación"
      className="glass-panel rounded-3xl p-6 space-y-5"
    >
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
            <AlertTriangle className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center flex-wrap gap-2">
              <h2 className="text-base sm:text-lg font-bold text-slate-900">
                Errores reportados
              </h2>
              {!isSqlMissing && !loading && (
                <Badge tone={counts.pending > 0 ? 'warning' : 'success'}>
                  {counts.pending} {counts.pending === 1 ? 'pendiente' : 'pendientes'}
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500">
              Solo administrador · Guarda el código y detalle técnico aunque no estés junto al picker
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => void loadLogs()}
            disabled={loading}
            className="min-h-[42px] px-3.5 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-50 text-slate-800 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            <span>Actualizar</span>
          </button>

          {!isSqlMissing && counts.resolved > 0 && (
            <button
              type="button"
              onClick={() => void handleClearResolved()}
              disabled={clearing || loading}
              className="min-h-[42px] px-3.5 rounded-xl bg-slate-100 hover:bg-rose-50 hover:text-rose-700 disabled:opacity-50 text-slate-700 text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-colors"
            >
              <Trash2 className="w-4 h-4" />
              <span>Limpiar resueltos ({counts.resolved})</span>
            </button>
          )}
        </div>
      </div>

      {isSqlMissing && (
        <div
          role="alert"
          className="p-4 rounded-2xl bg-amber-50 border border-amber-200 text-amber-950 text-xs sm:text-sm font-medium flex items-start gap-2.5"
        >
          <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div>
            <p className="font-semibold">Falta activar el buzón de errores en Supabase</p>
            <p className="mt-0.5 text-amber-900">
              Ejecuta el archivo <span className="font-mono font-semibold">sql/error_logs.sql</span>{' '}
              en el SQL Editor de Supabase. Los errores ocurridos mientras tanto se guardan en cada
              equipo y se subirán automáticamente en cuanto lo actives.
            </p>
          </div>
        </div>
      )}

      {!isSqlMissing && loadError && (
        <div
          role="alert"
          className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
        >
          {loadError}
        </div>
      )}

      {!isSqlMissing && (
        <>
          <div
            role="tablist"
            aria-label="Filtrar errores por estado"
            className="inline-grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100 w-full sm:w-auto"
          >
            {(
              [
                { id: 'pending', label: `Pendientes (${counts.pending})` },
                { id: 'resolved', label: `Resueltos (${counts.resolved})` },
                { id: 'all', label: `Todos (${counts.total})` },
              ] as const
            ).map((tab) => {
              const active = statusFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setStatusFilter(tab.id)}
                  className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {loading ? (
            <div className="space-y-3" aria-busy="true" aria-label="Cargando errores">
              {[1, 2].map((n) => (
                <div key={n} className="h-20 rounded-2xl skeleton-shimmer" />
              ))}
            </div>
          ) : visibleLogs.length === 0 ? (
            <EmptyState
              icon={<CheckCircle2 className="w-6 h-6" />}
              title={
                statusFilter === 'pending'
                  ? 'Sin errores pendientes'
                  : 'Sin registros en esta vista'
              }
              description={
                statusFilter === 'pending'
                  ? 'Cuando ocurra un fallo en cualquier handheld o PC aparecerá aquí con su código.'
                  : 'No hay errores guardados para el filtro seleccionado.'
              }
            />
          ) : (
            <div className="divide-y divide-slate-100 rounded-2xl border border-slate-200/80 bg-white/80 overflow-hidden">
              {visibleLogs.map((entry) => {
                const isResolved = entry.status === 'resolved';
                const expanded = expandedId === entry.id;
                const isBusy = busyId === entry.id;

                return (
                  <div key={entry.id} className="p-4 space-y-2.5">
                    <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-3">
                      <div className="min-w-0 space-y-1.5">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="px-2 py-0.5 rounded-md bg-slate-900 text-white font-mono text-xs font-bold">
                            {entry.errorCode}
                          </span>
                          <Badge tone={isResolved ? 'success' : 'warning'}>
                            {isResolved ? 'Resuelto' : 'Pendiente'}
                          </Badge>
                          {entry.pgCode && (
                            <span className="font-mono text-[11px] font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                              {entry.pgCode}
                            </span>
                          )}
                          <span className="text-[11px] font-semibold text-slate-500 uppercase">
                            {entry.runtimeEnv === 'apk' ? 'APK' : 'Web'} · {entry.appVersion}
                          </span>
                          {entry.locatorRef && (
                            <span className="font-mono text-xs font-bold text-blue-700">
                              {entry.locatorRef}
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-medium text-slate-900 break-words">
                          {entry.userMessage || entry.technicalMessage}
                        </p>

                        <p className="text-xs text-slate-500">
                          <strong className="text-slate-700">{entry.actorName || 'Sin sesión'}</strong>
                          {entry.actorUsername && (
                            <span className="font-mono"> (@{entry.actorUsername})</span>
                          )}
                          {entry.actorRole && ` · ${formatRole(entry.actorRole)}`}
                          <span aria-hidden="true" className="mx-1.5">·</span>
                          <span className="font-mono tabular-nums">
                            {formatErrorDate(entry.createdAt)}
                          </span>
                          {entry.rpcName && (
                            <>
                              <span aria-hidden="true" className="mx-1.5">·</span>
                              <span className="font-mono text-slate-600">{entry.rpcName}</span>
                            </>
                          )}
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => setExpandedId(expanded ? null : entry.id)}
                          className="min-h-[38px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold inline-flex items-center gap-1 cursor-pointer"
                        >
                          {expanded ? (
                            <>
                              <ChevronUp className="w-3.5 h-3.5" />
                              <span>Ocultar detalle</span>
                            </>
                          ) : (
                            <>
                              <ChevronDown className="w-3.5 h-3.5" />
                              <span>Ver detalle</span>
                            </>
                          )}
                        </button>

                        <motion.button
                          type="button"
                          whileTap={{ scale: 0.96 }}
                          disabled={isBusy}
                          onClick={() => void handleToggleResolved(entry)}
                          className={`min-h-[38px] px-3 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 disabled:opacity-60 cursor-pointer ${
                            isResolved
                              ? 'bg-amber-50 hover:bg-amber-100 text-amber-800 border border-amber-200'
                              : 'bg-emerald-600 hover:bg-emerald-700 text-white'
                          }`}
                        >
                          {isResolved ? (
                            <>
                              <RotateCcw className="w-3.5 h-3.5" />
                              <span>Reabrir</span>
                            </>
                          ) : (
                            <>
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              <span>Marcar resuelto</span>
                            </>
                          )}
                        </motion.button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="mt-2 p-3 rounded-xl bg-slate-950 text-slate-100 text-xs font-mono space-y-1.5 overflow-x-auto">
                        <p className="text-slate-400">Detalle técnico:</p>
                        <p className="whitespace-pre-wrap break-words">
                          {entry.technicalMessage || 'Sin detalle técnico adicional.'}
                        </p>
                        {Object.keys(entry.contextJson).length > 0 && (
                          <>
                            <p className="text-slate-400 pt-1">Contexto:</p>
                            <pre className="whitespace-pre-wrap break-words text-[11px] text-sky-200">
                              {JSON.stringify(entry.contextJson, null, 2)}
                            </pre>
                          </>
                        )}
                        {entry.resolvedBy && entry.resolvedAt && (
                          <p className="text-emerald-300 pt-1">
                            Resuelto por {entry.resolvedBy} · {formatErrorDate(entry.resolvedAt)}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </>
      )}
    </section>
  );
}
