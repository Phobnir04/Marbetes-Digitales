import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  AlertTriangle,
  CheckCircle2,
  Info,
  Layers,
  Loader2,
  PackagePlus,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import {
  RACK_LETTERS,
  type AssignResponsibleRangeInput,
  type AssignResponsibleRangeResult,
  type AssignSkuRangeInput,
  type AssignSkuRangeResult,
  type CreateLocatorRangeInput,
  type CreateLocatorRangeResult,
  type DeleteLocatorRangeInput,
  type DeleteLocatorRangeResult,
  type Locator,
  type RackLetter,
} from '../types/warehouse';
import {
  formatCaducidadInputMask,
  normalizeCaducidadMonthYear,
} from '../utils/expiration';
import { lookupSkuDescription } from '../utils/skuDescriptionCatalog';
import {
  BLUEPRINT_LIMITS,
  buildUbicacionRange,
  extractBayNumber,
  formatUbicacionCode,
  isLocatorEmpty,
  isValidCalendarDate,
  normalizeSku,
  RACK_FIXED_ROW,
  SKU_REGEX,
  TOTAL_BAYS_PER_RACK,
} from '../utils/validation';

export type RangeModalMode = 'create' | 'assign_sku' | 'assign_responsible' | 'delete';

interface RangeLocatorModalProps {
  open: boolean;
  defaultRack?: RackLetter;
  defaultMode?: RangeModalMode;
  canDeleteRange?: boolean;
  existingLocators: Locator[];
  teamNames: string[];
  loadingRack?: boolean;
  rackCountsOverride?: Partial<Record<RackLetter, number>>;
  onRackSelected?: (rack: RackLetter) => void;
  onClose: () => void;
  onCreateRange: (input: CreateLocatorRangeInput) => Promise<CreateLocatorRangeResult>;
  onAssignSkuRange?: (input: AssignSkuRangeInput) => Promise<AssignSkuRangeResult>;
  onAssignResponsibleRange?: (
    input: AssignResponsibleRangeInput
  ) => Promise<AssignResponsibleRangeResult>;
  onDeleteRange?: (input: DeleteLocatorRangeInput) => Promise<DeleteLocatorRangeResult>;
}

const STANDARD_TALLAS = ['CH', 'M', 'G', 'XG', 'Única'] as const;
const TALLA_OPTIONS = ['No aplica', ...STANDARD_TALLAS, 'Otro'] as const;

