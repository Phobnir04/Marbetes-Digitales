import { useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  PackageOpen,
  PackagePlus,
  RefreshCw,
  Repeat,
  X,
} from 'lucide-react';
import type {
  Locator,
  ZeroStockActionInput,
  ZeroStockActionType,
} from '../types/warehouse';
import {
  formatCaducidadDisplay,
  formatCaducidadInputMask,
  getExpirationStatus,
  normalizeCaducidadMonthYear,
} from '../utils/expiration';
import { lookupSkuDescription } from '../utils/skuDescriptionCatalog';
import {
  BLUEPRINT_LIMITS,
  isValidCalendarDate,
  normalizeSku,
  SKU_REGEX,
} from '../utils/validation';

interface ZeroStockActionModalProps {
  open: boolean;
  locator: Locator | null;
  siblingLocators: Locator[];
  justDepleted?: boolean;
  onClose: () => void;
  onSubmit: (input: ZeroStockActionInput) => Promise<void>;
}

const STANDARD_TALLAS = ['CH', 'M', 'G', 'XG', 'Única'] as const;
const TALLA_OPTIONS = ['No aplica', ...STANDARD_TALLAS, 'Otro'] as const;
const MOTIVO_MAX = 200;

interface StockDraft {
  cantidad: string;
  lote: string;
  caducidad: string;
  tallaOption: string;
  customTalla: string;
}

interface ReplaceDraft extends StockDraft {
  newSku: string;
  newDescripcion: string;
}

function resolveInitialTalla(rawTalla: string): { option: string; custom: string } {
  const cleaned = rawTalla.trim();
  if (!cleaned) return { option: 'No aplica', custom: '' };
  if ((STANDARD_TALLAS as readonly string[]).includes(cleaned)) {
    return { option: cleaned, custom: '' };
  }
  return { option: 'Otro', custom: cleaned };
}

function createEmptyRestockDraft(talla = ''): StockDraft {
  const resolved = resolveInitialTalla(talla);
  return {
    cantidad: '',
    lote: '',
    caducidad: '',
    tallaOption: resolved.option,
    customTalla: resolved.custom,
  };
}

function createEmptyReplaceDraft(): ReplaceDraft {
  return {
    newSku: '',
    newDescripcion: '',
    cantidad: '',
    lote: '',
    caducidad: '',
    tallaOption: 'No aplica',
    customTalla: '',
  };
}

