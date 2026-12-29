import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { AlertCircle, Check, Info, Layers, Loader2, Minus, Plus, X } from 'lucide-react';
import { warehouseRepository } from '../repositories/supabaseWarehouseAdapter';
import {
  RACK_LETTERS,
  type CreateLocatorInput,
  type Locator,
  type RackLetter,
  type UpdateLocatorInput,
} from '../types/warehouse';
import {
  formatCaducidadDisplay,
  formatCaducidadInputMask,
  getExpirationStatus,
  normalizeCaducidadMonthYear,
} from '../utils/expiration';
import { getSkuCatalogMap, lookupSkuDescription } from '../utils/skuDescriptionCatalog';
import {
  BLUEPRINT_LIMITS,
  extractBayNumber,
  extractRackLetter,
  formatUbicacionCode,
  isLocatorEmpty,
  isValidRackLetter,
  normalizeSku,
  normalizeUbicacion,
  RACK_FIXED_ROW,
  SKU_REGEX,
  TOTAL_BAYS_PER_RACK,
  UBICACION_REGEX,
  validateLocatorForm,
  type LocatorValidationErrors,
} from '../utils/validation';

interface LocatorFormSheetProps {
  open: boolean;
  editingLocator: Locator | null;
  templateLocator?: Locator | null;
  defaultRack?: RackLetter;
  presetUbicacion?: string | null;
  presetResponsable?: string | null;
  existingLocators: Locator[];
  teamNames: string[];
  canCreateLocators?: boolean;
  onRackSelected?: (rack: RackLetter) => void;
  onClose: () => void;
  onOpenRangeModal?: (rack: RackLetter) => void;
  onCreate: (input: CreateLocatorInput) => Promise<void>;
  onUpdate: (input: UpdateLocatorInput) => Promise<void>;
}

const STANDARD_TALLAS = ['CH', 'M', 'G', 'XG', 'Única'] as const;
const TALLA_OPTIONS = ['No aplica', ...STANDARD_TALLAS, 'Otro'] as const;

