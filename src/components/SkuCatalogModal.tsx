import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  BookText,
  CheckCircle2,
  Database,
  Download,
  Loader2,
  RefreshCw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import {
  SKU_CATALOG_SQL_MISSING_ERROR,
  warehouseRepository,
} from '../repositories/supabaseWarehouseAdapter';
import { MODAL_PANEL_TRANSITION } from '../utils/motionTokens';
import {
  clearSkuCatalog,
  exportSkuCatalogTemplateCsv,
  getSkuCatalogMap,
  parseSkuCatalogCsv,
  removeSkuCatalogEntry,
  setSkuCatalogCache,
  type ParsedSkuCatalogResult,
  type SkuCatalogMap,
} from '../utils/skuDescriptionCatalog';

interface SkuCatalogModalProps {
  open: boolean;
  onClose: () => void;
  onCatalogUpdated: (summary: string) => void;
}

export function SkuCatalogModal({
  open,
  onClose,
  onCatalogUpdated,
}: SkuCatalogModalProps) {
  const [catalog, setCatalog] = useState<SkuCatalogMap>(() => getSkuCatalogMap());
  const [searchQuery, setSearchQuery] = useState('');
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge');
  const [parsedResult, setParsedResult] = useState<ParsedSkuCatalogResult | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [confirmClear, setConfirmClear] = useState(false);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [deletingSku, setDeletingSku] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [syncedFromDb, setSyncedFromDb] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadFromServer = useCallback(async () => {
    setLoading(true);
    setSyncError(null);
    try {
      const entries = await warehouseRepository.fetchSkuCatalog();
      const map = setSkuCatalogCache(entries);
      setCatalog(map);
      setSyncedFromDb(true);
    } catch (err) {
      setSyncedFromDb(false);
      setSyncError(
        err instanceof Error ? err.message : 'No se pudo cargar la plantilla desde Supabase.'
      );
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setCatalog(getSkuCatalogMap());
    setParsedResult(null);
    setFileName(null);
    setSearchQuery('');
    setConfirmClear(false);
    setSyncError(null);
    void loadFromServer();
  }, [open, loadFromServer]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, saving, onClose]);

  const entriesList = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return Object.entries(catalog)
      .filter(([sku, desc]) => !q || sku.toLowerCase().includes(q) || desc.toLowerCase().includes(q))
      .sort(([a], [b]) => a.localeCompare(b, 'es'));
  }, [catalog, searchQuery]);

  const totalSaved = Object.keys(catalog).length;

  const previewStats = useMemo(() => {
    if (!parsedResult) return null;
    let willAdd = 0;
    let willUpdate = 0;
    for (const entry of parsedResult.entries) {
      if (catalog[entry.sku] === undefined) {
        willAdd++;
      } else if (catalog[entry.sku] !== entry.descripcion) {
        willUpdate++;
      }
    }
    return {
      valid: parsedResult.entries.length,
      willAdd,
      willUpdate,
      unchanged: parsedResult.entries.length - willAdd - willUpdate,
      errors: parsedResult.errors.length,
      duplicates: parsedResult.duplicateCount,
    };
  }, [parsedResult, catalog]);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    const lower = file.name.toLowerCase();
    if (!lower.endsWith('.csv') && !lower.endsWith('.txt') && !lower.endsWith('.tsv')) {
      setParsedResult({
        entries: [],
        errors: [{ rowNumber: 1, reason: 'Elige un archivo .csv, .tsv o .txt.' }],
        duplicateCount: 0,
        delimiter: ',',
      });
      setFileName(file.name);
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      setFileName(file.name);
      setParsedResult(parseSkuCatalogCsv(content));
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleApplyImport = async () => {
    if (!parsedResult || parsedResult.entries.length === 0 || saving) return;
    setSaving(true);
    setSyncError(null);
    try {
      const res = await warehouseRepository.upsertSkuCatalogBulk(
        parsedResult.entries,
        importMode
      );
      const refreshedEntries = await warehouseRepository.fetchSkuCatalog();
      setCatalog(setSkuCatalogCache(refreshedEntries));
      setSyncedFromDb(true);
      setParsedResult(null);
      setFileName(null);
      setConfirmClear(false);
      const message =
        importMode === 'replace'
          ? `Plantilla guardada en Supabase: ${res.total} SKUs.`
          : `Plantilla actualizada en Supabase: +${res.added} nuevos, ${res.updated} actualizados (${res.total} SKUs).`;
      onCatalogUpdated(message);
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'No se pudo guardar la plantilla en Supabase.'
      );
    } finally {
      setSaving(false);
    }
  };

  const handleRemoveItem = async (sku: string) => {
    if (deletingSku || saving) return;
    setDeletingSku(sku);
    setSyncError(null);
    try {
      await warehouseRepository.deleteSkuCatalogEntry(sku);
      const next = removeSkuCatalogEntry(sku);
      setCatalog({ ...next });
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : `No se pudo eliminar ${sku} de Supabase.`
      );
    } finally {
      setDeletingSku(null);
    }
  };

  const handleClearAll = async () => {
    if (saving) return;
    setSaving(true);
    setSyncError(null);
    try {
      await warehouseRepository.clearSkuCatalog();
      clearSkuCatalog();
      setCatalog({});
      setConfirmClear(false);
      onCatalogUpdated('Se vació el catálogo de descripciones SKU en Supabase.');
    } catch (err) {
      setSyncError(
        err instanceof Error ? err.message : 'No se pudo vaciar la plantilla en Supabase.'
      );
    } finally {
      setSaving(false);
    }
  };

  const isSqlMissing = syncError === SKU_CATALOG_SQL_MISSING_ERROR;

  return (
    <AnimatePresence>
      {open && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-6"
          role="dialog"
          aria-modal="true"
          aria-labelledby="sku-catalog-title"
        >
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!saving) onClose();
            }}
            className="absolute inset-0 bg-slate-950/45 backdrop-blur-sm"
          />

          <motion.div
            initial={MODAL_PANEL_TRANSITION.initial}
            animate={MODAL_PANEL_TRANSITION.animate}
            exit={MODAL_PANEL_TRANSITION.exit}
            className="relative z-10 w-full max-w-2xl max-h-[90vh] glass-panel-elevated rounded-3xl flex flex-col overflow-hidden"
          >
            <div className="px-5 py-4 sm:px-6 border-b border-slate-200/70 flex items-start justify-between gap-3">
              <div className="flex items-start gap-3 min-w-0">
                <div className="w-10 h-10 rounded-2xl bg-blue-50 border border-blue-200/80 text-blue-700 flex items-center justify-center shrink-0">
                  <BookText className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <h2 id="sku-catalog-title" className="text-base sm:text-lg font-bold text-slate-900">
                    Plantilla de descripciones por SKU
                  </h2>
                  <p className="text-xs text-slate-600 mt-0.5 leading-snug">
                    Catálogo central en Supabase (solo <span className="font-mono font-semibold">SKU</span> y{' '}
                    <span className="font-mono font-semibold">Descripción</span>). Se comparte en
                    todas las PC y handhelds aunque se apaguen o reinicien.
                  </p>
                </div>
              </div>

              <button
                type="button"
                disabled={saving}
                onClick={onClose}
                aria-label="Cerrar ventana"
                className="min-w-[40px] min-h-[40px] rounded-xl text-slate-500 hover:text-slate-900 hover:bg-slate-100 disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-5 py-4 sm:px-6 space-y-5">
              {syncError && (
                <div
                  role="alert"
                  className={`rounded-2xl border p-3.5 flex items-start gap-2.5 text-xs ${
                    isSqlMissing
                      ? 'bg-amber-50 border-amber-200 text-amber-950'
                      : 'bg-rose-50 border-rose-200 text-rose-900'
                  }`}
                >
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-1 min-w-0">
                    <p className="font-semibold">{syncError}</p>
                    {isSqlMissing && (
                      <p className="text-[11px] leading-snug">
                        Una vez ejecutado <span className="font-mono font-semibold">sql/sku_catalog.sql</span> en el
                        SQL Editor de Supabase, presiona «Actualizar».
                      </p>
                    )}
                  </div>
                </div>
              )}

              {/* Estado de la base de datos y acciones de plantilla */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-slate-600">
                  {loading ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                      <span>Sincronizando con Supabase...</span>
                    </>
                  ) : (
                    <>
                      <Database
                        className={`w-3.5 h-3.5 ${
                          syncedFromDb ? 'text-emerald-600' : 'text-slate-400'
                        }`}
                      />
                      <span>
                        <span className="font-mono font-bold text-slate-900 tabular-nums">
                          {totalSaved}
                        </span>{' '}
                        {totalSaved === 1 ? 'SKU en base de datos' : 'SKUs en base de datos'}
                      </span>
                    </>
                  )}
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={loading || saving}
                    onClick={() => void loadFromServer()}
                    className="min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 disabled:opacity-40 text-xs font-semibold text-slate-700 flex items-center gap-1.5 cursor-pointer"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
                    <span>Actualizar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => exportSkuCatalogTemplateCsv(false)}
                    className="min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-slate-800 flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5 text-slate-600" />
                    <span>Plantilla CSV</span>
                  </button>
                  {totalSaved > 0 && (
                    <button
                      type="button"
                      onClick={() => exportSkuCatalogTemplateCsv(true)}
                      className="min-h-[38px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-50 text-xs font-semibold text-blue-700 flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Exportar actual</span>
                    </button>
                  )}
                </div>
              </div>

              {/* Zona de carga CSV */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragActive(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                className={`rounded-2xl border-2 border-dashed p-5 text-center transition-colors ${
                  dragActive
                    ? 'border-blue-500 bg-blue-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-blue-400'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,.tsv,.txt,text/csv,text/plain"
                  className="hidden"
                  onChange={(e) => {
                    handleFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <Upload className="w-6 h-6 text-blue-700 mx-auto mb-2" />
                <p className="text-sm font-semibold text-slate-900">
                  {fileName ? fileName : 'Arrastra tu CSV aquí o elige un archivo'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Acepta coma (,), punto y coma (;) o tabulador (copiado desde Excel).
                </p>
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-3 min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
                >
                  Seleccionar archivo CSV
                </button>
              </div>

              {/* Vista previa de importación */}
              {parsedResult && previewStats && (
                <div className="rounded-2xl border border-slate-200 bg-white/90 p-4 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2 text-sm font-bold text-slate-900">
                      {previewStats.valid > 0 ? (
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                      ) : (
                        <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
                      )}
                      <span>Vista previa del archivo</span>
                    </div>
                    <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-mono tabular-nums">
                      <span className="text-emerald-700 font-semibold">
                        {previewStats.valid} válidos
                      </span>
                      <span className="text-blue-700">+{previewStats.willAdd} nuevos</span>
                      <span className="text-amber-700">{previewStats.willUpdate} cambios</span>
                      {previewStats.errors > 0 && (
                        <span className="text-rose-700 font-semibold">
                          {previewStats.errors} con error
                        </span>
                      )}
                    </div>
                  </div>

                  {parsedResult.errors.length > 0 && (
                    <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 space-y-1 max-h-28 overflow-y-auto">
                      {parsedResult.errors.slice(0, 8).map((err, idx) => (
                        <p key={`${err.rowNumber}-${idx}`} className="text-xs text-rose-800">
                          <span className="font-mono font-semibold">Fila {err.rowNumber}:</span>{' '}
                          {err.reason}
                        </p>
                      ))}
                      {parsedResult.errors.length > 8 && (
                        <p className="text-[11px] text-rose-700 font-medium">
                          ...y {parsedResult.errors.length - 8} filas más omitidas.
                        </p>
                      )}
                    </div>
                  )}

                  {previewStats.duplicates > 0 && (
                    <p className="text-[11px] text-amber-800">
                      Se detectaron {previewStats.duplicates} SKUs repetidos en el archivo; se
                      tomará la última fila de cada uno.
                    </p>
                  )}

                  {previewStats.valid > 0 && (
                    <>
                      <div className="grid grid-cols-2 gap-2 p-1 rounded-xl bg-slate-100">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setImportMode('merge')}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            importMode === 'merge'
                              ? 'bg-slate-900 text-white'
                              : 'text-slate-700 hover:bg-white'
                          }`}
                        >
                          Combinar con existentes
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setImportMode('replace')}
                          className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            importMode === 'replace'
                              ? 'bg-amber-700 text-white'
                              : 'text-slate-700 hover:bg-white'
                          }`}
                        >
                          Reemplazar plantilla
                        </button>
                      </div>

                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => {
                            setParsedResult(null);
                            setFileName(null);
                          }}
                          className="min-h-[40px] px-3 text-xs font-semibold text-slate-600 hover:text-slate-900 disabled:opacity-40 cursor-pointer"
                        >
                          Cancelar
                        </button>
                        <button
                          type="button"
                          disabled={saving || isSqlMissing}
                          onClick={() => void handleApplyImport()}
                          className="min-h-[40px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>
                            {saving
                              ? 'Guardando en Supabase...'
                              : `Guardar ${previewStats.valid} SKUs`}
                          </span>
                        </button>
                      </div>
                    </>
                  )}
                </div>
              )}

              {/* Lista guardada */}
              {totalSaved > 0 && (
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="relative flex-1 min-w-[200px]">
                      <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                      <input
                        type="text"
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Buscar SKU o descripción..."
                        className="w-full min-h-[40px] pl-9 pr-3 rounded-xl command-input text-xs sm:text-sm"
                      />
                    </div>

                    {confirmClear ? (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => void handleClearAll()}
                          className="min-h-[38px] px-3 rounded-xl bg-rose-700 hover:bg-rose-800 disabled:opacity-50 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
                        >
                          {saving && <Loader2 className="w-3.5 h-3.5 animate-spin" />}
                          <span>Confirmar vaciar</span>
                        </button>
                        <button
                          type="button"
                          disabled={saving}
                          onClick={() => setConfirmClear(false)}
                          className="min-h-[38px] px-2.5 rounded-xl text-xs font-semibold text-slate-600 hover:bg-slate-100 cursor-pointer"
                        >
                          No
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        disabled={saving || isSqlMissing}
                        onClick={() => setConfirmClear(true)}
                        className="min-h-[38px] px-3 rounded-xl border border-rose-200 bg-rose-50 hover:bg-rose-100 disabled:opacity-40 text-rose-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Vaciar</span>
                      </button>
                    )}
                  </div>

                  <div className="rounded-2xl border border-slate-200/80 bg-white/80 divide-y divide-slate-100 max-h-60 overflow-y-auto">
                    {entriesList.length === 0 ? (
                      <p className="p-4 text-center text-xs text-slate-500">
                        Sin coincidencias para "{searchQuery}".
                      </p>
                    ) : (
                      entriesList.slice(0, 120).map(([sku, desc]) => (
                        <div
                          key={sku}
                          className="px-3.5 py-2.5 flex items-center justify-between gap-3"
                        >
                          <div className="min-w-0 flex-1">
                            <p className="font-mono text-xs font-bold text-slate-900">{sku}</p>
                            <p className="text-xs text-slate-600 break-words leading-snug">{desc}</p>
                          </div>
                          <button
                            type="button"
                            disabled={saving || deletingSku === sku || isSqlMissing}
                            onClick={() => void handleRemoveItem(sku)}
                            aria-label={`Eliminar ${sku}`}
                            className="min-w-[34px] min-h-[34px] rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 disabled:opacity-40 flex items-center justify-center shrink-0 cursor-pointer"
                          >
                            {deletingSku === sku ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin text-rose-600" />
                            ) : (
                              <Trash2 className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>
                      ))
                    )}
                    {entriesList.length > 120 && (
                      <p className="p-2.5 text-center text-[11px] text-slate-500">
                        Mostrando 120 de {entriesList.length} resultados. Usa el buscador para
                        filtrar.
                      </p>
                    )}
                  </div>
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
