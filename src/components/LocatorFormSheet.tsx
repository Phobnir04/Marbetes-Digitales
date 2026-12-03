import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Check, Loader2, Minus, Plus, X } from 'lucide-react';
import { warehouseRepository } from '../repositories/supabaseWarehouseAdapter';
import type { CreateLocatorInput, Locator, UpdateLocatorInput } from '../types/warehouse';
import { getExpirationStatus } from '../utils/expiration';
import {
  BLUEPRINT_LIMITS,
  normalizeUbicacion,
  UBICACION_REGEX,
  validateLocatorForm,
  type LocatorValidationErrors,
} from '../utils/validation';
import { Tooltip } from './ui/Primitives';

interface LocatorFormSheetProps {
  open: boolean;
  editingLocator: Locator | null;
  templateLocator?: Locator | null;
  existingLocators: Locator[];
  teamNames: string[];
  onClose: () => void;
  onCreate: (input: CreateLocatorInput) => Promise<void>;
  onUpdate: (input: UpdateLocatorInput) => Promise<void>;
}

const STANDARD_TALLAS = ['CH', 'M', 'G', 'XG', 'Única'] as const;
const TALLA_OPTIONS = ['No aplica', ...STANDARD_TALLAS, 'Otro'] as const;

export function LocatorFormSheet({
  open,
  editingLocator,
  templateLocator = null,
  existingLocators,
  teamNames,
  onClose,
  onCreate,
  onUpdate,
}: LocatorFormSheetProps) {
  const isEditing = Boolean(editingLocator);
  const isDuplicating = !isEditing && Boolean(templateLocator);

  const RACK_FIXED_ROW = 1;

  const [ubicacion, setUbicacion] = useState('');
  const [bayNum, setBayNum] = useState(1);
  const [sku, setSku] = useState('');
  const [lote, setLote] = useState('');
  const [caducidad, setCaducidad] = useState('');
  const [tallaOption, setTallaOption] = useState<string>('No aplica');
  const [customTalla, setCustomTalla] = useState('');
  const [cantidadInicial, setCantidadInicial] = useState<number>(20);
  const [saldoActual, setSaldoActual] = useState<number>(20);
  const [responsableFijo, setResponsableFijo] = useState('');
  const [descripcion, setDescripcion] = useState('');

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);

  const [asyncCheckState, setAsyncCheckState] = useState<'idle' | 'checking' | 'available' | 'taken'>('idle');
  const [showUbicacionSuggestions, setShowUbicacionSuggestions] = useState(false);
  const [showSkuSuggestions, setShowSkuSuggestions] = useState(false);
  const [showRespSuggestions, setShowRespSuggestions] = useState(false);

  // Ref guard para no reiniciar el formulario cuando Realtime actualiza existingLocators
  const wasOpenRef = useRef(false);
  const lastTargetKeyRef = useRef<string>('');
  const existingLocatorsRef = useRef(existingLocators);
  existingLocatorsRef.current = existingLocators;

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    const targetKey = editingLocator
      ? `edit:${editingLocator.id}`
      : templateLocator
        ? `dup:${templateLocator.id}`
        : 'new';

    if (wasOpenRef.current && lastTargetKeyRef.current === targetKey) {
      return;
    }

    wasOpenRef.current = true;
    lastTargetKeyRef.current = targetKey;

    setTouched({});
    setSubmittedOnce(false);
    setServerError(null);
    setAsyncCheckState('idle');

    if (editingLocator) {
      setUbicacion(editingLocator.ubicacion);
      const match = /^A-(\d{2})-(\d+)$/.exec(editingLocator.ubicacion);
      if (match) {
        setBayNum(Math.max(1, Math.min(54, parseInt(match[1], 10))));
      }
      setSku(editingLocator.sku);
      setLote(editingLocator.lote);
      setCaducidad(editingLocator.caducidad);
      if (!editingLocator.talla.trim()) {
        setTallaOption('No aplica');
        setCustomTalla('');
      } else if (STANDARD_TALLAS.includes(editingLocator.talla as (typeof STANDARD_TALLAS)[number])) {
        setTallaOption(editingLocator.talla);
        setCustomTalla('');
      } else {
        setTallaOption('Otro');
        setCustomTalla(editingLocator.talla);
      }
      setCantidadInicial(editingLocator.cantidadInicial);
      setSaldoActual(editingLocator.saldoActual);
      setResponsableFijo(editingLocator.responsableFijo);
      setDescripcion(editingLocator.descripcion);
    } else {
      const occupied = new Set(existingLocatorsRef.current.map((l) => l.ubicacion));
      let suggested = `A-01-${RACK_FIXED_ROW}`;
      for (let b = 1; b <= 54; b++) {
        const candidate = `A-${String(b).padStart(2, '0')}-${RACK_FIXED_ROW}`;
        if (!occupied.has(candidate)) {
          suggested = candidate;
          setBayNum(b);
          break;
        }
      }
      setUbicacion(suggested);
      if (templateLocator) {
        setSku(templateLocator.sku);
        setLote(templateLocator.lote);
        setCaducidad(templateLocator.caducidad);
        if (!templateLocator.talla.trim()) {
          setTallaOption('No aplica');
          setCustomTalla('');
        } else if (
          STANDARD_TALLAS.includes(templateLocator.talla as (typeof STANDARD_TALLAS)[number])
        ) {
          setTallaOption(templateLocator.talla);
          setCustomTalla('');
        } else {
          setTallaOption('Otro');
          setCustomTalla(templateLocator.talla);
        }
        setCantidadInicial(templateLocator.cantidadInicial);
        setSaldoActual(templateLocator.cantidadInicial);
        setResponsableFijo(templateLocator.responsableFijo);
        setDescripcion(templateLocator.descripcion);
      } else {
        setSku('');
        setLote('');
        setCaducidad('');
        setTallaOption('No aplica');
        setCustomTalla('');
        setCantidadInicial(24);
        setSaldoActual(24);
        setResponsableFijo('');
        setDescripcion('');
      }
    }
  }, [open, editingLocator, templateLocator]);

  useEffect(() => {
    if (!shaking) return;
    const t = window.setTimeout(() => setShaking(false), 360);
    return () => window.clearTimeout(t);
  }, [shaking]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, saving, onClose]);

  const effectiveTalla =
    tallaOption === 'Otro'
      ? customTalla
      : tallaOption === 'No aplica'
        ? ''
        : tallaOption;

  const occupiedMap = useMemo(() => {
    const map = new Map<string, Locator>();
    for (const loc of existingLocators) {
      map.set(loc.ubicacion, loc);
    }
    return map;
  }, [existingLocators]);

  const validationErrors: LocatorValidationErrors = useMemo(() => {
    return validateLocatorForm(
      {
        ubicacion,
        sku,
        lote,
        caducidad,
        talla: effectiveTalla,
        cantidadInicial,
        saldoActual: isEditing ? saldoActual : cantidadInicial,
        responsableFijo,
        descripcion,
      },
      existingLocators,
      editingLocator?.id
    );
  }, [
    ubicacion,
    sku,
    lote,
    caducidad,
    effectiveTalla,
    cantidadInicial,
    saldoActual,
    responsableFijo,
    descripcion,
    existingLocators,
    editingLocator?.id,
    isEditing,
  ]);

  // Verificación remota asíncrona en Supabase de ubicación disponible
  useEffect(() => {
    if (!open) return;
    const norm = normalizeUbicacion(ubicacion);
    if (!UBICACION_REGEX.test(norm) || validationErrors.ubicacion) {
      setAsyncCheckState('idle');
      return;
    }
    if (isEditing && editingLocator?.ubicacion === norm) {
      setAsyncCheckState('available');
      return;
    }

    let cancelled = false;
    setAsyncCheckState('checking');
    const timer = window.setTimeout(() => {
      warehouseRepository
        .checkUbicacionAvailable(norm, editingLocator?.id)
        .then((ok) => {
          if (!cancelled) setAsyncCheckState(ok ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setAsyncCheckState('idle');
        });
    }, 260);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [open, ubicacion, validationErrors.ubicacion, isEditing, editingLocator?.id, editingLocator?.ubicacion]);

  const ubicacionSuggestions = useMemo(() => {
    const list: { code: string; occupiedBy?: string }[] = [];
    const normalizedInput = ubicacion.trim().toUpperCase();
    for (let b = 1; b <= 54 && list.length < 8; b++) {
      const code = `A-${String(b).padStart(2, '0')}-${RACK_FIXED_ROW}`;
      if (!normalizedInput || code.includes(normalizedInput)) {
        const existing = occupiedMap.get(code);
        if (!existing || existing.id === editingLocator?.id) {
          list.push({ code });
        } else {
          list.push({ code, occupiedBy: existing.sku });
        }
      }
    }
    return list;
  }, [ubicacion, occupiedMap, editingLocator?.id]);

  const skuSuggestions = useMemo(() => {
    const set = new Set<string>();
    existingLocators.forEach((l) => set.add(l.sku));
    const q = sku.trim().toLowerCase();
    return Array.from(set)
      .filter((s) => !q || s.toLowerCase().includes(q))
      .slice(0, 6);
  }, [existingLocators, sku]);

  const responsableSuggestions = useMemo(() => {
    const set = new Set<string>(teamNames);
    existingLocators.forEach((l) => set.add(l.responsableFijo));
    const q = responsableFijo.trim().toLowerCase();
    return Array.from(set)
      .filter((r) => r.trim().length > 0 && (!q || r.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [existingLocators, teamNames, responsableFijo]);

  const syncColumn = (newBay: number) => {
    const safeBay = Math.max(1, Math.min(54, newBay));
    setBayNum(safeBay);
    setUbicacion(`A-${String(safeBay).padStart(2, '0')}-${RACK_FIXED_ROW}`);
    setTouched((prev) => ({ ...prev, ubicacion: true }));
  };

  const selectNextFreeUbicacion = () => {
    const occupied = new Set(
      existingLocators
        .filter((l) => l.id !== editingLocator?.id)
        .map((l) => l.ubicacion)
    );
    for (let b = 1; b <= 54; b++) {
      const candidate = `A-${String(b).padStart(2, '0')}-${RACK_FIXED_ROW}`;
      if (!occupied.has(candidate)) {
        setUbicacion(candidate);
        setBayNum(b);
        setTouched((prev) => ({ ...prev, ubicacion: true }));
        return;
      }
    }
  };

  const adjustQuantity = (delta: number) => {
    const next = Math.max(1, Math.min(BLUEPRINT_LIMITS.CANTIDAD_MAX, cantidadInicial + delta));
    setCantidadInicial(next);
    if (!isEditing) {
      setSaldoActual(next);
    }
    setTouched((prev) => ({ ...prev, cantidadInicial: true }));
  };

  const caducidadStatus = useMemo(
    () => (caducidad ? getExpirationStatus(caducidad) : null),
    [caducidad]
  );

  const remoteDuplicateError =
    asyncCheckState === 'taken'
      ? `La ubicación ${normalizeUbicacion(ubicacion)} ya fue registrada en Supabase.`
      : undefined;

  const effectiveErrors: LocatorValidationErrors = remoteDuplicateError
    ? { ...validationErrors, ubicacion: remoteDuplicateError }
    : validationErrors;

  const errorCount = Object.keys(effectiveErrors).length;

  const showError = (field: keyof LocatorValidationErrors) =>
    (touched[field] || submittedOnce) && effectiveErrors[field];

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmittedOnce(true);
    setServerError(null);

    if (errorCount > 0) {
      setShaking(true);
      return;
    }

    setSaving(true);
    try {
      if (isEditing && editingLocator) {
        await onUpdate({
          id: editingLocator.id,
          previousUbicacion: editingLocator.ubicacion,
          ubicacion: normalizeUbicacion(ubicacion),
          sku,
          lote,
          caducidad,
          talla: effectiveTalla,
          cantidadInicial,
          saldoActual,
          responsableFijo,
          descripcion,
        });
      } else {
        await onCreate({
          ubicacion: normalizeUbicacion(ubicacion),
          sku,
          lote,
          caducidad,
          talla: effectiveTalla,
          cantidadInicial,
          responsableFijo,
          descripcion,
        });
      }
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('DUPLICATE_LOCATION:')) {
        const dup = msg.split(':')[1];
        setServerError(`La ubicación ${dup} ya fue registrada por otro supervisor.`);
      } else {
        setServerError(
          msg && msg.length < 140
            ? msg
            : 'No se pudo guardar el localizador. Verifica conexión e inténtalo de nuevo.'
        );
      }
      setShaking(true);
    } finally {
      setSaving(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{
              y: 0,
              opacity: 1,
              x: shaking ? [0, -7, 7, -5, 5, 0] : 0,
            }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{
              y: { duration: 0.28, ease: [0.16, 1, 0.3, 1] },
              x: { duration: 0.32 },
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="locator-sheet-title"
            className="relative z-10 w-full sm:max-w-2xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-5 sm:px-7 py-4 border-b border-slate-200/80 glass-surface flex items-center justify-between gap-4 shrink-0">
              <div>
                <h2 id="locator-sheet-title" className="text-lg sm:text-xl font-bold text-slate-900">
                  {isEditing
                    ? `Editar localizador ${editingLocator?.ubicacion}`
                    : isDuplicating
                      ? 'Duplicar localizador · Rack A'
                      : 'Nuevo localizador · Rack A'}
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  {isDuplicating && templateLocator
                    ? `Datos copiados de ${templateLocator.ubicacion} · Elige la nueva ubicación`
                    : 'Campos con * obligatorios · Lote, caducidad y talla son opcionales'}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar formulario"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-6">
              {serverError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
                  <span>{serverError}</span>
                </div>
              )}

              {/* Paso 1: Posición física en Rack A */}
              <div className="space-y-2.5 relative">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                      Paso 1 · Posición física
                    </p>
                    <div className="flex items-center gap-1.5">
                      <label htmlFor="loc-ubicacion" className="text-sm font-semibold text-slate-800">
                        Ubicación Rack A *
                      </label>
                      <Tooltip content="Formato Letra-Columna-Fila (A-XX-1): Letra A fija, Columna de 01 a 54 y Fila fija en 1." />
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={selectNextFreeUbicacion}
                    className="min-h-[34px] px-2.5 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer"
                  >
                    Sugerir libre
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-3">
                  <div className="sm:col-span-6 relative">
                    <input
                      id="loc-ubicacion"
                      type="text"
                      value={ubicacion}
                      onFocus={() => setShowUbicacionSuggestions(true)}
                      onBlur={() => {
                        setTimeout(() => setShowUbicacionSuggestions(false), 160);
                        const normalized = normalizeUbicacion(ubicacion);
                        setUbicacion(normalized);
                        const m = /^A-(\d{2})-1$/.exec(normalized);
                        if (m) {
                          setBayNum(parseInt(m[1], 10));
                        }
                        setTouched((prev) => ({ ...prev, ubicacion: true }));
                      }}
                      onChange={(e) => {
                        const nextVal = e.target.value.toUpperCase();
                        setUbicacion(nextVal);
                        const m = /^A-(\d{2})-1$/.exec(normalizeUbicacion(nextVal));
                        if (m) {
                          setBayNum(parseInt(m[1], 10));
                        }
                        setTouched((prev) => ({ ...prev, ubicacion: true }));
                      }}
                      placeholder="Ej. A-12-1"
                      className={`w-full min-h-[48px] px-4 rounded-xl border font-mono text-base font-bold tracking-wide focus:outline-none focus:ring-2 transition-all ${
                        showError('ubicacion')
                          ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20 text-rose-900'
                          : UBICACION_REGEX.test(normalizeUbicacion(ubicacion)) && !effectiveErrors.ubicacion
                            ? 'border-emerald-400 bg-emerald-50/20 focus:ring-blue-600/20 text-slate-900'
                            : 'border-slate-300 bg-white focus:ring-blue-600/20 text-slate-900'
                      }`}
                    />

                    {showUbicacionSuggestions && ubicacionSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-[52px] z-30 bg-white rounded-2xl border border-slate-200 shadow-xl p-1.5 max-h-52 overflow-y-auto">
                        {ubicacionSuggestions.map((item) => (
                          <button
                            key={item.code}
                            type="button"
                            disabled={Boolean(item.occupiedBy)}
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setUbicacion(item.code);
                              const m = /^A-(\d{2})-1$/.exec(item.code);
                              if (m) {
                                setBayNum(parseInt(m[1], 10));
                              }
                              setShowUbicacionSuggestions(false);
                              setTouched((prev) => ({ ...prev, ubicacion: true }));
                            }}
                            className={`w-full min-h-[40px] px-3 py-2 rounded-xl flex items-center justify-between text-sm transition-colors ${
                              item.occupiedBy
                                ? 'text-slate-400 bg-slate-50 cursor-not-allowed'
                                : 'text-slate-800 hover:bg-blue-50 cursor-pointer'
                            }`}
                          >
                            <span className="font-mono font-bold">{item.code}</span>
                            <span className="text-xs">
                              {item.occupiedBy ? `Ocupada (${item.occupiedBy})` : 'Disponible'}
                            </span>
                          </button>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className="sm:col-span-6 grid grid-cols-3 gap-2">
                    <div className="col-span-2 flex items-center justify-between px-2.5 py-1.5 rounded-xl bg-slate-50 border border-slate-200">
                      <span className="text-xs text-slate-500">Columna</span>
                      <div className="flex items-center gap-1">
                        <motion.button
                          type="button"
                          whileTap={{ scaleX: 1.06, scaleY: 0.92 }}
                          onClick={() => syncColumn(bayNum - 1)}
                          aria-label="Columna anterior"
                          className="w-8 h-8 rounded-lg tactile-pad flex items-center justify-center text-slate-700 cursor-pointer"
                        >
                          <Minus className="w-3.5 h-3.5" />
                        </motion.button>
                        <span className="font-mono text-sm font-bold w-6 text-center tabular-nums">
                          {String(bayNum).padStart(2, '0')}
                        </span>
                        <motion.button
                          type="button"
                          whileTap={{ scaleX: 1.06, scaleY: 0.92 }}
                          onClick={() => syncColumn(bayNum + 1)}
                          aria-label="Siguiente columna"
                          className="w-8 h-8 rounded-lg tactile-pad flex items-center justify-center text-slate-700 cursor-pointer"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </motion.button>
                      </div>
                    </div>

                    <div className="col-span-1 flex items-center justify-between px-3 py-1.5 rounded-xl bg-slate-100/80 border border-slate-200">
                      <span className="text-xs text-slate-500">Fila</span>
                      <span className="font-mono text-sm font-bold text-slate-800 tabular-nums">
                        {RACK_FIXED_ROW}
                      </span>
                    </div>
                  </div>
                </div>

                {showError('ubicacion') ? (
                  <p className="text-xs font-medium text-rose-600">{effectiveErrors.ubicacion}</p>
                ) : asyncCheckState === 'checking' ? (
                  <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                    Verificando disponibilidad en Supabase...
                  </p>
                ) : (
                  UBICACION_REGEX.test(normalizeUbicacion(ubicacion)) && (
                    <p className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                      <Check className="w-3.5 h-3.5" />
                      Ubicación {normalizeUbicacion(ubicacion)} disponible en Rack A
                    </p>
                  )
                )}
              </div>

              {/* Paso 2: Identificación del producto */}
              <div className="space-y-4 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                  Paso 2 · Identificación del producto
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5 relative">
                    <label htmlFor="loc-sku" className="text-sm font-semibold text-slate-800">
                      Clave (SKU) *
                    </label>
                    <input
                      id="loc-sku"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.SKU_MAX}
                      value={sku}
                      onFocus={() => setShowSkuSuggestions(true)}
                      onBlur={() => {
                        setTimeout(() => setShowSkuSuggestions(false), 160);
                        setSku((v) => v.trim().toUpperCase());
                        setTouched((prev) => ({ ...prev, sku: true }));
                      }}
                      onChange={(e) => {
                        setSku(e.target.value.toUpperCase().replace(/\s+/g, ''));
                        setTouched((prev) => ({ ...prev, sku: true }));
                      }}
                      placeholder="Ej. SKU-4092-BLK"
                      className={`w-full min-h-[48px] px-4 rounded-xl border font-mono text-sm focus:outline-none focus:ring-2 ${
                        showError('sku')
                          ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                          : 'border-slate-300 bg-white focus:ring-blue-600/20'
                      }`}
                    />
                    {showSkuSuggestions && skuSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-[76px] z-30 bg-white rounded-2xl border border-slate-200 shadow-lg p-1.5">
                        {skuSuggestions.map((item) => (
                          <button
                            key={item}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSku(item);
                              setShowSkuSuggestions(false);
                            }}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl text-left font-mono text-sm text-slate-800 hover:bg-blue-50 cursor-pointer"
                          >
                            {item}
                          </button>
                        ))}
                      </div>
                    )}
                    {showError('sku') && (
                      <p className="text-xs font-medium text-rose-600">{effectiveErrors.sku}</p>
                    )}
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="loc-lote" className="text-sm font-semibold text-slate-800">
                      Lote (opcional)
                    </label>
                    <input
                      id="loc-lote"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.LOTE_MAX}
                      value={lote}
                      onBlur={() => setTouched((prev) => ({ ...prev, lote: true }))}
                      onChange={(e) => {
                        setLote(e.target.value);
                        setTouched((prev) => ({ ...prev, lote: true }));
                      }}
                      placeholder="Ej. LOT-2026-11 (déjalo vacío si no aplica)"
                      className={`w-full min-h-[48px] px-4 rounded-xl border font-mono text-sm focus:outline-none focus:ring-2 ${
                        showError('lote')
                          ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                          : 'border-slate-300 bg-white focus:ring-blue-600/20'
                      }`}
                    />
                    {showError('lote') && (
                      <p className="text-xs font-medium text-rose-600">{effectiveErrors.lote}</p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-12 gap-4">
                  <div className="sm:col-span-5 space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="loc-caducidad" className="text-sm font-semibold text-slate-800">
                        Caducidad (opcional)
                      </label>
                      {caducidad && (
                        <button
                          type="button"
                          onClick={() => {
                            setCaducidad('');
                            setTouched((prev) => ({ ...prev, caducidad: true }));
                          }}
                          className="text-xs font-semibold text-slate-500 hover:text-slate-900 underline cursor-pointer"
                        >
                          Sin caducidad
                        </button>
                      )}
                    </div>
                    <input
                      id="loc-caducidad"
                      type="date"
                      value={caducidad}
                      onBlur={() => setTouched((prev) => ({ ...prev, caducidad: true }))}
                      onChange={(e) => {
                        setCaducidad(e.target.value);
                        setTouched((prev) => ({ ...prev, caducidad: true }));
                      }}
                      className={`w-full min-h-[48px] px-4 rounded-xl border font-mono text-sm focus:outline-none focus:ring-2 ${
                        showError('caducidad')
                          ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                          : 'border-slate-300 bg-white focus:ring-blue-600/20'
                      }`}
                    />
                    {showError('caducidad') ? (
                      <p className="text-xs font-medium text-rose-600">{effectiveErrors.caducidad}</p>
                    ) : !caducidad ? (
                      <p className="text-xs text-slate-500">
                        Déjalo vacío si esta clave no maneja fecha de caducidad.
                      </p>
                    ) : caducidadStatus && caducidadStatus.status !== 'ok' ? (
                      <p
                        className={`text-xs font-medium ${
                          caducidadStatus.status === 'expired' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      >
                        Atención FEFO: fecha marcada como {caducidadStatus.label.toLowerCase()}.
                      </p>
                    ) : null}
                  </div>

                  <div className="sm:col-span-7 space-y-1.5">
                    <span className="text-sm font-semibold text-slate-800 block">
                      Talla (opcional)
                    </span>
                    <div role="radiogroup" aria-label="Talla" className="grid grid-cols-3 sm:grid-cols-4 gap-2">
                      {TALLA_OPTIONS.map((option) => {
                        const active = tallaOption === option;
                        return (
                          <button
                            key={option}
                            type="button"
                            role="radio"
                            aria-checked={active}
                            onClick={() => {
                              setTallaOption(option);
                              setTouched((prev) => ({ ...prev, talla: true }));
                            }}
                            className={`min-h-[44px] px-2.5 rounded-xl text-xs sm:text-sm font-semibold border transition-all cursor-pointer ${
                              active
                                ? 'bg-slate-900 text-white border-slate-900 shadow-sm'
                                : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                            }`}
                          >
                            {option}
                          </button>
                        );
                      })}
                    </div>
                    {tallaOption === 'Otro' && (
                      <input
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.TALLA_MAX}
                        value={customTalla}
                        onChange={(e) => {
                          setCustomTalla(e.target.value);
                          setTouched((prev) => ({ ...prev, talla: true }));
                        }}
                        placeholder="Especifica talla (ej. 28, XL, 500ml)"
                        className="mt-2 w-full min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    )}
                    {showError('talla') && (
                      <p className="text-xs font-medium text-rose-600">{effectiveErrors.talla}</p>
                    )}
                  </div>
                </div>
              </div>

              {/* Paso 3: Inventario y responsabilidad */}
              <div className="space-y-3 pt-2 border-t border-slate-100">
                <p className="text-[11px] font-semibold uppercase tracking-wider text-blue-700">
                  Paso 3 · Inventario y responsabilidad
                </p>
              </div>
              <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                <div className="flex items-center justify-between">
                  <label htmlFor="loc-cantidad" className="text-sm font-semibold text-slate-800">
                    Cantidad Inicial (piezas) *
                  </label>
                  {!isEditing && (
                    <span className="text-xs font-medium text-blue-700 font-mono">
                      Saldo inicial = {cantidadInicial} pzs
                    </span>
                  )}
                </div>

                <div className="flex items-center gap-2">
                  <motion.button
                    type="button"
                    whileTap={{ scaleX: 1.04, scaleY: 0.93 }}
                    onClick={() => adjustQuantity(-10)}
                    className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad text-sm font-mono font-bold text-slate-700 cursor-pointer"
                  >
                    -10
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scaleX: 1.04, scaleY: 0.93 }}
                    onClick={() => adjustQuantity(-1)}
                    aria-label="Restar 1 pieza"
                    className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad flex items-center justify-center text-slate-800 cursor-pointer"
                  >
                    <Minus className="w-5 h-5" />
                  </motion.button>

                  <input
                    id="loc-cantidad"
                    type="number"
                    min={1}
                    max={BLUEPRINT_LIMITS.CANTIDAD_MAX}
                    value={cantidadInicial}
                    onChange={(e) => {
                      const parsed = parseInt(e.target.value, 10);
                      const val = Number.isNaN(parsed) ? 0 : parsed;
                      setCantidadInicial(val);
                      if (!isEditing) setSaldoActual(val);
                      setTouched((prev) => ({ ...prev, cantidadInicial: true }));
                    }}
                    className="flex-1 min-w-0 min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white text-center font-mono text-xl font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                  />

                  <motion.button
                    type="button"
                    whileTap={{ scaleX: 1.04, scaleY: 0.93 }}
                    onClick={() => adjustQuantity(1)}
                    aria-label="Sumar 1 pieza"
                    className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad flex items-center justify-center text-slate-800 cursor-pointer"
                  >
                    <Plus className="w-5 h-5" />
                  </motion.button>
                  <motion.button
                    type="button"
                    whileTap={{ scaleX: 1.04, scaleY: 0.93 }}
                    onClick={() => adjustQuantity(10)}
                    className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad text-sm font-mono font-bold text-slate-700 cursor-pointer"
                  >
                    +10
                  </motion.button>
                </div>

                {/* Slider rápido para ajuste ágil de piezas */}
                <div className="flex items-center gap-3 pt-1">
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">1</span>
                  <input
                    type="range"
                    min={1}
                    max={200}
                    value={Math.min(200, Math.max(1, cantidadInicial))}
                    onChange={(e) => {
                      const val = parseInt(e.target.value, 10);
                      setCantidadInicial(val);
                      if (!isEditing) setSaldoActual(val);
                      setTouched((prev) => ({ ...prev, cantidadInicial: true }));
                    }}
                    aria-label="Deslizador rápido de cantidad inicial"
                    className="flex-1 warehouse-slider cursor-pointer"
                  />
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">200</span>
                </div>

                {showError('cantidadInicial') && (
                  <p className="text-xs font-medium text-rose-600">
                    {effectiveErrors.cantidadInicial}
                  </p>
                )}

                {isEditing && (
                  <div className="pt-2 border-t border-slate-200 space-y-1.5">
                    <div className="flex items-center justify-between gap-4">
                      <label htmlFor="loc-saldo-edit" className="text-xs font-medium text-slate-600">
                        Saldo actual registrado
                      </label>
                      <input
                        id="loc-saldo-edit"
                        type="number"
                        min={0}
                        max={BLUEPRINT_LIMITS.CANTIDAD_MAX}
                        value={saldoActual}
                        onChange={(e) => {
                          const parsed = parseInt(e.target.value, 10);
                          setSaldoActual(Number.isNaN(parsed) ? 0 : parsed);
                        }}
                        className="w-28 min-h-[40px] px-3 rounded-xl border border-slate-300 bg-white text-right font-mono text-sm font-bold text-slate-900 tabular-nums"
                      />
                    </div>
                    {saldoActual > cantidadInicial && (
                      <p className="text-xs font-medium text-amber-700">
                        Atención: el saldo ({saldoActual}) supera la cantidad inicial ({cantidadInicial}).
                      </p>
                    )}
                  </div>
                )}
              </div>

              <div className="space-y-1.5 relative">
                <label htmlFor="loc-responsable" className="text-sm font-semibold text-slate-800">
                  Responsable Fijo *
                </label>
                <input
                  id="loc-responsable"
                  type="text"
                  maxLength={BLUEPRINT_LIMITS.RESPONSABLE_MAX}
                  value={responsableFijo}
                  onFocus={() => setShowRespSuggestions(true)}
                  onBlur={() => {
                    setTimeout(() => setShowRespSuggestions(false), 160);
                    setTouched((prev) => ({ ...prev, responsableFijo: true }));
                  }}
                  onChange={(e) => {
                    setResponsableFijo(e.target.value);
                    setTouched((prev) => ({ ...prev, responsableFijo: true }));
                  }}
                  placeholder="Nombre del responsable fijo del localizador"
                  className={`w-full min-h-[48px] px-4 rounded-xl border text-sm focus:outline-none focus:ring-2 ${
                    showError('responsableFijo')
                      ? 'border-rose-400 bg-rose-50/40 focus:ring-rose-500/20'
                      : 'border-slate-300 bg-white focus:ring-blue-600/20'
                  }`}
                />
                {showRespSuggestions && responsableSuggestions.length > 0 && (
                  <div className="absolute left-0 right-0 top-[76px] z-30 bg-white rounded-2xl border border-slate-200 shadow-lg p-1.5">
                    {responsableSuggestions.map((name) => (
                      <button
                        key={name}
                        type="button"
                        onMouseDown={(e) => {
                          e.preventDefault();
                          setResponsableFijo(name);
                          setShowRespSuggestions(false);
                        }}
                        className="w-full min-h-[40px] px-3 py-1.5 rounded-xl text-left text-sm text-slate-800 hover:bg-blue-50 cursor-pointer"
                      >
                        {name}
                      </button>
                    ))}
                  </div>
                )}
                {showError('responsableFijo') ? (
                  <p className="text-xs font-medium text-rose-600">
                    {effectiveErrors.responsableFijo}
                  </p>
                ) : teamNames.length > 0 ? (
                  <p className="text-xs text-slate-500">
                    Usa un integrante registrado en Equipo para mantener el catálogo estandarizado.
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label htmlFor="loc-desc" className="text-sm font-semibold text-slate-800">
                    Descripción del producto (opcional)
                  </label>
                  <span className="text-xs font-mono text-slate-400 tabular-nums">
                    {descripcion.length}/{BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                  </span>
                </div>
                <textarea
                  id="loc-desc"
                  rows={2}
                  maxLength={BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                  value={descripcion}
                  onChange={(e) => setDescripcion(e.target.value)}
                  placeholder="Ej. Playera algodón cuello redondo color negro"
                  className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 resize-none"
                />
              </div>

              {submittedOnce && errorCount > 0 && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>Revisa {errorCount} campo(s) marcado(s) arriba antes de guardar.</span>
                </div>
              )}

              <div className="sticky bottom-0 -mx-5 sm:-mx-7 px-5 sm:px-7 py-4 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center gap-3">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[50px] px-5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-semibold text-sm transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <motion.button
                  type="submit"
                  disabled={saving}
                  whileTap={{ scale: 0.97 }}
                  className="flex-1 min-h-[50px] px-6 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-60 text-white font-semibold text-sm shadow-sm transition-colors cursor-pointer"
                >
                  {saving
                    ? 'Guardando...'
                    : isEditing
                      ? 'Guardar cambios'
                      : 'Crear localizador y QR'}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