export function LocatorFormSheet({
  open,
  editingLocator,
  templateLocator = null,
  defaultRack = 'A',
  presetUbicacion = null,
  presetResponsable = null,
  existingLocators,
  teamNames,
  canCreateLocators = true,
  onRackSelected,
  onClose,
  onOpenRangeModal,
  onCreate,
  onUpdate,
}: LocatorFormSheetProps) {
  const isEditing = Boolean(editingLocator);
  const isFillingEmpty = Boolean(editingLocator && isLocatorEmpty(editingLocator));
  const isDuplicating = !isEditing && Boolean(templateLocator);
  const isAddingToPresetLocation = !isEditing && !isDuplicating && Boolean(presetUbicacion);

  const [rackLetter, setRackLetter] = useState<RackLetter>(defaultRack);
  const [bayNum, setBayNum] = useState(1);
  const [sku, setSku] = useState('');
  const [lote, setLote] = useState('');
  const [caducidad, setCaducidad] = useState('');
  const [tallaOption, setTallaOption] = useState<string>('No aplica');
  const [customTalla, setCustomTalla] = useState('');
  const [cantidadInicial, setCantidadInicial] = useState<number>(24);
  const [saldoActual, setSaldoActual] = useState<number>(24);
  const [responsableFijo, setResponsableFijo] = useState('');
  const [descripcion, setDescripcion] = useState('');

  const [saldoTouchedInEdit, setSaldoTouchedInEdit] = useState(false);

  const [touched, setTouched] = useState<Record<string, boolean>>({});
  const [submittedOnce, setSubmittedOnce] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [shaking, setShaking] = useState(false);

  const [asyncCheckState, setAsyncCheckState] = useState<
    'idle' | 'checking' | 'available' | 'taken' | 'error'
  >('idle');
  const [showSkuSuggestions, setShowSkuSuggestions] = useState(false);
  const [showRespSuggestions, setShowRespSuggestions] = useState(false);
  const [descAutoFilledFromCatalog, setDescAutoFilledFromCatalog] = useState(false);

  const wasOpenRef = useRef(false);
  const lastTargetKeyRef = useRef<string>('');
  const lastAutoDescRef = useRef<string>('');
  const existingLocatorsRef = useRef(existingLocators);
  existingLocatorsRef.current = existingLocators;
  const onRackSelectedRef = useRef(onRackSelected);
  onRackSelectedRef.current = onRackSelected;

  const ubicacion = formatUbicacionCode(rackLetter, bayNum);

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }

    const targetKey = editingLocator
      ? `edit:${editingLocator.id}`
      : templateLocator
        ? `dup:${templateLocator.id}`
        : presetUbicacion
          ? `preset:${presetUbicacion}`
          : `new:${defaultRack}`;

    if (wasOpenRef.current && lastTargetKeyRef.current === targetKey) {
      return;
    }

    wasOpenRef.current = true;
    lastTargetKeyRef.current = targetKey;

    setTouched({});
    setSubmittedOnce(false);
    setSaldoTouchedInEdit(false);
    setServerError(null);
    setAsyncCheckState('idle');
    setDescAutoFilledFromCatalog(false);
    lastAutoDescRef.current = '';

    if (editingLocator) {
      const rack = extractRackLetter(editingLocator.ubicacion);
      const bay = extractBayNumber(editingLocator.ubicacion);
      setRackLetter(rack);
      onRackSelectedRef.current?.(rack);
      setBayNum(bay >= 1 && bay <= TOTAL_BAYS_PER_RACK ? bay : 1);
      setSku(editingLocator.sku);
      setLote(editingLocator.lote);
      setCaducidad(formatCaducidadDisplay(editingLocator.caducidad));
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
    } else if (presetUbicacion && UBICACION_REGEX.test(normalizeUbicacion(presetUbicacion))) {
      const norm = normalizeUbicacion(presetUbicacion);
      const rack = extractRackLetter(norm);
      const bay = extractBayNumber(norm);
      const existingHere = existingLocatorsRef.current.filter((l) => l.ubicacion === norm);
      const inheritedResp =
        presetResponsable?.trim() ||
        existingHere.find((l) => l.responsableFijo.trim())?.responsableFijo.trim() ||
        '';
      setRackLetter(rack);
      onRackSelectedRef.current?.(rack);
      setBayNum(bay >= 1 && bay <= TOTAL_BAYS_PER_RACK ? bay : 1);
      setSku('');
      setLote('');
      setCaducidad('');
      setTallaOption('No aplica');
      setCustomTalla('');
      setCantidadInicial(24);
      setSaldoActual(24);
      setResponsableFijo(inheritedResp);
      setDescripcion('');
    } else {
      const targetRack: RackLetter = templateLocator
        ? extractRackLetter(templateLocator.ubicacion)
        : defaultRack;
      onRackSelectedRef.current?.(targetRack);
      const occupied = new Set(existingLocatorsRef.current.map((l) => l.ubicacion));
      let nextBay = 1;
      for (let b = 1; b <= TOTAL_BAYS_PER_RACK; b++) {
        if (!occupied.has(formatUbicacionCode(targetRack, b))) {
          nextBay = b;
          break;
        }
      }
      setRackLetter(targetRack);
      setBayNum(nextBay);

      if (templateLocator) {
        setSku(templateLocator.sku);
        setLote(templateLocator.lote);
        setCaducidad(formatCaducidadDisplay(templateLocator.caducidad));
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
  }, [open, editingLocator, templateLocator, defaultRack, presetUbicacion, presetResponsable]);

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

  const locatorsByUbicacion = useMemo(() => {
    const map = new Map<string, Locator[]>();
    for (const loc of existingLocators) {
      const arr = map.get(loc.ubicacion) ?? [];
      arr.push(loc);
      map.set(loc.ubicacion, arr);
    }
    return map;
  }, [existingLocators]);

  const otherLocatorsAtCurrentSpot = useMemo(() => {
    const list = locatorsByUbicacion.get(ubicacion) ?? [];
    return editingLocator ? list.filter((l) => l.id !== editingLocator.id) : list;
  }, [locatorsByUbicacion, ubicacion, editingLocator]);

  const hasFreeBayInRack = useMemo(() => {
    for (let b = 1; b <= TOTAL_BAYS_PER_RACK; b++) {
      if (!locatorsByUbicacion.has(formatUbicacionCode(rackLetter, b))) {
        return true;
      }
    }
    return false;
  }, [locatorsByUbicacion, rackLetter]);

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

  useEffect(() => {
    if (!open) return;
    const normLoc = normalizeUbicacion(ubicacion);
    const normSku = normalizeSku(sku);
    if (
      !UBICACION_REGEX.test(normLoc) ||
      !normSku ||
      normSku.length < BLUEPRINT_LIMITS.SKU_MIN ||
      !SKU_REGEX.test(normSku) ||
      validationErrors.sku
    ) {
      setAsyncCheckState('idle');
      return;
    }
    if (
      isEditing &&
      editingLocator?.ubicacion === normLoc &&
      normalizeSku(editingLocator.sku) === normSku
    ) {
      setAsyncCheckState('available');
      return;
    }

    let cancelled = false;
    setAsyncCheckState('checking');
    const timer = window.setTimeout(() => {
      warehouseRepository
        .checkUbicacionAvailable(normLoc, normSku, editingLocator?.id)
        .then((ok) => {
          if (!cancelled) setAsyncCheckState(ok ? 'available' : 'taken');
        })
        .catch(() => {
          if (!cancelled) setAsyncCheckState('error');
        });
    }, 240);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    open,
    ubicacion,
    sku,
    validationErrors.sku,
    isEditing,
    editingLocator?.id,
    editingLocator?.ubicacion,
    editingLocator?.sku,
  ]);

  const skuSuggestions = useMemo(() => {
    const map = new Map<string, string>();
    // Priorizar catálogo de plantilla cargada
    if (open) {
      const catalogMap = getSkuCatalogMap();
      for (const [code, desc] of Object.entries(catalogMap)) {
        map.set(code, desc);
      }
    }
    for (const l of existingLocators) {
      if (!l.sku.trim()) continue;
      const code = normalizeSku(l.sku);
      const prev = map.get(code) ?? '';
      if (!prev && l.descripcion.trim()) {
        map.set(code, l.descripcion.trim());
      } else if (!map.has(code)) {
        map.set(code, '');
      }
    }
    const q = sku.trim().toLowerCase();
    return Array.from(map.entries())
      .filter(
        ([code, desc]) =>
          !q || code.toLowerCase().includes(q) || desc.toLowerCase().includes(q)
      )
      .slice(0, 6)
      .map(([code, desc]) => ({ sku: code, descripcion: desc }));
  }, [open, existingLocators, sku]);

  const applyCatalogDescriptionForSku = (rawSku: string) => {
    const catalogDesc = lookupSkuDescription(rawSku);
    const trimmedCurrent = descripcion.trim();
    const canAutoReplace = !trimmedCurrent || descripcion === lastAutoDescRef.current;
    if (catalogDesc && canAutoReplace) {
      setDescripcion(catalogDesc);
      lastAutoDescRef.current = catalogDesc;
      setDescAutoFilledFromCatalog(true);
    } else if (!catalogDesc && descripcion === lastAutoDescRef.current && lastAutoDescRef.current !== '') {
      setDescripcion('');
      lastAutoDescRef.current = '';
      setDescAutoFilledFromCatalog(false);
    }
  };

  const inheritedResponsableAtPreset = useMemo(() => {
    if (!isAddingToPresetLocation) return '';
    const direct = presetResponsable?.trim() ?? '';
    if (direct) return direct;
    const norm = presetUbicacion ? normalizeUbicacion(presetUbicacion) : '';
    if (!norm) return '';
    const existingHere = locatorsByUbicacion.get(norm) ?? [];
    return existingHere.find((l) => l.responsableFijo.trim())?.responsableFijo.trim() ?? '';
  }, [isAddingToPresetLocation, presetResponsable, presetUbicacion, locatorsByUbicacion]);

  const shouldHideResponsableInput = isAddingToPresetLocation && Boolean(inheritedResponsableAtPreset);

  const responsableSuggestions = useMemo(() => {
    const set = new Set<string>(teamNames);
    existingLocators.forEach((l) => set.add(l.responsableFijo));
    const q = responsableFijo.trim().toLowerCase();
    return Array.from(set)
      .filter((r) => r.trim().length > 0 && (!q || r.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [existingLocators, teamNames, responsableFijo]);

  const handleRackChange = (nextRaw: string) => {
    if (!isValidRackLetter(nextRaw)) return;
    setRackLetter(nextRaw);
    onRackSelectedRef.current?.(nextRaw);
    setTouched((prev) => ({ ...prev, ubicacion: true }));
    if (!isEditing) {
      for (let b = 1; b <= TOTAL_BAYS_PER_RACK; b++) {
        if (!locatorsByUbicacion.has(formatUbicacionCode(nextRaw, b))) {
          setBayNum(b);
          return;
        }
      }
      setBayNum(1);
    }
  };

  const handleBayChange = (nextBay: number) => {
    setBayNum(nextBay);
    setTouched((prev) => ({ ...prev, ubicacion: true }));
    if (!isEditing && !responsableFijo.trim()) {
      const existingAtBay = locatorsByUbicacion.get(formatUbicacionCode(rackLetter, nextBay));
      if (existingAtBay && existingAtBay[0]?.responsableFijo) {
        setResponsableFijo(existingAtBay[0].responsableFijo);
      }
    }
  };

  const selectNextFreeBay = () => {
    for (let b = 1; b <= TOTAL_BAYS_PER_RACK; b++) {
      const existing = locatorsByUbicacion.get(formatUbicacionCode(rackLetter, b)) ?? [];
      const hasOther = existing.some((item) => item.id !== editingLocator?.id);
      if (!hasOther) {
        setBayNum(b);
        setTouched((prev) => ({ ...prev, ubicacion: true }));
        return;
      }
    }
  };

  const adjustQuantity = (delta: number) => {
    const base = isFillingEmpty && cantidadInicial === 0 && delta > 0 ? 0 : cantidadInicial;
    const next = Math.max(1, Math.min(BLUEPRINT_LIMITS.CANTIDAD_MAX, base + delta));
    setCantidadInicial(next);
    if (!isEditing || (isFillingEmpty && !saldoTouchedInEdit)) {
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
      ? `El SKU ${normalizeSku(sku)} ya está registrado en ${ubicacion}.`
      : undefined;

  const effectiveErrors: LocatorValidationErrors = remoteDuplicateError
    ? { ...validationErrors, sku: remoteDuplicateError }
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
          ubicacion,
          sku: normalizeSku(sku),
          lote,
          caducidad: normalizeCaducidadMonthYear(caducidad),
          talla: effectiveTalla,
          cantidadInicial,
          saldoActual,
          responsableFijo,
          descripcion,
        });
      } else {
        await onCreate({
          ubicacion,
          sku: normalizeSku(sku),
          lote,
          caducidad: normalizeCaducidadMonthYear(caducidad),
          talla: effectiveTalla,
          cantidadInicial,
          responsableFijo,
          descripcion,
        });
      }
      onClose();
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.startsWith('DUPLICATE_LOCATION:') || msg.startsWith('DUPLICATE_LOCATION_SKU:')) {
        setServerError(`El SKU ${normalizeSku(sku)} ya está registrado en ${ubicacion}.`);
      } else {
        setServerError(
          msg && msg.length < 160 ? msg : 'No se pudo guardar. Intenta de nuevo.'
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
              <div className="min-w-0">
                <h2 id="locator-sheet-title" className="text-lg sm:text-xl font-bold text-slate-900 leading-snug break-words">
                  {isFillingEmpty
                    ? `Llenar ${editingLocator?.ubicacion}`
                    : isEditing
                      ? `Editar ${editingLocator?.ubicacion} · ${editingLocator?.sku}`
                      : isDuplicating
                        ? 'Duplicar localizador'
                        : isAddingToPresetLocation
                          ? `Agregar SKU en ${ubicacion}`
                          : 'Nuevo localizador'}
                </h2>
                {isDuplicating && templateLocator && (
                  <p className="text-xs text-slate-500 mt-0.5">
                    Copiado de {templateLocator.ubicacion} · elige el rack y la columna
                  </p>
                )}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {canCreateLocators &&
                  !isEditing &&
                  !isDuplicating &&
                  !isAddingToPresetLocation &&
                  onOpenRangeModal && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenRangeModal(rackLetter);
                    }}
                    className="min-h-[40px] px-3 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Layers className="w-3.5 h-3.5" />
                    <span>Por rango</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar formulario"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center transition-colors cursor-pointer"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            <form onSubmit={handleSubmit} className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-6">
              {serverError && (
                <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-center gap-2.5">
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
                  <span>{serverError}</span>
                </div>
              )}

              {/* Datos obligatorios */}
              <div className="space-y-4">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Datos obligatorios
                </h3>

                {/* Selector Poka-Yoke: [Rack A..L] - [01..54] - 1 */}
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="loc-rack" className="text-sm font-semibold text-slate-800">
                      Ubicación (Rack · Columna · Fila) *
                    </label>
                    {hasFreeBayInRack && (
                      <button
                        type="button"
                        onClick={selectNextFreeBay}
                        className="min-h-[36px] px-3 rounded-lg bg-blue-50 hover:bg-blue-100 text-blue-700 text-xs font-semibold cursor-pointer"
                      >
                        Siguiente libre en {rackLetter}
                      </button>
                    )}
                  </div>

                  <div className="flex items-center gap-2">
                    <select
                      id="loc-rack"
                      aria-label="Letra de Rack"
                      value={rackLetter}
                      onChange={(e) => handleRackChange(e.target.value)}
                      className="min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 cursor-pointer shrink-0"
                    >
                      {RACK_LETTERS.map((letter) => (
                        <option key={letter} value={letter}>
                          {letter}
                        </option>
                      ))}
                    </select>

                    <span aria-hidden="true" className="font-mono font-bold text-slate-400">
                      -
                    </span>

                    <select
                      id="loc-columna"
                      aria-label="Columna del Rack"
                      value={bayNum}
                      onChange={(e) => handleBayChange(Number(e.target.value))}
                      className={`flex-1 min-w-0 min-h-[48px] px-3.5 rounded-xl border font-mono text-sm sm:text-base font-bold focus:outline-none focus:ring-2 cursor-pointer ${
                        showError('ubicacion')
                          ? 'border-rose-400 bg-rose-50/40 text-rose-900 focus:ring-rose-500/20'
                          : 'border-slate-300 bg-white text-slate-900 focus:ring-blue-600/20'
                      }`}
                    >
                      {Array.from({ length: TOTAL_BAYS_PER_RACK }, (_, i) => {
                        const b = i + 1;
                        const code = formatUbicacionCode(rackLetter, b);
                        const itemsHere = (locatorsByUbicacion.get(code) ?? []).filter(
                          (item) => item.id !== editingLocator?.id
                        );
                        const suffix =
                          itemsHere.length === 0
                            ? 'Libre'
                            : itemsHere.length === 1
                              ? isLocatorEmpty(itemsHere[0])
                                ? 'Vacío'
                                : `1 SKU (${itemsHere[0].sku})`
                              : `${itemsHere.length} SKUs`;
                        return (
                          <option key={b} value={b}>
                            {String(b).padStart(2, '0')} · {suffix}
                          </option>
                        );
                      })}
                    </select>

                    <div
                      aria-hidden="true"
                      className="min-h-[48px] px-3.5 rounded-xl bg-slate-100 border border-slate-200 font-mono text-base font-bold text-slate-700 flex items-center justify-center select-none shrink-0"
                    >
                      - {RACK_FIXED_ROW}
                    </div>
                  </div>

                  {showError('ubicacion') ? (
                    <p className="text-xs font-medium text-rose-600">{effectiveErrors.ubicacion}</p>
                  ) : otherLocatorsAtCurrentSpot.length > 0 ? (
                    <p className="text-xs font-medium text-blue-700 flex items-start gap-1.5">
                      <Info className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                      <span>
                        {otherLocatorsAtCurrentSpot.every((l) => isLocatorEmpty(l)) ? (
                          <>
                            <span className="font-mono font-bold">{ubicacion}</span> está vacía; al
                            guardar se completará con este SKU.
                          </>
                        ) : (
                          <>
                            En <span className="font-mono font-bold">{ubicacion}</span> ya{' '}
                            {otherLocatorsAtCurrentSpot.filter((l) => !isLocatorEmpty(l)).length === 1
                              ? 'está registrado'
                              : 'hay'}
                            :{' '}
                            <span className="font-mono font-semibold">
                              {otherLocatorsAtCurrentSpot
                                .filter((l) => !isLocatorEmpty(l))
                                .map((l) => l.sku)
                                .join(', ')}
                            </span>
                            . Se guardará como SKU adicional en esta ubicación.
                          </>
                        )}
                      </span>
                    </p>
                  ) : (
                    !effectiveErrors.ubicacion && (
                      <p className="text-xs font-medium text-emerald-700 flex items-center gap-1">
                        <Check className="w-3.5 h-3.5" />
                        <span className="font-mono font-bold">{ubicacion}</span> libre
                      </p>
                    )
                  )}
                </div>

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
                        const normalized = sku.trim().toUpperCase();
                        setSku(normalized);
                        applyCatalogDescriptionForSku(normalized);
                        setTouched((prev) => ({ ...prev, sku: true }));
                      }}
                      onChange={(e) => {
                        const nextVal = e.target.value.toUpperCase().replace(/\s+/g, '');
                        setSku(nextVal);
                        applyCatalogDescriptionForSku(nextVal);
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
                            key={item.sku}
                            type="button"
                            onMouseDown={(e) => {
                              e.preventDefault();
                              setSku(item.sku);
                              const canAutoReplace =
                                !descripcion.trim() || descripcion === lastAutoDescRef.current;
                              if (canAutoReplace && item.descripcion) {
                                setDescripcion(item.descripcion);
                                lastAutoDescRef.current = item.descripcion;
                                setDescAutoFilledFromCatalog(Boolean(lookupSkuDescription(item.sku)));
                              }
                              setShowSkuSuggestions(false);
                            }}
                            className="w-full min-h-[40px] px-3 py-1.5 rounded-xl text-left hover:bg-blue-50 cursor-pointer"
                          >
                            <span className="font-mono text-sm font-semibold text-slate-900 block">
                              {item.sku}
                            </span>
                            {item.descripcion && (
                              <span className="text-xs text-slate-500 block break-words">
                                {item.descripcion}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                    {showError('sku') ? (
                      <p className="text-xs font-medium text-rose-600">{effectiveErrors.sku}</p>
                    ) : asyncCheckState === 'checking' ? (
                      <p className="text-xs font-medium text-slate-500 flex items-center gap-1.5">
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-blue-700" />
                        Verificando SKU en {ubicacion}...
                      </p>
                    ) : asyncCheckState === 'error' ? (
                      <p className="text-xs font-medium text-amber-700">
                        No se pudo verificar disponibilidad ahora. Se validará al guardar.
                      </p>
                    ) : null}
                  </div>

                  {shouldHideResponsableInput ? (
                    <div className="space-y-1.5">
                      <span className="text-sm font-semibold text-slate-800 block">
                        Responsable asignado
                      </span>
                      <div className="min-h-[48px] px-4 py-2.5 rounded-xl border border-slate-200 bg-slate-50 flex flex-col justify-center">
                        <span className="text-sm font-semibold text-slate-900">
                          {responsableFijo || inheritedResponsableAtPreset}
                        </span>
                        <span className="text-[11px] text-slate-500 leading-snug">
                          Heredado de <span className="font-mono font-semibold">{ubicacion}</span>;
                          para cambiarlo usa «Asignar responsable por rango».
                        </span>
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-1.5 relative">
                      <label htmlFor="loc-responsable" className="text-sm font-semibold text-slate-800">
                        Responsable *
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
                        placeholder="Nombre del responsable"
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
                      {showError('responsableFijo') && (
                        <p className="text-xs font-medium text-rose-600">
                          {effectiveErrors.responsableFijo}
                        </p>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <label htmlFor="loc-desc" className="text-sm font-semibold text-slate-800">
                      Descripción del producto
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
                    onChange={(e) => {
                      setDescripcion(e.target.value);
                      if (descAutoFilledFromCatalog && e.target.value !== lastAutoDescRef.current) {
                        setDescAutoFilledFromCatalog(false);
                      }
                    }}
                    placeholder="Nombre o descripción del producto (ej. Playera algodón cuello redondo negra)"
                    className="w-full px-4 py-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 resize-none"
                  />
                  {descAutoFilledFromCatalog && descripcion.trim() && (
                    <p className="text-[11px] font-medium text-emerald-700">
                      Descripción cargada automáticamente desde la plantilla de SKUs.
                    </p>
                  )}
                </div>

                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/90 space-y-3">
                  <label htmlFor="loc-cantidad" className="text-sm font-semibold text-slate-800 block">
                    Cantidad inicial (pzs) *
                  </label>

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
                        if (!isEditing || (isFillingEmpty && !saldoTouchedInEdit)) {
                          setSaldoActual(val);
                        }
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

                  {showError('cantidadInicial') && (
                    <p className="text-xs font-medium text-rose-600">
                      {effectiveErrors.cantidadInicial}
                    </p>
                  )}

                  {isEditing && !isFillingEmpty && (
                    <div className="pt-3 border-t border-slate-200 space-y-1.5">
                      <div className="flex items-center justify-between gap-4">
                        <label htmlFor="loc-saldo-edit" className="text-xs font-semibold text-slate-700">
                          Saldo actual (pzs)
                        </label>
                        <input
                          id="loc-saldo-edit"
                          type="number"
                          min={0}
                          max={BLUEPRINT_LIMITS.CANTIDAD_MAX}
                          value={saldoActual}
                          onChange={(e) => {
                            const parsed = parseInt(e.target.value, 10);
                            setSaldoTouchedInEdit(true);
                            setSaldoActual(Number.isNaN(parsed) ? 0 : parsed);
                          }}
                          className="w-28 min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-right font-mono text-sm font-bold text-slate-900 tabular-nums"
                        />
                      </div>
                      <p className="text-xs text-slate-500">
                        Para registrar un cambio con motivo, usa Ajuste dentro del marbete.
                      </p>
                      {saldoActual > cantidadInicial && (
                        <p className="text-xs font-medium text-amber-700">
                          El saldo ({saldoActual}) supera la cantidad inicial ({cantidadInicial}).
                        </p>
                      )}
                    </div>
                  )}
                </div>
              </div>

              {/* Datos opcionales */}
              <div className="space-y-4 pt-3 border-t border-slate-100">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-500">
                  Opcionales (si aplica)
                </h3>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label htmlFor="loc-lote" className="text-sm font-semibold text-slate-800">
                      Lote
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
                      placeholder="Ej. LOT-2026-11"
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

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label htmlFor="loc-caducidad" className="text-sm font-semibold text-slate-800">
                        Caducidad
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
                          Quitar
                        </button>
                      )}
                    </div>
                    <input
                      id="loc-caducidad"
                      type="text"
                      inputMode="numeric"
                      maxLength={7}
                      autoComplete="off"
                      placeholder="MM/AAAA"
                      value={caducidad}
                      onBlur={() => setTouched((prev) => ({ ...prev, caducidad: true }))}
                      onChange={(e) => {
                        setCaducidad(formatCaducidadInputMask(e.target.value));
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
                    ) : caducidadStatus && caducidadStatus.status !== 'ok' ? (
                      <p
                        className={`text-xs font-medium ${
                          caducidadStatus.status === 'expired' ? 'text-rose-700' : 'text-amber-700'
                        }`}
                      >
                        {caducidadStatus.label}
                      </p>
                    ) : null}
                  </div>
                </div>

                <div className="space-y-1.5">
                  <span className="text-sm font-semibold text-slate-800 block">
                    Talla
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
                      placeholder="Ej. 28, XL, 500ml"
                      className="mt-2 w-full min-h-[44px] px-4 rounded-xl border border-slate-300 text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  )}
                  {showError('talla') && (
                    <p className="text-xs font-medium text-rose-600">{effectiveErrors.talla}</p>
                  )}
                </div>
              </div>

              {submittedOnce && errorCount > 0 && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>Revisa los campos marcados arriba antes de guardar.</span>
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
                    : isFillingEmpty
                      ? 'Guardar información'
                      : isEditing
                        ? 'Guardar cambios'
                        : isAddingToPresetLocation
                          ? 'Agregar SKU al localizador'
                          : 'Crear localizador'}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