export function ZeroStockActionModal({
  open,
  locator,
  siblingLocators,
  justDepleted = false,
  onClose,
  onSubmit,
}: ZeroStockActionModalProps) {
  const [action, setAction] = useState<ZeroStockActionType>('restock_same_sku');

  // Borradores independientes por pestaña para no perder captura al alternar opciones
  const [restockDraft, setRestockDraft] = useState<StockDraft>(() => createEmptyRestockDraft());
  const [replaceDraft, setReplaceDraft] = useState<ReplaceDraft>(() => createEmptyReplaceDraft());
  const [motivo, setMotivo] = useState('');

  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Evita reiniciar el formulario cuando llega una actualización en tiempo real del mismo localizador
  const initializedForIdRef = useRef<string | null>(null);
  const lastAutoDescRef = useRef('');

  useEffect(() => {
    if (!open || !locator) {
      initializedForIdRef.current = null;
      return;
    }
    if (initializedForIdRef.current === locator.id) {
      return;
    }
    initializedForIdRef.current = locator.id;
    setAction('restock_same_sku');
    setRestockDraft(createEmptyRestockDraft(locator.talla || ''));
    setReplaceDraft(createEmptyReplaceDraft());
    setMotivo('');
    setError(null);
    setSubmitting(false);
  }, [open, locator]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, submitting, onClose]);

  const activeDraft: StockDraft = action === 'replace_sku' ? replaceDraft : restockDraft;

  const updateActiveDraft = (patch: Partial<StockDraft>) => {
    if (action === 'replace_sku') {
      setReplaceDraft((prev) => ({ ...prev, ...patch }));
    } else {
      setRestockDraft((prev) => ({ ...prev, ...patch }));
    }
  };

  const handleSelectAction = (next: ZeroStockActionType) => {
    if (submitting) return;
    setAction(next);
    setError(null);
  };

  const prevBatchHasData = Boolean(locator?.lote?.trim() || locator?.caducidad?.trim());
  const prevExpiration = locator?.caducidad ? getExpirationStatus(locator.caducidad) : null;

  const handleReusePreviousBatch = () => {
    if (!locator) return;
    setRestockDraft((prev) => ({
      ...prev,
      lote: locator.lote || '',
      caducidad: formatCaducidadDisplay(locator.caducidad || ''),
    }));
    setError(null);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locator) return;
    setError(null);

    const cleanMotivo = motivo.trim();
    if (cleanMotivo.length > MOTIVO_MAX) {
      setError(`La nota o motivo debe tener máximo ${MOTIVO_MAX} caracteres.`);
      return;
    }

    if (action === 'clear_empty') {
      setSubmitting(true);
      try {
        await onSubmit({
          action: 'clear_empty',
          motivo: cleanMotivo,
        });
        onClose();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'No se pudo vaciar el localizador.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const draft = action === 'replace_sku' ? replaceDraft : restockDraft;
    const resolvedTalla =
      draft.tallaOption === 'No aplica'
        ? ''
        : draft.tallaOption === 'Otro'
          ? draft.customTalla.trim()
          : draft.tallaOption;

    const cleanQty = draft.cantidad.trim();
    const qtyNum = /^\d+$/.test(cleanQty) ? Number(cleanQty) : NaN;
    if (!Number.isSafeInteger(qtyNum) || qtyNum < 1 || qtyNum > BLUEPRINT_LIMITS.CANTIDAD_MAX) {
      setError('Ingresa una cantidad entera mayor o igual a 1 (sin decimales).');
      return;
    }

    if (draft.lote.trim().length > BLUEPRINT_LIMITS.LOTE_MAX) {
      setError(`El lote debe tener máximo ${BLUEPRINT_LIMITS.LOTE_MAX} caracteres.`);
      return;
    }

    const normalizedCad = normalizeCaducidadMonthYear(draft.caducidad.trim());
    if (normalizedCad && !isValidCalendarDate(normalizedCad)) {
      setError('Usa formato MM/AAAA para la caducidad (ej. 09/2030).');
      return;
    }

    if (resolvedTalla.length > BLUEPRINT_LIMITS.TALLA_MAX) {
      setError(`La talla debe tener máximo ${BLUEPRINT_LIMITS.TALLA_MAX} caracteres.`);
      return;
    }

    if (action === 'replace_sku') {
      const cleanSku = normalizeSku(replaceDraft.newSku);
      if (
        !cleanSku ||
        cleanSku.length < BLUEPRINT_LIMITS.SKU_MIN ||
        cleanSku.length > BLUEPRINT_LIMITS.SKU_MAX
      ) {
        setError(
          `El nuevo SKU debe tener entre ${BLUEPRINT_LIMITS.SKU_MIN} y ${BLUEPRINT_LIMITS.SKU_MAX} caracteres.`
        );
        return;
      }
      if (!SKU_REGEX.test(cleanSku)) {
        setError('El SKU solo permite letras, números y . _ - / sin espacios.');
        return;
      }
      if (cleanSku === normalizeSku(locator.sku)) {
        setError('Ese es el mismo SKU actual. Usa "Resurtir mismo SKU".');
        return;
      }
      const cleanDesc = replaceDraft.newDescripcion.trim();
      if (cleanDesc.length > BLUEPRINT_LIMITS.DESCRIPCION_MAX) {
        setError(`La descripción debe tener máximo ${BLUEPRINT_LIMITS.DESCRIPCION_MAX} caracteres.`);
        return;
      }
      const duplicateSibling = siblingLocators.find(
        (s) => s.id !== locator.id && normalizeSku(s.sku) === cleanSku
      );
      if (duplicateSibling) {
        setError(`El SKU ${cleanSku} ya existe en ${locator.ubicacion}.`);
        return;
      }

      setSubmitting(true);
      try {
        await onSubmit({
          action: 'replace_sku',
          sku: cleanSku,
          descripcion: cleanDesc,
          cantidad: qtyNum,
          lote: draft.lote.trim(),
          caducidad: normalizedCad,
          talla: resolvedTalla,
          motivo: cleanMotivo,
        });
        onClose();
      } catch (err) {
        setError(
          err instanceof Error ? err.message : 'No se pudo cambiar el SKU del localizador.'
        );
      } finally {
        setSubmitting(false);
      }
      return;
    }

    // restock_same_sku
    setSubmitting(true);
    try {
      await onSubmit({
        action: 'restock_same_sku',
        cantidad: qtyNum,
        lote: draft.lote.trim(),
        caducidad: normalizedCad,
        talla: resolvedTalla,
        motivo: cleanMotivo,
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'No se pudo registrar el resurtido.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AnimatePresence>
      {open && locator && (
        <div className="fixed inset-0 z-[75] flex items-end sm:items-center justify-center p-0 sm:p-4">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.16 }}
            onClick={() => {
              if (!submitting) onClose();
            }}
            className="fixed inset-0 bg-slate-950/65 backdrop-blur-sm"
          />

          <motion.div
            initial={{ opacity: 0, y: 24, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 24, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="zero-stock-modal-title"
            className="relative z-10 w-full sm:max-w-lg max-h-[92vh] overflow-y-auto bg-white rounded-t-3xl sm:rounded-3xl border border-slate-200 shadow-2xl p-5 sm:p-6 space-y-4"
          >
            {/* Header */}
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-1">
                <span className="text-[11px] font-bold uppercase tracking-wide text-amber-800 bg-amber-100 px-2.5 py-0.5 rounded-lg inline-block">
                  {justDepleted ? 'Saldo agotado (0 pzs)' : 'Localizador en 0 pzs'}
                </span>
                <h2
                  id="zero-stock-modal-title"
                  className="text-base sm:text-lg font-bold text-slate-900 leading-snug"
                >
                  ¿Qué se hará en <span className="font-mono">{locator.ubicacion}</span>?
                </h2>
                <p className="text-xs text-slate-500">
                  SKU actual:{' '}
                  <span className="font-mono font-bold text-blue-700">{locator.sku}</span>
                  {locator.descripcion ? ` · ${locator.descripcion}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                aria-label="Cerrar ventana"
                className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center shrink-0 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Selector de las 3 opciones */}
            <div
              role="radiogroup"
              aria-label="Acción para el localizador sin stock"
              className="grid grid-cols-3 gap-2"
            >
              {(
                [
                  {
                    id: 'restock_same_sku',
                    label: 'Resurtir SKU',
                    desc: 'Misma clave',
                    icon: RefreshCw,
                    activeCls: 'bg-blue-700 text-white border-blue-700',
                  },
                  {
                    id: 'clear_empty',
                    label: 'Dejar vacío',
                    desc: 'Liberar lugar',
                    icon: PackageOpen,
                    activeCls: 'bg-slate-900 text-white border-slate-900',
                  },
                  {
                    id: 'replace_sku',
                    label: 'Otro SKU',
                    desc: 'Nueva clave',
                    icon: Repeat,
                    activeCls: 'bg-emerald-700 text-white border-emerald-700',
                  },
                ] as const
              ).map((opt) => {
                const Icon = opt.icon;
                const active = action === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => handleSelectAction(opt.id)}
                    className={`min-h-[68px] p-2.5 rounded-2xl border text-center flex flex-col items-center justify-center gap-1 transition-colors cursor-pointer ${
                      active
                        ? opt.activeCls
                        : 'bg-slate-50 text-slate-800 border-slate-200 hover:bg-slate-100'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    <span className="text-xs font-bold leading-tight">{opt.label}</span>
                    <span
                      className={`text-[10px] leading-tight ${
                        active ? 'text-white/85' : 'text-slate-500'
                      }`}
                    >
                      {opt.desc}
                    </span>
                  </button>
                );
              })}
            </div>

            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium"
              >
                {error}
              </div>
            )}

            <form onSubmit={handleSubmit} autoComplete="off" className="space-y-4">
              {action === 'clear_empty' ? (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 text-xs font-mono font-bold">
                    <span className="text-slate-700 break-all">{locator.sku}</span>
                    <ArrowRight className="w-4 h-4 text-slate-400 shrink-0" />
                    <span className="text-slate-900">Vacío (0 pzs)</span>
                  </div>
                  <p className="text-xs text-slate-600 leading-relaxed">
                    Se limpiarán SKU, descripción, lote, caducidad y talla para dejar disponible{' '}
                    <span className="font-mono font-semibold">{locator.ubicacion}</span>. El
                    responsable fijo y el código QR se conservan.
                  </p>
                </div>
              ) : (
                <div className="space-y-3.5">
                  {action === 'restock_same_sku' && prevBatchHasData && (
                    <div
                      className={`p-3 rounded-xl border flex flex-wrap items-center justify-between gap-2 text-xs ${
                        prevExpiration?.status === 'expired'
                          ? 'bg-amber-50 border-amber-300 text-amber-950'
                          : 'bg-slate-50 border-slate-200 text-slate-700'
                      }`}
                    >
                      <div className="min-w-0 flex items-start gap-2">
                        {prevExpiration?.status === 'expired' && (
                          <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                        )}
                        <div className="space-y-0.5">
                          <p className="font-semibold">
                            Captura el lote y caducidad nuevos (no se precargan por seguridad)
                          </p>
                          <p className="font-mono text-[11px] opacity-85">
                            {[
                              locator.lote ? `Anterior: Lote ${locator.lote}` : '',
                              locator.caducidad
                                ? `Cad. ${formatCaducidadDisplay(locator.caducidad)}${
                                    prevExpiration?.status === 'expired' ? ' (caducado)' : ''
                                  }`
                                : '',
                            ]
                              .filter(Boolean)
                              .join(' · ')}
                          </p>
                        </div>
                      </div>
                      {prevExpiration?.status !== 'expired' && (
                        <button
                          type="button"
                          onClick={handleReusePreviousBatch}
                          className="min-h-[32px] px-2.5 rounded-lg bg-white border border-slate-300 hover:bg-slate-100 text-slate-800 text-[11px] font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                        >
                          Usar anterior
                        </button>
                      )}
                    </div>
                  )}

                  {action === 'replace_sku' && (
                    <>
                      <div className="space-y-1">
                        <label
                          htmlFor="zs-new-sku"
                          className="text-xs font-semibold text-slate-700 block"
                        >
                          Nueva clave (SKU) *
                        </label>
                        <input
                          id="zs-new-sku"
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.SKU_MAX}
                          autoComplete="off"
                          autoCorrect="off"
                          spellCheck={false}
                          value={replaceDraft.newSku}
                          onChange={(e) => {
                            const nextSku = e.target.value.toUpperCase();
                            const catalogDesc = lookupSkuDescription(nextSku);
                            setReplaceDraft((prev) => {
                              const canAutoReplace =
                                !prev.newDescripcion.trim() ||
                                prev.newDescripcion === lastAutoDescRef.current;
                              if (catalogDesc && canAutoReplace) {
                                lastAutoDescRef.current = catalogDesc;
                                return { ...prev, newSku: nextSku, newDescripcion: catalogDesc };
                              }
                              if (
                                !catalogDesc &&
                                prev.newDescripcion === lastAutoDescRef.current &&
                                lastAutoDescRef.current !== ''
                              ) {
                                lastAutoDescRef.current = '';
                                return { ...prev, newSku: nextSku, newDescripcion: '' };
                              }
                              return { ...prev, newSku: nextSku };
                            });
                          }}
                          placeholder="Ej. SKU-2045"
                          disabled={submitting}
                          className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                        />
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <label
                            htmlFor="zs-new-desc"
                            className="text-xs font-semibold text-slate-700 block"
                          >
                            Descripción del producto
                          </label>
                          <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                            {replaceDraft.newDescripcion.length}/{BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                          </span>
                        </div>
                        <input
                          id="zs-new-desc"
                          type="text"
                          maxLength={BLUEPRINT_LIMITS.DESCRIPCION_MAX}
                          autoComplete="off"
                          value={replaceDraft.newDescripcion}
                          onChange={(e) =>
                            setReplaceDraft((prev) => ({
                              ...prev,
                              newDescripcion: e.target.value,
                            }))
                          }
                          placeholder="Nombre o descripción del nuevo SKU"
                          disabled={submitting}
                          className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/20 disabled:bg-slate-50"
                        />
                      </div>
                    </>
                  )}

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div className="space-y-1">
                      <label
                        htmlFor="zs-qty"
                        className="text-xs font-semibold text-slate-700 block"
                      >
                        Cantidad a ingresar *
                      </label>
                      <input
                        id="zs-qty"
                        type="number"
                        inputMode="numeric"
                        step={1}
                        min={1}
                        max={BLUEPRINT_LIMITS.CANTIDAD_MAX}
                        autoComplete="off"
                        value={activeDraft.cantidad}
                        onChange={(e) => updateActiveDraft({ cantidad: e.target.value })}
                        placeholder="Ej. 50"
                        disabled={submitting}
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-base font-bold text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="zs-lote"
                        className="text-xs font-semibold text-slate-700 block"
                      >
                        Lote
                      </label>
                      <input
                        id="zs-lote"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.LOTE_MAX}
                        autoComplete="off"
                        value={activeDraft.lote}
                        onChange={(e) => updateActiveDraft({ lote: e.target.value })}
                        placeholder="Opcional"
                        disabled={submitting}
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="zs-caducidad"
                        className="text-xs font-semibold text-slate-700 block"
                      >
                        Caducidad
                      </label>
                      <input
                        id="zs-caducidad"
                        type="text"
                        inputMode="numeric"
                        maxLength={7}
                        autoComplete="off"
                        placeholder="MM/AAAA"
                        value={activeDraft.caducidad}
                        onChange={(e) =>
                          updateActiveDraft({
                            caducidad: formatCaducidadInputMask(e.target.value),
                          })
                        }
                        disabled={submitting}
                        className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                      />
                    </div>

                    <div className="space-y-1">
                      <label
                        htmlFor="zs-talla"
                        className="text-xs font-semibold text-slate-700 block"
                      >
                        Talla
                      </label>
                      <select
                        id="zs-talla"
                        value={activeDraft.tallaOption}
                        onChange={(e) => updateActiveDraft({ tallaOption: e.target.value })}
                        disabled={submitting}
                        className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                      >
                        {TALLA_OPTIONS.map((opt) => (
                          <option key={opt} value={opt}>
                            {opt}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  {activeDraft.tallaOption === 'Otro' && (
                    <div className="space-y-1">
                      <label
                        htmlFor="zs-talla-custom"
                        className="text-xs font-semibold text-slate-700 block"
                      >
                        Especificar talla
                      </label>
                      <input
                        id="zs-talla-custom"
                        type="text"
                        maxLength={BLUEPRINT_LIMITS.TALLA_MAX}
                        autoComplete="off"
                        value={activeDraft.customTalla}
                        onChange={(e) => updateActiveDraft({ customTalla: e.target.value })}
                        placeholder="Ej. 28, XXL, Estándar"
                        disabled={submitting}
                        className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                      />
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <label
                    htmlFor="zs-motivo"
                    className="text-xs font-semibold text-slate-700 block"
                  >
                    Motivo / nota (opcional)
                  </label>
                  <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                    {motivo.length}/{MOTIVO_MAX}
                  </span>
                </div>
                <input
                  id="zs-motivo"
                  type="text"
                  maxLength={MOTIVO_MAX}
                  autoComplete="off"
                  value={motivo}
                  onChange={(e) => setMotivo(e.target.value)}
                  placeholder={
                    action === 'clear_empty'
                      ? 'Ej. Producto agotado, se libera espacio'
                      : action === 'replace_sku'
                        ? 'Ej. Rotación de producto'
                        : 'Ej. Resurtido de tarima nueva'
                  }
                  disabled={submitting}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                />
              </div>

              <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={onClose}
                  disabled={submitting}
                  className="min-h-[46px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  Decidir después
                </button>
                <motion.button
                  type="submit"
                  disabled={submitting}
                  whileTap={{ scale: 0.97 }}
                  className={`min-h-[46px] px-5 rounded-xl text-white text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60 ${
                    action === 'clear_empty'
                      ? 'bg-slate-900 hover:bg-slate-800'
                      : action === 'replace_sku'
                        ? 'bg-emerald-700 hover:bg-emerald-800'
                        : 'bg-blue-700 hover:bg-blue-800'
                  }`}
                >
                  {action === 'clear_empty' ? (
                    <PackageOpen className="w-4 h-4" />
                  ) : action === 'replace_sku' ? (
                    <Repeat className="w-4 h-4" />
                  ) : (
                    <PackagePlus className="w-4 h-4" />
                  )}
                  <span>
                    {submitting
                      ? 'Guardando...'
                      : action === 'clear_empty'
                        ? 'Dejar localizador vacío'
                        : action === 'replace_sku'
                          ? 'Cambiar SKU e ingresar'
                          : 'Confirmar resurtido'}
                  </span>
                </motion.button>
              </div>
            </form>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