export function RangeLocatorModal({
  open,
  defaultRack = 'A',
  defaultMode = 'create',
  canDeleteRange = false,
  existingLocators,
  teamNames,
  loadingRack = false,
  rackCountsOverride,
  onRackSelected,
  onClose,
  onCreateRange,
  onAssignSkuRange,
  onAssignResponsibleRange,
  onDeleteRange,
}: RangeLocatorModalProps) {
  const [mode, setMode] = useState<RangeModalMode>(defaultMode);
  const [rack, setRack] = useState<RackLetter>(defaultRack);
  const [startBay, setStartBay] = useState(1);
  const [endBay, setEndBay] = useState(TOTAL_BAYS_PER_RACK);

  // Campos comunes / Crear vacíos / Responsable
  const [responsableFijo, setResponsableFijo] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [createMissingForResp, setCreateMissingForResp] = useState(false);

  // Campos Asignar SKU
  const [sku, setSku] = useState('');
  const [cantidadInicial, setCantidadInicial] = useState<string>('24');
  const [lote, setLote] = useState('');
  const [caducidad, setCaducidad] = useState('');
  const [tallaOption, setTallaOption] = useState<string>('No aplica');
  const [customTalla, setCustomTalla] = useState('');
  const [allowMultiSku, setAllowMultiSku] = useState(false);

  // Confirmación de borrado por rango
  const [confirmDeleteChecked, setConfirmDeleteChecked] = useState(false);

  const [showRespSuggestions, setShowRespSuggestions] = useState(false);
  const [saving, setSaving] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const wasOpenRef = useRef(false);
  const lastAutoDescRef = useRef('');
  const onRackSelectedRef = useRef(onRackSelected);
  onRackSelectedRef.current = onRackSelected;

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    const initialMode: RangeModalMode =
      defaultMode === 'delete' && !canDeleteRange ? 'create' : defaultMode;

    setMode(initialMode);
    setRack(defaultRack);
    onRackSelectedRef.current?.(defaultRack);
    setStartBay(1);
    setEndBay(TOTAL_BAYS_PER_RACK);
    setResponsableFijo('');
    setDescripcion('');
    setCreateMissingForResp(false);
    setSku('');
    setCantidadInicial('24');
    setLote('');
    setCaducidad('');
    setTallaOption('No aplica');
    setCustomTalla('');
    setAllowMultiSku(false);
    setConfirmDeleteChecked(false);
    setServerError(null);
  }, [open, defaultRack, defaultMode, canDeleteRange]);

  useEffect(() => {
    setConfirmDeleteChecked(false);
    setServerError(null);
  }, [mode, rack, startBay, endBay]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, saving, onClose]);

  const locatorsByUbicacion = useMemo(() => {
    const map = new Map<string, Locator[]>();
    for (const loc of existingLocators) {
      const list = map.get(loc.ubicacion);
      if (list) list.push(loc);
      else map.set(loc.ubicacion, [loc]);
    }
    return map;
  }, [existingLocators]);

  const occupiedSet = useMemo(
    () => new Set(locatorsByUbicacion.keys()),
    [locatorsByUbicacion]
  );

  const rackOccupiedCount = useMemo(() => {
    const map = new Map<RackLetter, number>();
    for (const r of RACK_LETTERS) map.set(r, 0);
    const seen = new Set<string>();
    for (const loc of existingLocators) {
      if (seen.has(loc.ubicacion)) continue;
      seen.add(loc.ubicacion);
      map.set(loc.rack, (map.get(loc.rack) ?? 0) + 1);
    }
    for (const r of RACK_LETTERS) {
      const localCount = map.get(r) ?? 0;
      if (localCount === 0 && rackCountsOverride?.[r] !== undefined) {
        map.set(r, rackCountsOverride[r] ?? 0);
      }
    }
    return map;
  }, [existingLocators, rackCountsOverride]);

  const allCodesInRange = useMemo(() => {
    if (startBay > endBay) return [];
    return buildUbicacionRange(rack, startBay, endBay);
  }, [rack, startBay, endBay]);

  // Previsualización: Crear vacíos
  const createPreview = useMemo(() => {
    if (startBay > endBay) {
      return {
        valid: false,
        allCodes: [] as string[],
        toCreate: [] as string[],
        alreadyExisting: [] as string[],
      };
    }
    const toCreate: string[] = [];
    const alreadyExisting: string[] = [];
    for (const code of allCodesInRange) {
      if (occupiedSet.has(code)) alreadyExisting.push(code);
      else toCreate.push(code);
    }
    return {
      valid: true,
      allCodes: allCodesInRange,
      toCreate,
      alreadyExisting,
    };
  }, [startBay, endBay, allCodesInRange, occupiedSet]);

  // Previsualización: Asignar responsable
  const respPreview = useMemo(() => {
    let existingRowsCount = 0;
    let existingUbicacionesCount = 0;
    const missingCodes: string[] = [];

    for (const code of allCodesInRange) {
      const items = locatorsByUbicacion.get(code);
      if (items && items.length > 0) {
        existingUbicacionesCount += 1;
        existingRowsCount += items.length;
      } else {
        missingCodes.push(code);
      }
    }

    const actionableCount =
      existingRowsCount + (createMissingForResp ? missingCodes.length : 0);

    return {
      existingRowsCount,
      existingUbicacionesCount,
      missingCodes,
      actionableCount,
    };
  }, [allCodesInRange, locatorsByUbicacion, createMissingForResp]);

  // Previsualización: Asignar SKU
  const normalizedInputSku = normalizeSku(sku);
  const skuPreview = useMemo(() => {
    const toCreateNew: string[] = [];
    const toFillEmpty: string[] = [];
    const toAddMultiSku: string[] = [];
    const skippedSameSku: string[] = [];
    const skippedOccupied: string[] = [];
    let needsResponsable = false;

    for (const code of allCodesInRange) {
      const items = locatorsByUbicacion.get(code) ?? [];
      if (items.length === 0) {
        toCreateNew.push(code);
        needsResponsable = true;
        continue;
      }

      const emptyItem = items.find((l) => isLocatorEmpty(l));
      if (emptyItem) {
        toFillEmpty.push(code);
        if (!emptyItem.responsableFijo.trim()) {
          needsResponsable = true;
        }
        continue;
      }

      if (
        normalizedInputSku &&
        items.some((l) => normalizeSku(l.sku) === normalizedInputSku)
      ) {
        skippedSameSku.push(code);
        continue;
      }

      if (allowMultiSku) {
        toAddMultiSku.push(code);
        if (!items[0]?.responsableFijo.trim()) {
          needsResponsable = true;
        }
      } else {
        skippedOccupied.push(code);
      }
    }

    const actionableCount =
      toCreateNew.length + toFillEmpty.length + toAddMultiSku.length;

    return {
      toCreateNew,
      toFillEmpty,
      toAddMultiSku,
      skippedSameSku,
      skippedOccupied,
      needsResponsable,
      actionableCount,
    };
  }, [allCodesInRange, locatorsByUbicacion, normalizedInputSku, allowMultiSku]);

  // Previsualización: Borrar rango
  const deletePreview = useMemo(() => {
    const rowsInRange: Locator[] = [];
    let uniqueLocationsCount = 0;
    let totalPieces = 0;
    let withStockCount = 0;

    for (const code of allCodesInRange) {
      const items = locatorsByUbicacion.get(code);
      if (!items || items.length === 0) continue;
      uniqueLocationsCount += 1;
      for (const loc of items) {
        rowsInRange.push(loc);
        if (loc.saldoActual > 0) {
          withStockCount += 1;
          totalPieces += loc.saldoActual;
        }
      }
    }

    return {
      rowsInRange,
      totalRows: rowsInRange.length,
      uniqueLocationsCount,
      withStockCount,
      totalPieces,
    };
  }, [allCodesInRange, locatorsByUbicacion]);

  const responsableSuggestions = useMemo(() => {
    const set = new Set<string>(teamNames);
    existingLocators.forEach((l) => {
      if (l.responsableFijo.trim()) set.add(l.responsableFijo);
    });
    const q = responsableFijo.trim().toLowerCase();
    return Array.from(set)
      .filter((name) => name.trim().length > 0 && (!q || name.toLowerCase().includes(q)))
      .slice(0, 6);
  }, [teamNames, existingLocators, responsableFijo]);

  const handleSelectNextFreeRange = () => {
    let firstFree: number | null = null;
    for (let b = 1; b <= TOTAL_BAYS_PER_RACK; b += 1) {
      if (!occupiedSet.has(formatUbicacionCode(rack, b))) {
        firstFree = b;
        break;
      }
    }
    if (firstFree === null) return;
    setStartBay(firstFree);
    setEndBay(TOTAL_BAYS_PER_RACK);
  };

  const handleSelectOccupiedSpan = () => {
    const bays = existingLocators
      .filter((l) => l.rack === rack)
      .map((l) => extractBayNumber(l.ubicacion))
      .filter((b) => b >= 1 && b <= TOTAL_BAYS_PER_RACK);
    if (bays.length === 0) return;
    setStartBay(Math.min(...bays));
    setEndBay(Math.max(...bays));
  };

  const handleSelectEmptySpan = () => {
    const bays = existingLocators
      .filter((l) => l.rack === rack && isLocatorEmpty(l))
      .map((l) => extractBayNumber(l.ubicacion))
      .filter((b) => b >= 1 && b <= TOTAL_BAYS_PER_RACK);
    if (bays.length === 0) return;
    setStartBay(Math.min(...bays));
    setEndBay(Math.max(...bays));
  };

  const resolvedTalla =
    tallaOption === 'No aplica'
      ? ''
      : tallaOption === 'Otro'
        ? customTalla.trim()
        : tallaOption;

  const isSubmitDisabled = useMemo(() => {
    if (saving || startBay > endBay) return true;
    if (mode === 'create') {
      return !createPreview.valid || createPreview.toCreate.length === 0;
    }
    if (mode === 'assign_responsible') {
      return respPreview.actionableCount === 0 || responsableFijo.trim().length < 2;
    }
    if (mode === 'assign_sku') {
      return skuPreview.actionableCount === 0 || !normalizedInputSku;
    }
    if (mode === 'delete') {
      return deletePreview.totalRows === 0 || !confirmDeleteChecked;
    }
    return false;
  }, [
    saving,
    startBay,
    endBay,
    mode,
    createPreview.valid,
    createPreview.toCreate.length,
    respPreview.actionableCount,
    responsableFijo,
    skuPreview.actionableCount,
    normalizedInputSku,
    deletePreview.totalRows,
    confirmDeleteChecked,
  ]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setServerError(null);

    if (startBay > endBay) {
      setServerError('La columna inicial debe ser menor o igual a la columna final.');
      return;
    }

    setSaving(true);
    try {
      if (mode === 'create') {
        if (createPreview.toCreate.length === 0) {
          setServerError('Todas las ubicaciones de ese rango ya existen.');
          setSaving(false);
          return;
        }
        await onCreateRange({
          rack,
          startBay,
          endBay,
          responsableFijo: responsableFijo.trim(),
          descripcion: descripcion.trim(),
        });
        onClose();
        return;
      }

      if (mode === 'assign_responsible') {
        if (!onAssignResponsibleRange) {
          setServerError('Operación no disponible.');
          setSaving(false);
          return;
        }
        const cleanResp = responsableFijo.trim();
        if (cleanResp.length < BLUEPRINT_LIMITS.RESPONSABLE_MIN) {
          setServerError(
            `El responsable fijo debe tener al menos ${BLUEPRINT_LIMITS.RESPONSABLE_MIN} caracteres.`
          );
          setSaving(false);
          return;
        }
        if (respPreview.actionableCount === 0) {
          setServerError('No hay ubicaciones disponibles en ese rango para asignar.');
          setSaving(false);
          return;
        }
        await onAssignResponsibleRange({
          rack,
          startBay,
          endBay,
          responsableFijo: cleanResp,
          createMissing: createMissingForResp,
        });
        onClose();
        return;
      }

      if (mode === 'assign_sku') {
        if (!onAssignSkuRange) {
          setServerError('Operación no disponible.');
          setSaving(false);
          return;
        }
        if (
          normalizedInputSku.length < BLUEPRINT_LIMITS.SKU_MIN ||
          normalizedInputSku.length > BLUEPRINT_LIMITS.SKU_MAX ||
          !SKU_REGEX.test(normalizedInputSku)
        ) {
          setServerError('Ingresa un SKU válido (2–40 caracteres, sin espacios).');
          setSaving(false);
          return;
        }
        const cleanQty = cantidadInicial.trim();
        const qty = /^\d+$/.test(cleanQty) ? Number(cleanQty) : NaN;
        if (
          !Number.isSafeInteger(qty) ||
          qty < BLUEPRINT_LIMITS.CANTIDAD_MIN ||
          qty > BLUEPRINT_LIMITS.CANTIDAD_MAX
        ) {
          setServerError('Ingresa una cantidad inicial entera mayor o igual a 1 (sin decimales).');
          setSaving(false);
          return;
        }
        const normalizedCad = normalizeCaducidadMonthYear(caducidad.trim());
        if (normalizedCad && !isValidCalendarDate(normalizedCad)) {
          setServerError('Usa formato MM/AAAA (ej. 09/2030).');
          setSaving(false);
          return;
        }
        const cleanResp = responsableFijo.trim();
        if (skuPreview.needsResponsable && cleanResp.length < BLUEPRINT_LIMITS.RESPONSABLE_MIN) {
          setServerError(
            'Ingresa el responsable fijo (obligatorio para ubicaciones nuevas o sin asignar).'
          );
          setSaving(false);
          return;
        }
        if (cleanResp.length > 0 && cleanResp.length < BLUEPRINT_LIMITS.RESPONSABLE_MIN) {
          setServerError(
            `El responsable fijo debe tener al menos ${BLUEPRINT_LIMITS.RESPONSABLE_MIN} caracteres.`
          );
          setSaving(false);
          return;
        }
        if (skuPreview.actionableCount === 0) {
          setServerError('No hay ubicaciones elegibles en este rango para asignar el SKU.');
          setSaving(false);
          return;
        }
        await onAssignSkuRange({
          rack,
          startBay,
          endBay,
          sku: normalizedInputSku,
          cantidadInicial: qty,
          lote: lote.trim(),
          caducidad: normalizedCad,
          talla: resolvedTalla,
          responsableFijo: cleanResp,
          descripcion: descripcion.trim(),
          allowMultiSku,
        });
        onClose();
        return;
      }

      if (mode === 'delete') {
        if (!canDeleteRange || !onDeleteRange) {
          setServerError('No tienes permisos para eliminar localizadores por rango.');
          setSaving(false);
          return;
        }
        if (deletePreview.totalRows === 0) {
          setServerError('No existen localizadores en el rango seleccionado.');
          setSaving(false);
          return;
        }
        if (!confirmDeleteChecked) {
          setServerError('Marca la casilla de confirmación antes de borrar.');
          setSaving(false);
          return;
        }
        await onDeleteRange({
          rack,
          startBay,
          endBay,
        });
        onClose();
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setServerError(msg || 'No se pudo completar la operación por rango.');
    } finally {
      setSaving(false);
    }
  };

  const fromCode = formatUbicacionCode(rack, startBay);
  const toCode = formatUbicacionCode(rack, endBay);

  const headerMeta: Record<
    RangeModalMode,
    { title: string; subtitle: string; iconBg: string; icon: typeof Layers }
  > = {
    create: {
      title: 'Crear vacíos por rango',
      subtitle: 'Genera ubicaciones vacías para llenar después',
      iconBg: 'bg-blue-50 text-blue-700',
      icon: Layers,
    },
    assign_sku: {
      title: 'Asignar SKU por rango',
      subtitle: 'Carga el mismo SKU en múltiples columnas del rack',
      iconBg: 'bg-blue-50 text-blue-700',
      icon: PackagePlus,
    },
    assign_responsible: {
      title: 'Asignar responsable por rango',
      subtitle: 'Actualiza el responsable fijo en bloque',
      iconBg: 'bg-blue-50 text-blue-700',
      icon: UserCheck,
    },
    delete: {
      title: 'Borrar por rango',
      subtitle: 'Elimina localizadores dentro del rango seleccionado',
      iconBg: 'bg-rose-50 text-rose-700',
      icon: Trash2,
    },
  };

  const currentHeader = headerMeta[mode];
  const HeaderIcon = currentHeader.icon;

  const modeTabs: { id: RangeModalMode; label: string }[] = [
    { id: 'create', label: 'Vacíos' },
    { id: 'assign_sku', label: 'Asignar SKU' },
    { id: 'assign_responsible', label: 'Responsable' },
    ...(canDeleteRange ? [{ id: 'delete' as const, label: 'Borrar' }] : []),
  ];

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={() => {
              if (!saving) onClose();
            }}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.6 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="range-modal-title"
            className="relative z-10 w-full sm:max-w-xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-5 sm:px-7 pt-4 pb-3 border-b border-slate-200/80 glass-surface space-y-3 shrink-0">
              <div className="flex items-center justify-between gap-4">
                <div className="flex items-center gap-3 min-w-0">
                  <div
                    className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${currentHeader.iconBg}`}
                  >
                    <HeaderIcon className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <h2
                      id="range-modal-title"
                      className="text-lg sm:text-xl font-bold text-slate-900 leading-snug break-words"
                    >
                      {currentHeader.title}
                    </h2>
                    <p className="text-xs text-slate-500 leading-snug break-words">
                      {currentHeader.subtitle}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  aria-label="Cerrar"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* Pestañas de operación */}
              <div
                role="tablist"
                aria-label="Tipo de operación por rango"
                className={`grid gap-1 p-1 rounded-xl bg-slate-100 ${
                  modeTabs.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
                }`}
              >
                {modeTabs.map((tab) => {
                  const active = mode === tab.id;
                  const isDeleteTab = tab.id === 'delete';
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      disabled={saving}
                      onClick={() => setMode(tab.id)}
                      className={`min-h-[38px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        active
                          ? isDeleteTab
                            ? 'bg-rose-600 text-white shadow-sm'
                            : 'bg-white text-slate-900 shadow-sm'
                          : isDeleteTab
                            ? 'text-rose-700 hover:bg-rose-50'
                            : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <form
              onSubmit={handleSubmit}
              className="flex-1 overflow-y-auto px-5 sm:px-7 py-5 space-y-5"
            >
              {serverError && (
                <div
                  role="alert"
                  className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-sm font-medium flex items-center gap-2.5"
                >
                  <AlertCircle className="w-5 h-5 shrink-0 text-rose-600" />
                  <span>{serverError}</span>
                </div>
              )}

              {/* 1. Letra del Rack */}
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    1. Letra del rack *
                  </span>
                  <span className="text-xs font-mono text-slate-500 tabular-nums">
                    Rack {rack}: {rackOccupiedCount.get(rack) ?? 0} / {TOTAL_BAYS_PER_RACK}{' '}
                    ubicaciones
                  </span>
                </div>

                <div className="grid grid-cols-6 sm:grid-cols-12 gap-1.5">
                  {RACK_LETTERS.map((letter) => {
                    const active = rack === letter;
                    return (
                      <button
                        key={letter}
                        type="button"
                        onClick={() => {
                          setRack(letter);
                          onRackSelectedRef.current?.(letter);
                        }}
                        className={`min-h-[44px] rounded-xl font-mono text-sm font-bold border transition-colors cursor-pointer ${
                          active
                            ? mode === 'delete'
                              ? 'bg-rose-600 text-white border-rose-600 shadow-sm'
                              : 'bg-blue-700 text-white border-blue-700 shadow-sm'
                            : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                        }`}
                      >
                        {letter}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* 2. Rango de columnas */}
              <div className="space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-sm font-semibold text-slate-800">
                    2. Rango de columnas (01–{TOTAL_BAYS_PER_RACK}, fila {RACK_FIXED_ROW}) *
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setStartBay(1);
                        setEndBay(TOTAL_BAYS_PER_RACK);
                      }}
                      className="text-xs font-semibold text-blue-700 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      01–{TOTAL_BAYS_PER_RACK}
                    </button>
                    <span className="text-slate-300" aria-hidden="true">
                      ·
                    </span>
                    {mode === 'create' ? (
                      <button
                        type="button"
                        onClick={handleSelectNextFreeRange}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Desde primera libre
                      </button>
                    ) : mode === 'assign_sku' ? (
                      <button
                        type="button"
                        onClick={handleSelectEmptySpan}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Rango con vacías
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={handleSelectOccupiedSpan}
                        className="text-xs font-semibold text-slate-600 hover:text-slate-900 underline whitespace-nowrap shrink-0 cursor-pointer"
                      >
                        Rango existente
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label htmlFor="range-start" className="text-xs font-semibold text-slate-600">
                      Desde
                    </label>
                    <select
                      id="range-start"
                      value={startBay}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setStartBay(val);
                        if (val > endBay) setEndBay(val);
                      }}
                      className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
                    >
                      {Array.from({ length: TOTAL_BAYS_PER_RACK }, (_, i) => {
                        const b = i + 1;
                        return (
                          <option key={b} value={b}>
                            {formatUbicacionCode(rack, b)}
                          </option>
                        );
                      })}
                    </select>
                  </div>

                  <div className="space-y-1">
                    <label htmlFor="range-end" className="text-xs font-semibold text-slate-600">
                      Hasta
                    </label>
                    <select
                      id="range-end"
                      value={endBay}
                      onChange={(e) => {
                        const val = Number(e.target.value);
                        setEndBay(val);
                        if (val < startBay) setStartBay(val);
                      }}
                      className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
                    >
                      {Array.from({ length: TOTAL_BAYS_PER_RACK }, (_, i) => {
                        const b = i + 1;
                        return (
                          <option key={b} value={b} disabled={b < startBay}>
                            {formatUbicacionCode(rack, b)}
                          </option>
                        );
                      })}
                    </select>
                  </div>
                </div>
              </div>

              {/* Resumen del rango según modo */}
              <div
                className={`p-4 rounded-2xl border space-y-2 ${
                  mode === 'delete'
                    ? deletePreview.totalRows > 0
                      ? 'bg-rose-50 border-rose-200 text-rose-950'
                      : 'bg-slate-50 border-slate-200 text-slate-700'
                    : 'bg-slate-50 border-slate-200 text-slate-800'
                }`}
              >
                <div className="flex items-center justify-between gap-3">
                  <div className="font-mono text-base sm:text-lg font-bold text-slate-900 tabular-nums">
                    {fromCode} → {toCode}
                  </div>
                  <span className="font-mono text-xs font-semibold text-slate-500 tabular-nums">
                    {allCodesInRange.length} en rango
                  </span>
                </div>

                {loadingRack && (
                  <p className="text-xs text-blue-700 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Sincronizando ubicaciones de Rack {rack}...</span>
                  </p>
                )}

                {mode === 'create' && (
                  <>
                    {createPreview.toCreate.length > 0 ? (
                      <p className="text-xs sm:text-sm font-medium text-emerald-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          Se crearán{' '}
                          <strong className="font-mono tabular-nums">
                            {createPreview.toCreate.length}
                          </strong>{' '}
                          {createPreview.toCreate.length === 1
                            ? 'ubicación vacía'
                            : 'ubicaciones vacías'}
                          .
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs sm:text-sm font-medium text-amber-900 flex items-start gap-2">
                        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>Todas las ubicaciones de este rango ya están creadas.</span>
                      </p>
                    )}

                    {createPreview.alreadyExisting.length > 0 &&
                      createPreview.toCreate.length > 0 && (
                        <p className="text-xs text-slate-600">
                          Se omitirán {createPreview.alreadyExisting.length} que ya existen (
                          <span className="font-mono">
                            {createPreview.alreadyExisting.slice(0, 4).join(', ')}
                            {createPreview.alreadyExisting.length > 4
                              ? ` +${createPreview.alreadyExisting.length - 4}`
                              : ''}
                          </span>
                          ).
                        </p>
                      )}
                  </>
                )}

                {mode === 'assign_responsible' && (
                  <>
                    {respPreview.actionableCount > 0 ? (
                      <p className="text-xs sm:text-sm font-medium text-slate-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-blue-700 shrink-0 mt-0.5" />
                        <span>
                          Se actualizarán{' '}
                          <strong className="font-mono tabular-nums">
                            {respPreview.existingRowsCount}
                          </strong>{' '}
                          registros en{' '}
                          <strong className="font-mono tabular-nums">
                            {respPreview.existingUbicacionesCount}
                          </strong>{' '}
                          ubicaciones
                          {createMissingForResp && respPreview.missingCodes.length > 0
                            ? ` y se crearán ${respPreview.missingCodes.length} vacías nuevas`
                            : ''}
                          .
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs sm:text-sm font-medium text-amber-900 flex items-start gap-2">
                        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          No hay ubicaciones creadas en este rango. Activa la opción inferior para
                          crearlas.
                        </span>
                      </p>
                    )}

                    {!createMissingForResp &&
                      respPreview.missingCodes.length > 0 &&
                      respPreview.existingRowsCount > 0 && (
                        <p className="text-xs text-slate-600">
                          Se omitirán {respPreview.missingCodes.length} columnas aún no creadas.
                        </p>
                      )}
                  </>
                )}

                {mode === 'assign_sku' && (
                  <>
                    {skuPreview.actionableCount > 0 ? (
                      <p className="text-xs sm:text-sm font-medium text-emerald-800 flex items-start gap-2">
                        <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                        <span>
                          Impacto estimado:{' '}
                          <strong className="font-mono tabular-nums">
                            {skuPreview.actionableCount}
                          </strong>{' '}
                          {skuPreview.actionableCount === 1 ? 'ubicación' : 'ubicaciones'} (
                          {[
                            skuPreview.toFillEmpty.length > 0
                              ? `${skuPreview.toFillEmpty.length} vacías por llenar`
                              : null,
                            skuPreview.toCreateNew.length > 0
                              ? `${skuPreview.toCreateNew.length} nuevas por crear`
                              : null,
                            skuPreview.toAddMultiSku.length > 0
                              ? `${skuPreview.toAddMultiSku.length} como multi-SKU`
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                          ).
                        </span>
                      </p>
                    ) : (
                      <p className="text-xs sm:text-sm font-medium text-amber-900 flex items-start gap-2">
                        <Info className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                        <span>
                          Todas las ubicaciones del rango ya están ocupadas o tienen ese mismo SKU.
                        </span>
                      </p>
                    )}

                    {(skuPreview.skippedOccupied.length > 0 ||
                      skuPreview.skippedSameSku.length > 0) && (
                      <p className="text-xs text-slate-600">
                        {[
                          skuPreview.skippedSameSku.length > 0
                            ? `${skuPreview.skippedSameSku.length} omitidas (ya tienen este SKU)`
                            : null,
                          skuPreview.skippedOccupied.length > 0
                            ? `${skuPreview.skippedOccupied.length} omitidas por estar ocupadas`
                            : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                        .
                      </p>
                    )}
                  </>
                )}

                {mode === 'delete' && (
                  <>
                    {deletePreview.totalRows > 0 ? (
                      <div className="space-y-1">
                        <p className="text-xs sm:text-sm font-semibold text-rose-900 flex items-start gap-2">
                          <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          <span>
                            Se eliminarán permanentemente{' '}
                            <strong className="font-mono tabular-nums">
                              {deletePreview.totalRows}
                            </strong>{' '}
                            {deletePreview.totalRows === 1 ? 'registro' : 'registros'} en{' '}
                            <strong className="font-mono tabular-nums">
                              {deletePreview.uniqueLocationsCount}
                            </strong>{' '}
                            {deletePreview.uniqueLocationsCount === 1
                              ? 'ubicación'
                              : 'ubicaciones'}
                            .
                          </span>
                        </p>
                        {deletePreview.totalPieces > 0 && (
                          <p className="text-xs font-semibold text-rose-800 pl-6 tabular-nums">
                            Atención: hay {deletePreview.withStockCount}{' '}
                            {deletePreview.withStockCount === 1 ? 'localizador' : 'localizadores'}{' '}
                            con saldo activo ({deletePreview.totalPieces} pzs en total).
                          </p>
                        )}
                      </div>
                    ) : (
                      <p className="text-xs sm:text-sm font-medium text-slate-600 flex items-start gap-2">
                        <Info className="w-4 h-4 text-slate-500 shrink-0 mt-0.5" />
                        <span>No hay localizadores registrados en este rango.</span>
                      </p>
                    )}
                  </>
                )}
              </div>

              {/* 3. Campos específicos según modo */}
              {mode === 'create' && (
                <div className="space-y-3 pt-3 border-t border-slate-100">
                  <p className="text-xs font-semibold text-slate-500">
                    Opcional (puedes dejarlo vacío y llenarlo después)
                  </p>

                  <div className="space-y-1.5 relative">
                    <label htmlFor="range-resp" className="text-sm font-semibold text-slate-800">
                      Responsable asignado (opcional)
                    </label>
                    <input
                      id="range-resp"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.RESPONSABLE_MAX}
                      value={responsableFijo}
                      onFocus={() => setShowRespSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowRespSuggestions(false), 160)}
                      onChange={(e) => setResponsableFijo(e.target.value)}
                      placeholder="Ej. Pablo Magaña (opcional)"
                      className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                    {showRespSuggestions && responsableSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-[74px] z-30 bg-white rounded-2xl border border-slate-200 shadow-lg p-1.5">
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
                  </div>

                  <div className="space-y-1.5">
                    <label htmlFor="range-desc" className="text-sm font-semibold text-slate-800">
                      Nota o zona (opcional)
                    </label>
                    <input
                      id="range-desc"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                      value={descripcion}
                      onChange={(e) => setDescripcion(e.target.value)}
                      placeholder="Ej. Zona de temporada"
                      className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>
                </div>
              )}

              {mode === 'assign_responsible' && (
                <div className="space-y-3.5 pt-3 border-t border-slate-100">
                  <div className="space-y-1.5 relative">
                    <label
                      htmlFor="range-resp-req"
                      className="text-sm font-semibold text-slate-800"
                    >
                      Responsable fijo *
                    </label>
                    <input
                      id="range-resp-req"
                      type="text"
                      required
                      maxLength={BLUEPRINT_LIMITS.RESPONSABLE_MAX}
                      value={responsableFijo}
                      onFocus={() => setShowRespSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowRespSuggestions(false), 160)}
                      onChange={(e) => setResponsableFijo(e.target.value)}
                      placeholder="Nombre completo del responsable"
                      className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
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
                  </div>

                  <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={createMissingForResp}
                      onChange={(e) => setCreateMissingForResp(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                    />
                    <span className="text-xs sm:text-sm text-slate-700 leading-snug">
                      Crear ubicaciones vacías automáticamente si alguna columna del rango no
                      existe aún.
                    </span>
                  </label>
                </div>
              )}

              {mode === 'assign_sku' && (
                <div className="space-y-4 pt-3 border-t border-slate-100">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="range-sku" className="text-sm font-semibold text-slate-800">
                        SKU *
                      </label>
                      <input
                        id="range-sku"
                        type="text"
                        required
                        maxLength={BLUEPRINT_LIMITS.SKU_MAX}
                        value={sku}
                        onChange={(e) => {
                          const nextSku = e.target.value.toUpperCase();
                          setSku(nextSku);
                          const catalogDesc = lookupSkuDescription(nextSku);
                          const canAutoReplace =
                            !descripcion.trim() || descripcion === lastAutoDescRef.current;
                          if (catalogDesc && canAutoReplace) {
                            setDescripcion(catalogDesc);
                            lastAutoDescRef.current = catalogDesc;
                          } else if (
                            !catalogDesc &&
                            descripcion === lastAutoDescRef.current &&
                            lastAutoDescRef.current !== ''
                          ) {
                            setDescripcion('');
                            lastAutoDescRef.current = '';
                          }
                        }}
                        placeholder="Ej. C0477-00"
                        className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="range-qty" className="text-sm font-semibold text-slate-800">
                        Cantidad inicial por ubicación *
                      </label>
                      <input
                        id="range-qty"
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={BLUEPRINT_LIMITS.CANTIDAD_MIN}
                        max={BLUEPRINT_LIMITS.CANTIDAD_MAX}
                        required
                        value={cantidadInicial}
                        onChange={(e) => setCantidadInicial(e.target.value)}
                        className="w-full min-h-[48px] px-4 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <label
                        htmlFor="range-sku-desc"
                        className="text-sm font-semibold text-slate-800"
                      >
                        Descripción del producto (opcional)
                      </label>
                      <span className="text-xs font-mono text-slate-400 tabular-nums">
                        {descripcion.length}/{BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                      </span>
                    </div>
                    <input
                      id="range-sku-desc"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                      value={descripcion}
                      onChange={(e) => setDescripcion(e.target.value)}
                      placeholder="Nombre o descripción del producto"
                      className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                  </div>

                  <div className="space-y-1.5 relative">
                    <label
                      htmlFor="range-sku-resp"
                      className="text-sm font-semibold text-slate-800"
                    >
                      Responsable fijo{' '}
                      {skuPreview.needsResponsable
                        ? '*'
                        : '(opcional — conserva el actual si ya tiene)'}
                    </label>
                    <input
                      id="range-sku-resp"
                      type="text"
                      maxLength={BLUEPRINT_LIMITS.RESPONSABLE_MAX}
                      value={responsableFijo}
                      onFocus={() => setShowRespSuggestions(true)}
                      onBlur={() => setTimeout(() => setShowRespSuggestions(false), 160)}
                      onChange={(e) => setResponsableFijo(e.target.value)}
                      placeholder="Nombre del responsable"
                      className="w-full min-h-[46px] px-4 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                    />
                    {showRespSuggestions && responsableSuggestions.length > 0 && (
                      <div className="absolute left-0 right-0 top-[74px] z-30 bg-white rounded-2xl border border-slate-200 shadow-lg p-1.5">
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
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="space-y-1.5">
                      <label htmlFor="range-lote" className="text-xs font-semibold text-slate-700">
                        Lote (opcional)
                      </label>
                      <input
                        id="range-lote"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.LOTE_MAX}
                        value={lote}
                        onChange={(e) => setLote(e.target.value)}
                        placeholder="Ej. L-2026"
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="range-talla" className="text-xs font-semibold text-slate-700">
                        Talla (opcional)
                      </label>
                      <select
                        id="range-talla"
                        value={tallaOption}
                        onChange={(e) => setTallaOption(e.target.value)}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 cursor-pointer"
                      >
                        {TALLA_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <label htmlFor="range-cad" className="text-xs font-semibold text-slate-700">
                        Caducidad (opcional)
                      </label>
                      <input
                        id="range-cad"
                        type="text"
                        inputMode="numeric"
                        maxLength={7}
                        autoComplete="off"
                        placeholder="MM/AAAA"
                        value={caducidad}
                        onChange={(e) => setCaducidad(formatCaducidadInputMask(e.target.value))}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  </div>

                  {tallaOption === 'Otro' && (
                    <div className="space-y-1.5">
                      <label
                        htmlFor="range-custom-talla"
                        className="text-xs font-semibold text-slate-700"
                      >
                        Especificar talla
                      </label>
                      <input
                        id="range-custom-talla"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.TALLA_MAX}
                        value={customTalla}
                        onChange={(e) => setCustomTalla(e.target.value)}
                        placeholder="Ej. 28, XL, 500 ml"
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                      />
                    </div>
                  )}

                  <label className="flex items-start gap-3 p-3 rounded-xl border border-slate-200 bg-slate-50/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={allowMultiSku}
                      onChange={(e) => setAllowMultiSku(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700 focus:ring-blue-600 cursor-pointer"
                    />
                    <span className="text-xs sm:text-sm text-slate-700 leading-snug">
                      Permitir multi-SKU (agregar también en ubicaciones ocupadas por otro SKU en
                      lugar de omitirlas).
                    </span>
                  </label>
                </div>
              )}

              {mode === 'delete' && deletePreview.totalRows > 0 && (
                <div className="pt-2">
                  <label className="flex items-start gap-3 p-3.5 rounded-2xl border border-rose-200 bg-rose-50/70 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={confirmDeleteChecked}
                      onChange={(e) => setConfirmDeleteChecked(e.target.checked)}
                      className="mt-0.5 w-4 h-4 rounded border-rose-300 text-rose-600 focus:ring-rose-500 cursor-pointer"
                    />
                    <span className="text-xs sm:text-sm font-semibold text-rose-900 leading-snug">
                      Confirmo que deseo eliminar permanentemente {deletePreview.totalRows}{' '}
                      {deletePreview.totalRows === 1 ? 'registro' : 'registros'} del rango{' '}
                      <span className="font-mono">
                        {fromCode} → {toCode}
                      </span>
                      .
                    </span>
                  </label>
                </div>
              )}

              <div className="sticky bottom-0 -mx-5 sm:-mx-7 px-5 sm:px-7 py-4 bg-white/95 backdrop-blur-md border-t border-slate-200 flex items-center gap-3">
                <button
                  type="button"
                  disabled={saving}
                  onClick={onClose}
                  className="min-h-[50px] px-5 rounded-xl bg-slate-100 hover:bg-slate-200 disabled:opacity-50 text-slate-700 font-semibold text-sm transition-colors cursor-pointer"
                >
                  Cancelar
                </button>
                <motion.button
                  type="submit"
                  disabled={isSubmitDisabled}
                  whileTap={{ scale: 0.97 }}
                  className={`flex-1 min-h-[50px] px-5 rounded-xl disabled:opacity-50 text-white font-semibold text-sm shadow-sm flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    mode === 'delete'
                      ? 'bg-rose-600 hover:bg-rose-700'
                      : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  {saving ? (
                    <>
                      <Loader2 className="w-4 h-4 animate-spin" />
                      <span>Procesando...</span>
                    </>
                  ) : mode === 'create' ? (
                    <span>
                      Crear {createPreview.toCreate.length}{' '}
                      {createPreview.toCreate.length === 1 ? 'localizador' : 'localizadores'}
                    </span>
                  ) : mode === 'assign_responsible' ? (
                    <span>
                      Asignar a {respPreview.actionableCount}{' '}
                      {respPreview.actionableCount === 1 ? 'registro' : 'registros'}
                    </span>
                  ) : mode === 'assign_sku' ? (
                    <span>
                      Asignar SKU a {skuPreview.actionableCount}{' '}
                      {skuPreview.actionableCount === 1 ? 'ubicación' : 'ubicaciones'}
                    </span>
                  ) : (
                    <span>
                      Eliminar {deletePreview.totalRows}{' '}
                      {deletePreview.totalRows === 1 ? 'localizador' : 'localizadores'}
                    </span>
                  )}
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
