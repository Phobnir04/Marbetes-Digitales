import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertCircle,
  Loader2,
  MapPin,
  PackageSearch,
  ScanLine,
  Search,
  X,
} from 'lucide-react';
import heroBannerImg from '../assets/images/warehouse_hero_banner_1798556535732.jpg';
import type { PickerProductSearchResult, UserProfile } from '../types/warehouse';
import { formatCaducidadDisplay, getExpirationStatus } from '../utils/expiration';
import { getRackPositionLabel } from '../utils/qrLabelHelpers';
import { Checkbox } from './ui/Primitives';

interface PickerScanHomeProps {
  user: UserProfile;
  hideScannerButton?: boolean;
  scannerArmed?: boolean;
  onOpenScanner: () => void;
  onSearchProducts: (query: string) => Promise<PickerProductSearchResult[]>;
}

export function PickerScanHome({
  user,
  hideScannerButton = false,
  scannerArmed = false,
  onOpenScanner,
  onSearchProducts,
}: PickerScanHomeProps) {
  const [query, setQuery] = useState('');
  const [onlyWithStock, setOnlyWithStock] = useState(true);
  const [results, setResults] = useState<PickerProductSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);
  const [searchedQuery, setSearchedQuery] = useState('');
  const [heroImageFailed, setHeroImageFailed] = useState(false);

  const searchSeqRef = useRef(0);
  const onSearchRef = useRef(onSearchProducts);
  onSearchRef.current = onSearchProducts;

  const executeSearch = useCallback(async (rawTerm: string) => {
    const cleaned = rawTerm.trim();
    if (cleaned.length < 2) {
      searchSeqRef.current += 1;
      setSearching(false);
      setSearchError(null);
      setResults([]);
      setSearchedQuery('');
      return;
    }

    const seq = ++searchSeqRef.current;
    setSearching(true);
    setSearchError(null);
    try {
      const items = await onSearchRef.current(cleaned);
      if (seq !== searchSeqRef.current) return;
      setResults(items);
      setSearchedQuery(cleaned);
    } catch (err) {
      if (seq !== searchSeqRef.current) return;
      setResults([]);
      setSearchedQuery(cleaned);
      setSearchError(
        err instanceof Error
          ? err.message
          : 'No se pudo consultar el producto en Supabase.'
      );
    } finally {
      if (seq === searchSeqRef.current) {
        setSearching(false);
      }
    }
  }, []);

  useEffect(() => {
    const cleaned = query.trim();
    if (cleaned.length < 2) {
      searchSeqRef.current += 1;
      setSearching(false);
      setSearchError(null);
      setResults([]);
      setSearchedQuery('');
      return;
    }

    const timer = window.setTimeout(() => {
      void executeSearch(cleaned);
    }, 380);

    return () => window.clearTimeout(timer);
  }, [query, executeSearch]);

  const visibleResults = useMemo(() => {
    if (!onlyWithStock) return results;
    return results.filter((item) => item.saldoActual > 0);
  }, [results, onlyWithStock]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void executeSearch(query);
  };

  const handleClear = () => {
    searchSeqRef.current += 1;
    setQuery('');
    setResults([]);
    setSearchedQuery('');
    setSearchError(null);
    setSearching(false);
  };

  const hasTypedEnough = query.trim().length >= 2;

  return (
    <div className="space-y-4 sm:space-y-5 pb-10">
      {/* Encabezado compacto */}
      <motion.div
        initial={{ opacity: 0, y: 10 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
        className="glass-hero-dark text-white rounded-3xl p-5 sm:p-7 relative overflow-hidden"
      >
        {!heroImageFailed && (
          <img
            src={heroBannerImg}
            alt=""
            onError={() => setHeroImageFailed(true)}
            className="absolute inset-0 w-full h-full object-cover object-right opacity-62 pointer-events-none"
          />
        )}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none bg-gradient-to-r from-slate-950/92 via-slate-900/74 to-slate-900/48"
        />
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none"
          style={{
            backgroundImage:
              'radial-gradient(circle at 88% 12%, rgba(56,189,248,0.28), transparent 52%), radial-gradient(circle at 10% 90%, rgba(37,99,235,0.24), transparent 52%)',
          }}
        />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-xl">
            <p className="text-xs font-medium text-blue-200 font-mono">
              Picker · @{user.username}
            </p>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight break-words">
              {user.displayName}
            </h1>
            <p className="text-xs sm:text-sm text-slate-300 leading-relaxed">
              Consulta en qué localizador está un producto y escanea su QR en el rack
              para descontar o mover piezas.
            </p>
          </div>

          {!hideScannerButton && (
            <div className="shrink-0">
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={onOpenScanner}
                aria-pressed={scannerArmed}
                className={`w-full sm:w-auto min-h-[48px] px-6 py-2.5 rounded-2xl text-white text-sm sm:text-base font-bold flex items-center justify-center gap-2 shadow-lg transition-colors cursor-pointer ${
                  scannerArmed
                    ? 'bg-emerald-600 hover:bg-emerald-500 shadow-emerald-950/40 ring-2 ring-emerald-300/60'
                    : 'bg-blue-600 hover:bg-blue-500 shadow-blue-950/40'
                }`}
              >
                <ScanLine className={`w-5 h-5 ${scannerArmed ? 'animate-pulse' : ''}`} />
                <span>{scannerArmed ? 'Escáner activo' : 'Escanear QR'}</span>
              </motion.button>
            </div>
          )}
        </div>
      </motion.div>

      {/* Buscador de solo consulta por SKU o nombre de producto */}
      <motion.section
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, delay: 0.03, ease: [0.16, 1, 0.3, 1] }}
        aria-label="Buscador de productos y localizadores"
        className="glass-panel rounded-3xl p-4 sm:p-6 space-y-4"
      >
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="space-y-0.5">
            <h2 className="text-base sm:text-lg font-bold text-slate-900">
              Buscar producto o SKU
            </h2>
            <p className="text-xs text-slate-500 leading-snug">
              Solo consulta · para descontar piezas ve al rack y escanea el QR físico.
            </p>
          </div>
          <span className="type-meta font-semibold text-blue-700 shrink-0">
            Solo lectura
          </span>
        </div>

        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex items-stretch gap-2">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                id="picker-product-search"
                type="text"
                enterKeyHint="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="SKU o nombre del producto..."
                aria-label="Buscar por SKU o nombre de producto"
                className="w-full min-h-[48px] pl-10 pr-10 rounded-xl command-input text-sm sm:text-base font-medium text-slate-900 placeholder:text-slate-400"
              />
              {query.length > 0 && (
                <button
                  type="button"
                  onClick={handleClear}
                  aria-label="Limpiar búsqueda"
                  className="min-w-[36px] min-h-[36px] absolute right-1.5 top-1/2 -translate-y-1/2 rounded-lg text-slate-400 hover:text-slate-700 hover:bg-slate-100 flex items-center justify-center cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={!hasTypedEnough || searching}
              className="min-h-[48px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-45 text-white text-xs sm:text-sm font-semibold shrink-0 cursor-pointer"
            >
              Buscar
            </button>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <Checkbox
              checked={onlyWithStock}
              onChange={setOnlyWithStock}
              label="Solo con stock disponible"
            />
            {searchedQuery && !searching && !searchError && (
              <span className="font-mono text-xs text-slate-500 tabular-nums">
                {visibleResults.length}{' '}
                {visibleResults.length === 1 ? 'ubicación' : 'ubicaciones'}
              </span>
            )}
          </div>
        </form>

        {/* Resultados de búsqueda */}
        {!hasTypedEnough ? (
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/70 flex items-start gap-3">
            <div className="w-9 h-9 rounded-xl bg-white border border-slate-200 text-blue-700 flex items-center justify-center shrink-0">
              <PackageSearch className="w-4 h-4" />
            </div>
            <div className="text-xs text-slate-600 leading-relaxed">
              Escribe al menos <strong>2 caracteres</strong> del SKU o descripción para ver en
              qué rack, lado (<span className="font-semibold text-slate-800">Frente</span> /{' '}
              <span className="font-semibold text-slate-800">Fondo</span>) y columna se
              encuentra el producto.
            </div>
          </div>
        ) : searching ? (
          <div className="py-8 flex items-center justify-center gap-2.5 text-sm text-slate-600">
            <Loader2 className="w-4 h-4 animate-spin text-blue-700" />
            <span>Buscando localizadores...</span>
          </div>
        ) : searchError ? (
          <div
            role="alert"
            className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm flex items-start gap-2.5"
          >
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
            <span className="break-words">{searchError}</span>
          </div>
        ) : visibleResults.length === 0 ? (
          <div className="p-5 rounded-2xl bg-slate-50 border border-slate-200/80 text-center space-y-1.5">
            <p className="text-sm font-bold text-slate-800">
              Sin coincidencias para &ldquo;{searchedQuery}&rdquo;
            </p>
            <p className="text-xs text-slate-500 leading-relaxed">
              {onlyWithStock && results.length > 0
                ? `Hay ${results.length} ${
                    results.length === 1 ? 'registro agotado' : 'registros agotados'
                  } (0 pzs). Desmarca "Solo con stock disponible" si deseas verlos.`
                : 'Prueba con otro SKU, palabra clave de la descripción o número de ubicación.'}
            </p>
          </div>
        ) : (
          <div className="space-y-2.5">
            {visibleResults.map((item) => {
              const rackPos = getRackPositionLabel(item.rack);
              const exp = getExpirationStatus(item.caducidad);
              const isDepleted = item.saldoActual <= 0;

              return (
                <article
                  key={item.id}
                  className={`p-3.5 sm:p-4 rounded-2xl border space-y-2 ${
                    isDepleted
                      ? 'bg-slate-50/70 border-slate-200 text-slate-600'
                      : 'bg-white border-slate-200/90 shadow-xs'
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="inline-flex items-center gap-1 font-mono text-base sm:text-lg font-bold text-slate-900">
                          <MapPin className="w-4 h-4 text-blue-700 shrink-0" />
                          <span>{item.ubicacion}</span>
                        </span>

                        <span className="text-xs font-semibold text-slate-600 bg-slate-100 px-2 py-0.5 rounded-md">
                          Rack {item.rack}
                          {rackPos ? ` · ${rackPos}` : ''}
                        </span>
                      </div>

                      <p className="font-mono text-sm font-bold text-blue-700 break-all leading-snug">
                        {item.sku}
                      </p>
                    </div>

                    <div className="text-right shrink-0">
                      <p className="text-[11px] font-medium text-slate-400">
                        {isDepleted ? 'Agotado' : 'Disponible'}
                      </p>
                      <p
                        className={`font-mono text-lg sm:text-xl font-bold tabular-nums leading-tight ${
                          isDepleted ? 'text-rose-700' : 'text-slate-900'
                        }`}
                      >
                        {item.saldoActual}{' '}
                        <span className="text-xs font-normal text-slate-500">pzs</span>
                      </p>
                    </div>
                  </div>

                  <p
                    className={`text-xs sm:text-sm leading-snug break-words ${
                      item.descripcion ? 'text-slate-700 font-medium' : 'text-slate-400 italic'
                    }`}
                  >
                    {item.descripcion || 'Sin descripción registrada'}
                  </p>

                  {(item.talla || item.lote || item.caducidad || item.responsableFijo) && (
                    <div className="pt-2 border-t border-slate-100 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-600">
                      {item.talla && (
                        <span>
                          <span className="text-slate-400">Talla: </span>
                          <span className="font-mono font-semibold text-slate-800">
                            {item.talla}
                          </span>
                        </span>
                      )}
                      {item.lote && (
                        <span>
                          <span className="text-slate-400">Lote: </span>
                          <span className="font-mono font-semibold text-slate-800">
                            {item.lote}
                          </span>
                        </span>
                      )}
                      {item.caducidad && (
                        <span>
                          <span className="text-slate-400">Cad: </span>
                          <span
                            className={`font-mono font-semibold tabular-nums ${
                              exp.status === 'expired'
                                ? 'text-rose-700'
                                : exp.status === 'soon'
                                  ? 'text-amber-700'
                                  : 'text-slate-800'
                            }`}
                          >
                            {formatCaducidadDisplay(item.caducidad)}
                            {exp.status !== 'ok' ? ` · ${exp.label}` : ''}
                          </span>
                        </span>
                      )}
                      {item.responsableFijo && (
                        <span className="break-words">
                          <span className="text-slate-400">Resp: </span>
                          <span className="font-semibold text-slate-800">
                            {item.responsableFijo}
                          </span>
                        </span>
                      )}
                    </div>
                  )}
                </article>
              );
            })}
          </div>
        )}
      </motion.section>
    </div>
  );
}
