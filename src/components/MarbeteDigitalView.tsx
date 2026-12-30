import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowLeftRight,
  Copy,
  LogIn,
  Minus,
  MoreHorizontal,
  PackageX,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react';
import { warehouseRepository } from '../repositories/supabaseWarehouseAdapter';
import type {
  AdjustmentMode,
  Locator,
  LocatorMovement,
  UserProfile,
  ZeroStockActionInput,
} from '../types/warehouse';
import { formatCaducidadDisplay, getExpirationStatus } from '../utils/expiration';
import { getRolePermissions, type RolePermissions } from '../utils/roles';
import {
  buildPackQuickSteps,
  getSkuPackSize,
  MAX_PACK_SIZE,
  MIN_PACK_SIZE,
  setSkuPackSize,
} from '../utils/skuPackPattern';
import { isLocatorEmpty } from '../utils/validation';
import { NUMBER_SWAP_TRANSITION, SPRING_TAB } from '../utils/motionTokens';
import { AmbientWarehouseBackdrop } from './ui/AmbientWarehouseBackdrop';
import { Checkbox, EmptyState, Popover } from './ui/Primitives';
import { ZeroStockActionModal } from './ZeroStockActionModal';

interface MarbeteDigitalViewProps {
  locatorId: string;
  initialLocator?: Locator | null;
  currentUser: UserProfile | null;
  permissions?: RolePermissions | null;
  backLabel?: string;
  onBackToWorkspace?: () => void;
  onRequestLogin: () => void;
  onOpenScanner?: () => void;
  scannerArmed?: boolean;
  hideScannerButton?: boolean;
  isApkMode?: boolean;
  onEditLocator?: (locator: Locator) => void;
  onDuplicateLocator?: (locator: Locator) => void;
  onAddSkuAtLocation?: (ubicacion: string, responsableFijo?: string) => void;
  onSelectSiblingLocator?: (locator: Locator) => void;
  onRelocateLocator?: (locator: Locator) => void;
  onDeleteLocator?: (locator: Locator) => void;
  onShowQr?: (locator: Locator) => void;
  onLocatorUpdated?: (locator: Locator) => void;
  onDirtyStateChange?: (dirty: {
    hasUnsavedDiscount: boolean;
    hasUnsavedAdjustment: boolean;
  }) => void;
  onNotify: (type: 'success' | 'error' | 'info', text: string) => void;
}

function formatMovementDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function MarbeteDigitalView({
  locatorId,
  initialLocator = null,
  currentUser,
  permissions: permissionsProp,
  backLabel = 'Racks',
  onBackToWorkspace,
  onRequestLogin,
  onOpenScanner,
  scannerArmed = false,
  hideScannerButton = false,
  isApkMode = false,
  onEditLocator,
  onDuplicateLocator,
  onAddSkuAtLocation,
  onSelectSiblingLocator,
  onRelocateLocator,
  onDeleteLocator,
  onShowQr,
  onLocatorUpdated,
  onDirtyStateChange,
  onNotify,
}: MarbeteDigitalViewProps) {
  const matchingInitial =
    initialLocator &&
    (initialLocator.id === locatorId || initialLocator.ubicacion === locatorId)
      ? initialLocator
      : null;

  const [locator, setLocator] = useState<Locator | null>(() => matchingInitial);
  const [siblingLocators, setSiblingLocators] = useState<Locator[]>(() =>
    matchingInitial ? [matchingInitial] : []
  );
  const [movements, setMovements] = useState<LocatorMovement[]>([]);
  const [loading, setLoading] = useState(() => !matchingInitial);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fallbackUbicacionRef = useRef<string | undefined>(matchingInitial?.ubicacion);
  if (matchingInitial?.ubicacion) {
    fallbackUbicacionRef.current = matchingInitial.ubicacion;
  }
  const hasSeededLocatorRef = useRef<boolean>(Boolean(matchingInitial));

  const resolvedPermissions =
    permissionsProp ?? (currentUser ? getRolePermissions(currentUser.role) : null);
  const canAdjustStock = resolvedPermissions?.canAdjustStock ?? false;
  const canCreateLocators = resolvedPermissions?.canCreateLocators ?? false;
  const canEditLocators = resolvedPermissions?.canEditLocators ?? false;
  const canDeleteLocators = resolvedPermissions?.canDeleteLocators ?? false;
  const canGenerateQr = resolvedPermissions?.canGenerateQr ?? false;

  const [operationTab, setOperationTab] = useState<'descuento' | 'ajuste'>('descuento');

  // Formulario de descuento
  const [pedido, setPedido] = useState('');
  const [discountQty, setDiscountQty] = useState('1');
  const [discountNotes, setDiscountNotes] = useState('');
  const [showDiscountNote, setShowDiscountNote] = useState(false);
  const [confirmedExpiredPick, setConfirmedExpiredPick] = useState(false);

  // Formulario de ajuste (3 modos con Poka-Yoke: Devolución (+), Restar (-), Fijar exacto)
  const [ajusteModo, setAjusteModo] = useState<AdjustmentMode>('sumar');
  const [isReturnToStock, setIsReturnToStock] = useState(true);
  const [ajusteQty, setAjusteQty] = useState('1');
  const [ajusteRef, setAjusteRef] = useState('');
  const [showAjusteRef, setShowAjusteRef] = useState(true);
  const [ajusteNotes, setAjusteNotes] = useState('');
  const [confirmedReturnPhysical, setConfirmedReturnPhysical] = useState(false);
  const [confirmedReturnOverInitial, setConfirmedReturnOverInitial] = useState(false);

  // Patrón de piezas por caja editable por SKU (no editable por pickers)
  const canEditPackPattern = canEditLocators || canAdjustStock;
  const [skuPackSize, setSkuPackSizeState] = useState<number | null>(null);
  const [editingPackPattern, setEditingPackPattern] = useState(false);
  const [packPatternInput, setPackPatternInput] = useState('');
  const [packPatternError, setPackPatternError] = useState<string | null>(null);

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shaking, setShaking] = useState(false);
  const [zeroStockModalOpen, setZeroStockModalOpen] = useState(false);
  const [zeroStockJustDepleted, setZeroStockJustDepleted] = useState(false);

  const onLocatorUpdatedRef = useRef(onLocatorUpdated);
  onLocatorUpdatedRef.current = onLocatorUpdated;
  const onDirtyStateChangeRef = useRef(onDirtyStateChange);
  onDirtyStateChangeRef.current = onDirtyStateChange;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;

  useEffect(() => {
    if (!shaking) return;
    const t = window.setTimeout(() => setShaking(false), 360);
    return () => window.clearTimeout(t);
  }, [shaking]);

  const reloadMarbete = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const fallbackUbicacion = fallbackUbicacionRef.current;
      const data = currentUser
        ? await warehouseRepository.fetchMarbete(locatorId, fallbackUbicacion)
        : await warehouseRepository.fetchPublicMarbete(locatorId, fallbackUbicacion);
      fallbackUbicacionRef.current = data.locator.ubicacion;
      hasSeededLocatorRef.current = true;
      setLocator(data.locator);
      setSiblingLocators(data.siblingLocators);
      setMovements(data.movements);
      onLocatorUpdatedRef.current?.(data.locator);
    } catch (err) {
      setLoadError(
        err instanceof Error ? err.message : 'No se pudo cargar el marbete.'
      );
    } finally {
      setLoading(false);
    }
  }, [locatorId, currentUser]);

  useEffect(() => {
    if (!hasSeededLocatorRef.current) {
      setLoading(true);
    }
    setLoadError(null);
    const unsubscribe = warehouseRepository.subscribeMarbete(
      locatorId,
      !currentUser,
      (data) => {
        fallbackUbicacionRef.current = data.locator.ubicacion;
        hasSeededLocatorRef.current = true;
        setLocator(data.locator);
        setSiblingLocators(data.siblingLocators);
        setMovements(data.movements);
        setLoadError(null);
        onLocatorUpdatedRef.current?.(data.locator);
        setLoading(false);
      },
      (err) => {
        setLoadError(err.message || 'No se pudo cargar el marbete.');
        setLoading(false);
      },
      fallbackUbicacionRef.current
    );

    return () => {
      unsubscribe();
    };
  }, [locatorId, currentUser]);

  useEffect(() => {
    if (!canAdjustStock) {
      setOperationTab('descuento');
    }
  }, [canAdjustStock]);

  useEffect(() => {
    setConfirmedExpiredPick(false);
  }, [locator?.id, locator?.caducidad]);

  useEffect(() => {
    const sku = locator?.sku ?? '';
    const saved = sku ? getSkuPackSize(sku) : null;
    setSkuPackSizeState(saved);
    setPackPatternInput(saved ? String(saved) : '');
    setEditingPackPattern(false);
    setPackPatternError(null);
  }, [locator?.id, locator?.sku]);

  useEffect(() => {
    setConfirmedReturnPhysical(false);
    setConfirmedReturnOverInitial(false);
  }, [ajusteQty, ajusteModo, isReturnToStock, locator?.id]);

  const hasUnsavedDiscount =
    Boolean(currentUser) &&
    Boolean(locator) &&
    (pedido.trim().length > 0 ||
      discountQty !== '1' ||
      discountNotes.trim().length > 0 ||
      confirmedExpiredPick);

  const defaultAjusteQty = locator
    ? ajusteModo === 'fijar'
      ? String(locator.saldoActual)
      : '1'
    : '1';

  const hasUnsavedAdjustment =
    Boolean(currentUser) &&
    Boolean(locator) &&
    operationTab === 'ajuste' &&
    (ajusteNotes.trim().length > 0 ||
      ajusteRef.trim().length > 0 ||
      ajusteQty !== defaultAjusteQty);

  useEffect(() => {
    onDirtyStateChangeRef.current?.({
      hasUnsavedDiscount,
      hasUnsavedAdjustment,
    });
  }, [hasUnsavedDiscount, hasUnsavedAdjustment]);

  useEffect(() => {
    return () => {
      onDirtyStateChangeRef.current?.({
        hasUnsavedDiscount: false,
        hasUnsavedAdjustment: false,
      });
    };
  }, []);

  const handleClearDiscountDraft = () => {
    setPedido('');
    setDiscountQty('1');
    setDiscountNotes('');
    setShowDiscountNote(false);
    setConfirmedExpiredPick(false);
    setFormError(null);
  };

  const handleClearAdjustmentDraft = () => {
    setAjusteQty(defaultAjusteQty);
    setAjusteRef('');
    setShowAjusteRef(isReturnToStock);
    setAjusteNotes('');
    setConfirmedReturnPhysical(false);
    setConfirmedReturnOverInitial(false);
    setFormError(null);
  };

  const handleSavePackPattern = () => {
    if (!locator || !canEditPackPattern) return;
    setPackPatternError(null);
    const trimmed = packPatternInput.trim();
    if (!trimmed) {
      setSkuPackSize(locator.sku, null);
      setSkuPackSizeState(null);
      setEditingPackPattern(false);
      onNotifyRef.current('success', `Patrón de caja eliminado para ${locator.sku}.`);
      return;
    }
    if (!/^\d+$/.test(trimmed)) {
      setPackPatternError(`Ingresa un entero entre ${MIN_PACK_SIZE} y ${MAX_PACK_SIZE}.`);
      return;
    }
    const num = Number(trimmed);
    try {
      const saved = setSkuPackSize(locator.sku, num);
      setSkuPackSizeState(saved);
      setEditingPackPattern(false);
      onNotifyRef.current(
        'success',
        `Patrón guardado para ${locator.sku}: ${saved} pzs/caja.`
      );
    } catch (err) {
      setPackPatternError(
        err instanceof Error ? err.message : 'No se pudo guardar el patrón.'
      );
    }
  };

  const isEmptyLocator = locator ? isLocatorEmpty(locator) : false;
  const expirationInfo = locator && !isEmptyLocator ? getExpirationStatus(locator.caducidad) : null;

  const parsedDiscountQty = discountQty.trim() === '' ? NaN : Number(discountQty);
  const currentDiscountInt = Number.isInteger(parsedDiscountQty) && parsedDiscountQty >= 0
    ? parsedDiscountQty
    : 0;
  const discountResultingBalance =
    locator && Number.isInteger(parsedDiscountQty) && parsedDiscountQty >= 0
      ? locator.saldoActual - parsedDiscountQty
      : null;

  const parsedAjusteQty = Number(ajusteQty);
  const ajustePreview = (() => {
    if (!locator || !Number.isInteger(parsedAjusteQty) || parsedAjusteQty < 0) {
      return null;
    }
    if (ajusteModo === 'sumar') {
      return {
        nextSaldo: locator.saldoActual + parsedAjusteQty,
        delta: parsedAjusteQty,
      };
    }
    if (ajusteModo === 'restar') {
      return {
        nextSaldo: locator.saldoActual - parsedAjusteQty,
        delta: -parsedAjusteQty,
      };
    }
    return {
      nextSaldo: parsedAjusteQty,
      delta: parsedAjusteQty - locator.saldoActual,
    };
  })();

  const handleSubmitDiscount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locator || !currentUser) return;
    setFormError(null);

    const cleanPedido = pedido.trim().toUpperCase();
    if (cleanPedido.length < 2) {
      setFormError('Ingresa el número de pedido.');
      setShaking(true);
      return;
    }
    if (!Number.isInteger(parsedDiscountQty) || parsedDiscountQty < 1) {
      setFormError('Ingresa al menos 1 pieza.');
      setShaking(true);
      return;
    }
    if (parsedDiscountQty > locator.saldoActual) {
      setFormError(`Solo hay ${locator.saldoActual} pzs disponibles.`);
      setShaking(true);
      return;
    }
    if (expirationInfo?.status === 'expired' && !confirmedExpiredPick) {
      setFormError('Marca la autorización para surtir producto caducado.');
      setShaking(true);
      return;
    }

    setSubmitting(true);
    try {
      const result = await warehouseRepository.registerMovement(locator.id, {
        tipo: 'descuento',
        cantidad: parsedDiscountQty,
        pedido: cleanPedido,
        observaciones: discountNotes.trim(),
      });
      setLocator(result.locator);
      setMovements((prev) => [result.movement, ...prev]);
      onLocatorUpdatedRef.current?.(result.locator);
      setPedido('');
      setDiscountQty('1');
      setDiscountNotes('');
      setShowDiscountNote(false);
      setConfirmedExpiredPick(false);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(40);
      }
      onNotifyRef.current(
        'success',
        `Descuento guardado (-${parsedDiscountQty} pzs). Saldo: ${result.locator.saldoActual} pzs.`
      );
      if (result.locator.saldoActual === 0) {
        setZeroStockJustDepleted(true);
        setZeroStockModalOpen(true);
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo guardar el descuento.';
      setFormError(message);
      setShaking(true);
      onNotifyRef.current('error', message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleSubmitAdjustment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!locator || !currentUser || !canAdjustStock) return;
    setFormError(null);

    const minVal = ajusteModo === 'fijar' ? 0 : 1;
    if (!Number.isInteger(parsedAjusteQty) || parsedAjusteQty < minVal) {
      setFormError(
        ajusteModo === 'fijar'
          ? 'Ingresa un saldo mayor o igual a 0.'
          : 'Ingresa al menos 1 pieza.'
      );
      setShaking(true);
      return;
    }
    if (ajustePreview && ajustePreview.nextSaldo < 0) {
      setFormError('El saldo no puede quedar negativo.');
      setShaking(true);
      return;
    }
    if (ajustePreview && ajustePreview.delta === 0) {
      setFormError('El saldo final es igual al actual.');
      setShaking(true);
      return;
    }
    const isOverInitial = Boolean(ajustePreview && ajustePreview.nextSaldo > locator.cantidadInicial);
    const isDepletingToZero = Boolean(ajustePreview && ajustePreview.nextSaldo === 0);

    if (isReturnToStock) {
      const cleanRef = ajusteRef.trim().toUpperCase();
      if (
        cleanRef.length < 2 ||
        cleanRef === '//' ||
        cleanRef === '--' ||
        cleanRef === 'NA' ||
        cleanRef === 'N/A'
      ) {
        setFormError('Ingresa el pedido o folio de origen de la devolución.');
        setShaking(true);
        return;
      }
    }

    if (ajusteNotes.trim().length < 8) {
      setFormError(
        isReturnToStock
          ? 'Describe el motivo de la devolución (mínimo 8 caracteres).'
          : 'Describe el motivo del ajuste (mínimo 8 caracteres).'
      );
      setShaking(true);
      return;
    }

    if (!confirmedReturnPhysical) {
      setFormError(
        isReturnToStock
          ? 'Confirma que recibiste y contaste físicamente las piezas.'
          : ajusteModo === 'restar'
            ? 'Confirma que verificaste físicamente la merma o faltante.'
            : 'Confirma que el conteo físico exacto coincide con el saldo indicado.'
      );
      setShaking(true);
      return;
    }

    if ((isOverInitial || isDepletingToZero) && !confirmedReturnOverInitial) {
      setFormError(
        isOverInitial
          ? `El saldo superará la cantidad inicial (${locator.cantidadInicial} pzs). Confirma para continuar.`
          : 'El localizador quedará agotado (0 pzs). Confirma para continuar.'
      );
      setShaking(true);
      return;
    }

    const finalNotes = isReturnToStock
      ? `[Devolución a stock] ${ajusteNotes.trim()}`
      : ajusteNotes.trim();
    const finalRef = isReturnToStock
      ? ajusteRef.trim().toUpperCase()
      : ajusteRef.trim() || undefined;

    setSubmitting(true);
    try {
      const result = await warehouseRepository.registerMovement(locator.id, {
        tipo: 'ajuste',
        ajusteModo: isReturnToStock ? 'sumar' : ajusteModo,
        cantidad: parsedAjusteQty,
        pedido: finalRef,
        observaciones: finalNotes,
      });
      setLocator(result.locator);
      setMovements((prev) => [result.movement, ...prev]);
      onLocatorUpdatedRef.current?.(result.locator);
      setAjusteQty(ajusteModo === 'fijar' && !isReturnToStock ? String(result.locator.saldoActual) : '1');
      setAjusteRef('');
      setShowAjusteRef(isReturnToStock);
      setAjusteNotes('');
      setConfirmedReturnPhysical(false);
      setConfirmedReturnOverInitial(false);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(40);
      }
      onNotifyRef.current(
        'success',
        isReturnToStock
          ? `Devolución registrada (+${parsedAjusteQty} pzs). Saldo: ${result.locator.saldoActual} pzs.`
          : `Ajuste aplicado. Nuevo saldo: ${result.locator.saldoActual} pzs.`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo aplicar el ajuste.';
      setFormError(message);
      setShaking(true);
      onNotifyRef.current('error', message);
    } finally {
      setSubmitting(false);
    }
  };

  const handleZeroStockSubmit = async (input: ZeroStockActionInput) => {
    if (!locator) return;
    const result = await warehouseRepository.executeZeroStockAction(locator.id, input);
    setLocator(result.locator);
    setSiblingLocators((prev) =>
      prev.map((item) => (item.id === result.locator.id ? result.locator : item))
    );
    if (result.movement) {
      setMovements((prev) => [result.movement!, ...prev]);
    }
    onLocatorUpdatedRef.current?.(result.locator);
    setZeroStockJustDepleted(false);

    if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
      navigator.vibrate?.(45);
    }

    if (result.action === 'clear_empty') {
      onNotifyRef.current(
        'success',
        `Ubicación ${result.locator.ubicacion} liberada y registrada en cambios de clave.`
      );
    } else if (result.action === 'replace_sku') {
      onNotifyRef.current(
        'success',
        `Clave actualizada a ${result.locator.sku} (${result.locator.saldoActual} pzs).`
      );
    } else {
      onNotifyRef.current(
        'success',
        `Resurtido guardado para ${result.locator.sku} (${result.locator.saldoActual} pzs).`
      );
    }
  };

  const hasSecondaryMenu = Boolean(
    locator &&
      currentUser &&
      ((!isEmptyLocator && onRelocateLocator) ||
        (canEditLocators && onEditLocator) ||
        (canCreateLocators && (onAddSkuAtLocation || onDuplicateLocator)) ||
        (canDeleteLocators && onDeleteLocator))
  );

  const discountButtonLabel = submitting
    ? 'Guardando...'
    : Number.isInteger(parsedDiscountQty) && parsedDiscountQty > 0
      ? `Confirmar descuento (-${parsedDiscountQty} ${parsedDiscountQty === 1 ? 'pza' : 'pzs'})`
      : 'Confirmar descuento';

  const ajusteButtonLabel = submitting
    ? 'Aplicando...'
    : ajustePreview && ajustePreview.delta !== 0
      ? `Aplicar ajuste (${ajustePreview.delta > 0 ? `+${ajustePreview.delta}` : ajustePreview.delta} pzs)`
      : 'Aplicar ajuste';

  return (
    <div className="relative isolate min-h-screen warehouse-mesh pb-12">
      <AmbientWarehouseBackdrop emphasis="workspace" />
      <header className="sticky top-0 z-30 glass-surface border-b border-white/70">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {currentUser && onBackToWorkspace ? (
              <button
                type="button"
                onClick={onBackToWorkspace}
                className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>{backLabel}</span>
              </button>
            ) : (
              <span className="text-sm sm:text-base font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                Marbete Digital Picking
              </span>
            )}

            {locator && (
              <span className="font-mono text-sm sm:text-base font-bold text-blue-700 shrink-0 whitespace-nowrap">
                {locator.ubicacion}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser && onOpenScanner && !hideScannerButton && (
              <button
                type="button"
                onClick={onOpenScanner}
                aria-pressed={scannerArmed}
                aria-label={scannerArmed ? 'Desactivar escáner QR' : 'Activar escáner QR'}
                className={`min-h-[44px] px-3.5 rounded-xl text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  scannerArmed
                    ? 'bg-emerald-600 hover:bg-emerald-700 ring-2 ring-emerald-300/60'
                    : 'bg-blue-700 hover:bg-blue-800'
                }`}
              >
                <ScanLine className={`w-4 h-4 ${scannerArmed ? 'animate-pulse' : ''}`} />
                <span>{scannerArmed ? 'Activo' : 'Escanear'}</span>
              </button>
            )}

            {currentUser && canGenerateQr && locator && onShowQr && (
              <button
                type="button"
                onClick={() => onShowQr(locator)}
                aria-label="Ver código QR"
                className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span className="hidden sm:inline">QR</span>
              </button>
            )}

            {hasSecondaryMenu && locator && (
              <Popover
                ariaLabel="Opciones del localizador"
                widthClass="w-56"
                trigger={
                  <button
                    type="button"
                    aria-label="Más opciones"
                    className="min-w-[44px] min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <MoreHorizontal className="w-4 h-4" />
                    <span className="hidden sm:inline">Opciones</span>
                  </button>
                }
              >
                {(close) => (
                  <div className="space-y-1">
                    {canEditLocators && onEditLocator && (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onEditLocator(locator);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4 text-slate-500" />
                        <span>{isEmptyLocator ? 'Llenar información' : 'Editar datos'}</span>
                      </button>
                    )}

                    {canCreateLocators && !isEmptyLocator && onAddSkuAtLocation && (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onAddSkuAtLocation(locator.ubicacion, locator.responsableFijo);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs sm:text-sm font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Plus className="w-4 h-4" />
                        <span>Agregar otro SKU aquí</span>
                      </button>
                    )}

                    {canCreateLocators && !isEmptyLocator && onDuplicateLocator && (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onDuplicateLocator(locator);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs sm:text-sm font-semibold text-slate-700 hover:bg-slate-100 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Copy className="w-4 h-4 text-slate-500" />
                        <span>Duplicar en otro lugar</span>
                      </button>
                    )}

                    {!isEmptyLocator && onRelocateLocator && (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onRelocateLocator(locator);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs sm:text-sm font-semibold text-blue-700 hover:bg-blue-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <ArrowLeftRight className="w-4 h-4" />
                        <span>Cambiar de localizador</span>
                      </button>
                    )}

                    {canDeleteLocators && onDeleteLocator && (
                      <button
                        type="button"
                        onClick={() => {
                          close();
                          onDeleteLocator(locator);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl text-left text-xs sm:text-sm font-semibold text-rose-700 hover:bg-rose-50 flex items-center gap-2.5 cursor-pointer"
                      >
                        <Trash2 className="w-4 h-4" />
                        <span>Borrar localizador</span>
                      </button>
                    )}
                  </div>
                )}
              </Popover>
            )}

            {!currentUser && (
              <button
                type="button"
                onClick={onRequestLogin}
                className="min-h-[44px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Iniciar sesión</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="relative z-10 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6">
        {loading && !locator ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start" aria-busy="true" aria-label="Cargando marbete">
            <div className="lg:col-span-7 space-y-6">
              <div className="glass-panel rounded-3xl overflow-hidden">
                <div className="glass-hero-dark p-6 flex items-end justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="h-3.5 w-24 rounded-md skeleton-shimmer-dark" />
                    <div className="h-9 w-32 rounded-lg skeleton-shimmer-dark" />
                    <div className="h-5 w-28 rounded-md skeleton-shimmer-dark" />
                  </div>
                  <div className="space-y-2 flex flex-col items-end">
                    <div className="h-3 w-24 rounded-md skeleton-shimmer-dark" />
                    <div className="h-11 w-24 rounded-lg skeleton-shimmer-dark" />
                  </div>
                </div>
                <div className="p-6">
                  <div className="h-4 w-48 rounded-md skeleton-shimmer" />
                </div>
              </div>
            </div>
            <div className="lg:col-span-5 glass-panel rounded-3xl p-6 space-y-4">
              <div className="h-6 w-48 rounded-md skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
            </div>
          </div>
        ) : !locator ? (
          <div className="max-w-lg mx-auto">
            <EmptyState
              icon={<PackageX className="w-6 h-6" />}
              title="Localizador no disponible"
              description={loadError || 'No se encontró este localizador.'}
              actionLabel={currentUser && onBackToWorkspace ? `Volver a ${backLabel}` : 'Reintentar'}
              onAction={currentUser && onBackToWorkspace ? onBackToWorkspace : () => void reloadMarbete()}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* 1. Identidad inmediata: Ubicación + SKU + Saldo disponible */}
            <motion.section
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-7 lg:col-start-1 lg:row-start-1 glass-panel rounded-3xl overflow-hidden"
            >
              <div
                className={`relative overflow-hidden text-white p-6 flex flex-wrap items-end justify-between gap-4 ${
                  !isEmptyLocator && locator.saldoActual === 0
                    ? 'bg-rose-950'
                    : 'glass-hero-dark'
                }`}
              >
                <div
                  aria-hidden="true"
                  className={`pointer-events-none absolute -top-24 -right-24 w-64 h-64 rounded-full blur-3xl ${
                    !isEmptyLocator && locator.saldoActual === 0
                      ? 'bg-rose-500/20'
                      : 'bg-blue-500/20'
                  }`}
                />
                <div className="relative z-10 min-w-0">
                  <p className="type-meta font-medium text-slate-300">
                    Rack {locator.rack}
                  </p>
                  <h1 className="font-mono type-display tracking-tight mt-0.5">
                    {locator.ubicacion}
                  </h1>
                  <p
                    className={`text-base sm:text-lg font-bold mt-2 tracking-tight ${
                      isEmptyLocator ? 'text-slate-300' : 'font-mono text-blue-300'
                    }`}
                  >
                    {isEmptyLocator ? 'Localizador vacío' : `SKU ${locator.sku}`}
                  </p>
                  {!isEmptyLocator && (
                    <p
                      className={`text-xs sm:text-sm mt-1 leading-snug break-words ${
                        locator.descripcion ? 'text-slate-200 font-medium' : 'text-slate-400 italic'
                      }`}
                    >
                      {locator.descripcion || 'Sin descripción de producto'}
                    </p>
                  )}
                </div>

                {isEmptyLocator ? (
                  <div className="relative z-10 text-left sm:text-right shrink-0">
                    <p className="type-meta text-slate-300">Estado</p>
                    <p className="text-2xl sm:text-3xl font-bold text-slate-100 leading-none mt-1">
                      Vacío
                    </p>
                    <p className="type-meta text-slate-400 mt-1.5">
                      Sin mercancía asignada
                    </p>
                  </div>
                ) : (
                  <div className="relative z-10 text-left sm:text-right shrink-0">
                    <p className="type-meta text-slate-300">
                      {locator.saldoActual === 0 ? 'Agotado' : 'Disponible'}
                    </p>
                    <p className="type-kpi-hero mt-1 flex items-baseline justify-start sm:justify-end">
                      <span className="relative inline-flex overflow-hidden">
                        <AnimatePresence mode="popLayout" initial={false}>
                          <motion.span
                            key={locator.saldoActual}
                            initial={NUMBER_SWAP_TRANSITION.initial}
                            animate={NUMBER_SWAP_TRANSITION.animate}
                            exit={NUMBER_SWAP_TRANSITION.exit}
                            className="inline-block"
                          >
                            {locator.saldoActual}
                          </motion.span>
                        </AnimatePresence>
                      </span>
                      <span className="text-sm font-normal text-slate-300 ml-1.5">pzs</span>
                    </p>
                    <p className="font-mono type-meta text-slate-300/90 tabular-nums mt-1.5">
                      de {locator.cantidadInicial} iniciales
                    </p>
                  </div>
                )}

                {!isEmptyLocator && locator.cantidadInicial > 0 && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-1 bg-white/10 overflow-hidden"
                  >
                    <motion.div
                      initial={{ scaleX: 0 }}
                      animate={{
                        scaleX: Math.max(
                          0,
                          Math.min(1, locator.saldoActual / locator.cantidadInicial)
                        ),
                      }}
                      transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
                      className={`h-full w-full origin-left ${
                        locator.saldoActual === 0 || expirationInfo?.status === 'expired'
                          ? 'bg-rose-400'
                          : expirationInfo?.status === 'soon'
                            ? 'bg-amber-400'
                            : 'bg-gradient-to-r from-blue-400 to-sky-300'
                      }`}
                    />
                  </div>
                )}
              </div>

              {!isEmptyLocator &&
                (locator.saldoActual === 0 || (expirationInfo && expirationInfo.status !== 'ok')) && (
                  <div
                    role="alert"
                    className={`px-5 py-3 border-b text-xs sm:text-sm font-semibold flex items-center gap-2 ${
                      locator.saldoActual === 0 || expirationInfo?.status === 'expired'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {locator.saldoActual === 0
                        ? 'Agotado (0 pzs). No permite descuentos.'
                        : expirationInfo?.status === 'expired'
                          ? `Caducado (${formatCaducidadDisplay(locator.caducidad)}). Requiere autorización para surtir.`
                          : `${expirationInfo?.label} (${formatCaducidadDisplay(locator.caducidad)}).`}
                    </span>
                  </div>
                )}

              {siblingLocators.length > 1 && (
                <div className="px-5 py-3.5 sm:px-6 bg-slate-50 border-b border-slate-200/80 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-xs font-semibold text-slate-600">
                      {siblingLocators.length} SKUs en {locator.ubicacion} · elige el SKU
                    </p>
                    {currentUser && canCreateLocators && onAddSkuAtLocation && (
                      <button
                        type="button"
                        onClick={() => onAddSkuAtLocation(locator.ubicacion, locator.responsableFijo)}
                        className="text-xs font-semibold text-blue-700 hover:underline flex items-center gap-1 cursor-pointer shrink-0"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Agregar SKU</span>
                      </button>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {siblingLocators.map((sib) => {
                      const isActive = sib.id === locator.id;
                      const sibExp = getExpirationStatus(sib.caducidad);
                      const isZero = sib.saldoActual === 0;
                      return (
                        <button
                          key={sib.id}
                          type="button"
                          onClick={() => {
                            if (isActive) return;
                            if (onSelectSiblingLocator) {
                              onSelectSiblingLocator(sib);
                            }
                          }}
                          className={`min-h-[46px] px-3.5 py-2 rounded-xl border text-left flex items-center justify-between gap-3 transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-slate-900 text-white border-slate-900'
                              : 'bg-white text-slate-900 border-slate-200 hover:border-blue-400 hover:bg-blue-50/40'
                          }`}
                        >
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <p className="font-mono text-sm font-bold break-all leading-snug">
                              {sib.sku}
                            </p>
                            {sib.descripcion && (
                              <p
                                className={`text-xs leading-snug break-words ${
                                  isActive ? 'text-slate-200' : 'text-slate-600'
                                }`}
                              >
                                {sib.descripcion}
                              </p>
                            )}
                            {(sib.talla || sib.lote || sibExp.status !== 'ok') && (
                              <div
                                className={`flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] leading-snug ${
                                  isActive ? 'text-slate-300' : 'text-slate-500'
                                }`}
                              >
                                {sib.talla && <span>Talla {sib.talla}</span>}
                                {sib.lote && <span>Lote {sib.lote}</span>}
                                {sibExp.status !== 'ok' && <span>{sibExp.label}</span>}
                              </div>
                            )}
                          </div>
                          <span
                            className={`font-mono text-sm font-bold tabular-nums shrink-0 ${
                              isZero
                                ? isActive
                                  ? 'text-rose-300'
                                  : 'text-rose-700'
                                : isActive
                                  ? 'text-blue-200'
                                  : 'text-slate-900'
                            }`}
                          >
                            {sib.saldoActual} pzs
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {/* Datos del producto y ubicación */}
              <div className="px-5 py-3.5 sm:px-6 space-y-3 text-xs sm:text-sm text-slate-600">
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1.5 pb-2.5 border-b border-slate-100">
                  <div className="min-w-0 flex-1">
                    <span className="text-slate-400 block text-xs">
                      Descripción del producto
                    </span>
                    <p
                      className={`mt-0.5 leading-relaxed break-words ${
                        locator.descripcion
                          ? 'font-medium text-slate-900'
                          : 'text-slate-400 italic'
                      }`}
                    >
                      {locator.descripcion || 'Sin descripción registrada'}
                    </p>
                  </div>
                  {!locator.descripcion && canEditLocators && onEditLocator && (
                    <button
                      type="button"
                      onClick={() => onEditLocator(locator)}
                      className="text-xs font-semibold text-blue-700 hover:underline shrink-0 cursor-pointer"
                    >
                      + Agregar descripción
                    </button>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
                  <div>
                    <span className="text-slate-400">Responsable: </span>
                    <span className="font-semibold text-slate-900">
                      {locator.responsableFijo || 'Sin asignar'}
                    </span>
                  </div>

                  {locator.lote && (
                    <div>
                      <span className="text-slate-400">Lote: </span>
                      <span className="font-mono font-semibold text-slate-900">{locator.lote}</span>
                    </div>
                  )}

                  {locator.talla && (
                    <div>
                      <span className="text-slate-400">Talla: </span>
                      <span className="font-mono font-semibold text-slate-900">{locator.talla}</span>
                    </div>
                  )}

                  {locator.caducidad && (
                    <div>
                      <span className="text-slate-400">Caducidad: </span>
                      <span
                        className={`font-mono font-semibold tabular-nums ${
                          expirationInfo?.status === 'expired'
                            ? 'text-rose-700'
                            : expirationInfo?.status === 'soon'
                              ? 'text-amber-700'
                              : 'text-slate-900'
                        }`}
                      >
                        {formatCaducidadDisplay(locator.caducidad)}
                        {expirationInfo && expirationInfo.status !== 'ok'
                          ? ` · ${expirationInfo.label}`
                          : ''}
                      </span>
                    </div>
                  )}
                </div>
              </div>

              {currentUser && !isEmptyLocator && onRelocateLocator && (
                <div className="px-5 py-3 sm:px-6 border-t border-slate-100 bg-slate-50/70 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-xs text-slate-500">
                    ¿Mover este producto a otra ubicación?
                  </p>
                  <button
                    type="button"
                    onClick={() => onRelocateLocator(locator)}
                    className="min-h-[40px] px-3.5 rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-2 cursor-pointer shrink-0"
                  >
                    <ArrowLeftRight className="w-4 h-4 text-blue-700" />
                    <span>Cambiar de localizador</span>
                  </button>
                </div>
              )}
            </motion.section>

            {/* 2. Operación (en móvil aparece justo debajo del localizador; en escritorio queda fija a la derecha) */}
            <motion.div
              initial={{ opacity: 0, y: 14 }}
              animate={{
                opacity: 1,
                y: 0,
                x: shaking ? [0, -6, 6, -4, 4, 0] : 0,
              }}
              transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-5 lg:col-start-8 lg:row-start-1 lg:row-span-2 lg:sticky lg:top-20 space-y-4"
            >
              {!currentUser ? (
                <section className="glass-panel rounded-3xl p-6 space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="type-h2 text-slate-900">
                      Modo consulta
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      {isApkMode
                        ? 'Inicia sesión para descontar piezas o editar este localizador.'
                        : 'En navegador solo pueden iniciar sesión usuarios especiales. Los pickers deben usar la app instalada (APK).'}
                    </p>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={onRequestLogin}
                    className="w-full min-h-[48px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Iniciar sesión</span>
                  </motion.button>
                </section>
              ) : isEmptyLocator ? (
                <section className="glass-panel rounded-3xl p-6 space-y-4">
                  <div className="space-y-1.5">
                    <h2 className="type-h2 text-slate-900">
                      Localizador vacío
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">
                      Esta ubicación está lista para usarse. Completa el SKU, cantidad inicial y
                      responsable para habilitar el descuento de piezas.
                    </p>
                  </div>

                  {canEditLocators && onEditLocator ? (
                    <motion.button
                      type="button"
                      whileTap={{ scale: 0.98 }}
                      onClick={() => onEditLocator(locator)}
                      className="w-full min-h-[48px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                      <span>Llenar información</span>
                    </motion.button>
                  ) : (
                    <p className="text-xs font-medium text-slate-500">
                      Solicita a Supervisión o Mesa de Control llenar este localizador.
                    </p>
                  )}
                </section>
              ) : (
                <section className="glass-panel-elevated rounded-3xl p-6 space-y-6">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="type-h2 text-slate-900">
                      {operationTab === 'ajuste' ? 'Ajustar saldo' : 'Descontar piezas'}
                    </h2>

                    {((operationTab === 'descuento' && hasUnsavedDiscount) ||
                      (operationTab === 'ajuste' && hasUnsavedAdjustment)) && (
                      <button
                        type="button"
                        onClick={
                          operationTab === 'descuento'
                            ? handleClearDiscountDraft
                            : handleClearAdjustmentDraft
                        }
                        className="text-xs font-semibold text-amber-700 hover:text-amber-900 underline cursor-pointer shrink-0"
                      >
                        Limpiar
                      </button>
                    )}
                  </div>

                  {canAdjustStock && (
                    <div
                      role="tablist"
                      aria-label="Tipo de operación"
                      className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-100"
                    >
                      <button
                        type="button"
                        role="tab"
                        aria-selected={operationTab === 'descuento'}
                        onClick={() => {
                          setOperationTab('descuento');
                          setFormError(null);
                        }}
                        className={`relative min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          operationTab === 'descuento'
                            ? 'text-slate-900'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {operationTab === 'descuento' && (
                          <motion.span
                            layoutId="marbeteOpTab"
                            transition={SPRING_TAB}
                            className="absolute inset-0 bg-white rounded-lg shadow-sm"
                          />
                        )}
                        <span className="relative z-10">Descuento</span>
                      </button>
                      <button
                        type="button"
                        role="tab"
                        aria-selected={operationTab === 'ajuste'}
                        onClick={() => {
                          setOperationTab('ajuste');
                          setFormError(null);
                        }}
                        className={`relative min-h-[44px] px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                          operationTab === 'ajuste'
                            ? 'text-slate-900'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {operationTab === 'ajuste' && (
                          <motion.span
                            layoutId="marbeteOpTab"
                            transition={SPRING_TAB}
                            className="absolute inset-0 bg-white rounded-lg shadow-sm"
                          />
                        )}
                        <span className="relative z-10 flex items-center gap-1.5">
                          <SlidersHorizontal className="w-3.5 h-3.5" />
                          <span>Ajuste</span>
                        </span>
                      </button>
                    </div>
                  )}

                  {formError && (
                    <div
                      role="alert"
                      className="p-3.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-800 text-xs sm:text-sm font-medium"
                    >
                      {formError}
                    </div>
                  )}

                  {operationTab === 'descuento' ? (
                    locator.saldoActual === 0 ? (
                      <div className="p-5 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-3">
                        <PackageX className="w-7 h-7 text-rose-600 mx-auto" />
                        <div className="space-y-1">
                          <p className="text-sm font-bold text-rose-900">
                            Sin saldo disponible (0 pzs)
                          </p>
                          <p className="text-xs text-rose-800 leading-relaxed">
                            Define si se resurtirá con el mismo SKU, si quedará vacío o si se colocará otra clave.
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => {
                            setZeroStockJustDepleted(false);
                            setZeroStockModalOpen(true);
                          }}
                          className="w-full min-h-[46px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs sm:text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
                        >
                          <RefreshCw className="w-4 h-4" />
                          <span>Resurtir / Vaciar / Cambiar SKU</span>
                        </button>
                      </div>
                    ) : (
                      <form onSubmit={handleSubmitDiscount} className="space-y-4">
                        <div className="space-y-1.5">
                          <label
                            htmlFor="mov-pedido"
                            className="text-xs font-semibold text-slate-700 block"
                          >
                            Número de pedido *
                          </label>
                          <input
                            id="mov-pedido"
                            type="text"
                            required
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            value={pedido}
                            onBlur={() => setPedido((v) => v.trim().toUpperCase())}
                            onChange={(e) => setPedido(e.target.value)}
                            placeholder="Ej. PED-10428"
                            disabled={submitting}
                            className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-base font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                          />
                        </div>

                        <div className="space-y-2">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="mov-cantidad"
                              className="text-xs font-semibold text-slate-700"
                            >
                              Cantidad a descontar *
                            </label>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              Disponible: {locator.saldoActual}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <motion.button
                              type="button"
                              whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                              disabled={submitting || currentDiscountInt <= 1}
                              onClick={() =>
                                setDiscountQty((q) => String(Math.max(1, (parseInt(q, 10) || 1) - 1)))
                              }
                              aria-label="Disminuir cantidad"
                              className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                            >
                              <Minus className="w-4 h-4" />
                            </motion.button>

                            <input
                              id="mov-cantidad"
                              type="number"
                              inputMode="numeric"
                              min={1}
                              max={Math.max(1, locator.saldoActual)}
                              value={discountQty}
                              onChange={(e) => setDiscountQty(e.target.value)}
                              disabled={submitting}
                              className="w-full min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-2xl font-bold text-center text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                            />

                            <motion.button
                              type="button"
                              whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                              disabled={submitting || currentDiscountInt >= locator.saldoActual}
                              onClick={() =>
                                setDiscountQty((q) =>
                                  String(
                                    Math.min(
                                      Math.max(1, locator.saldoActual),
                                      (parseInt(q, 10) || 0) + 1
                                    )
                                  )
                                )
                              }
                              aria-label="Aumentar cantidad"
                              className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center disabled:opacity-40 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </motion.button>
                          </div>

                          <div className="grid grid-cols-4 gap-2">
                            {(skuPackSize ? buildPackQuickSteps(skuPackSize, 3) : [1, 5, 10]).map(
                              (step) => (
                                <button
                                  key={step}
                                  type="button"
                                  disabled={submitting || currentDiscountInt >= locator.saldoActual}
                                  onClick={() =>
                                    setDiscountQty((q) =>
                                      String(
                                        Math.min(
                                          locator.saldoActual,
                                          (parseInt(q, 10) || 0) + step
                                        )
                                      )
                                    )
                                  }
                                  className="min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-mono text-xs font-semibold disabled:opacity-40 cursor-pointer"
                                >
                                  +{step}
                                </button>
                              )
                            )}
                            <button
                              type="button"
                              disabled={submitting || currentDiscountInt === locator.saldoActual}
                              onClick={() => setDiscountQty(String(locator.saldoActual))}
                              className="min-h-[44px] rounded-xl border border-slate-300 bg-white hover:bg-slate-100 text-slate-800 text-xs font-semibold disabled:opacity-40 cursor-pointer"
                            >
                              Todo
                            </button>
                          </div>

                          <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                            <span className="text-[11px] font-medium text-slate-500">
                              {skuPackSize
                                ? `Patrón de caja: ${skuPackSize} pzs (${locator.sku})`
                                : `Múltiplos estándar · sin patrón de caja para ${locator.sku}`}
                            </span>
                            {canEditPackPattern && !editingPackPattern && (
                              <button
                                type="button"
                                onClick={() => {
                                  setPackPatternInput(skuPackSize ? String(skuPackSize) : '6');
                                  setPackPatternError(null);
                                  setEditingPackPattern(true);
                                }}
                                className="text-[11px] font-semibold text-blue-700 hover:text-blue-900 underline cursor-pointer"
                              >
                                {skuPackSize ? 'Editar patrón' : 'Definir caja'}
                              </button>
                            )}
                          </div>

                          {canEditPackPattern && editingPackPattern && (
                            <div className="p-3 rounded-xl bg-slate-50 border border-slate-200 space-y-2">
                              <label
                                htmlFor="sku-pack-input"
                                className="text-xs font-semibold text-slate-700 block"
                              >
                                Piezas por caja para {locator.sku} (2–500)
                              </label>
                              <div className="flex items-center gap-2">
                                <input
                                  id="sku-pack-input"
                                  type="number"
                                  inputMode="numeric"
                                  min={MIN_PACK_SIZE}
                                  max={MAX_PACK_SIZE}
                                  step={1}
                                  value={packPatternInput}
                                  onChange={(e) => setPackPatternInput(e.target.value)}
                                  placeholder="Ej. 6"
                                  className="w-24 min-h-[40px] px-3 rounded-lg border border-slate-300 bg-white font-mono text-sm font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                                />
                                <button
                                  type="button"
                                  onClick={handleSavePackPattern}
                                  className="min-h-[40px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold cursor-pointer"
                                >
                                  Guardar
                                </button>
                                {skuPackSize !== null && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setSkuPackSize(locator.sku, null);
                                      setSkuPackSizeState(null);
                                      setEditingPackPattern(false);
                                      onNotifyRef.current(
                                        'success',
                                        `Patrón de caja eliminado para ${locator.sku}.`
                                      );
                                    }}
                                    className="min-h-[40px] px-2.5 rounded-lg border border-slate-300 bg-white text-slate-700 hover:bg-slate-100 text-xs font-semibold cursor-pointer"
                                  >
                                    Quitar
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingPackPattern(false);
                                    setPackPatternError(null);
                                  }}
                                  className="min-h-[40px] px-2 text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                                >
                                  Cancelar
                                </button>
                              </div>
                              {packPatternError && (
                                <p className="text-xs font-medium text-rose-600">
                                  {packPatternError}
                                </p>
                              )}
                            </div>
                          )}
                        </div>

                        <div
                          className={`px-4 py-3 rounded-2xl border space-y-1 ${
                            discountResultingBalance !== null && discountResultingBalance < 0
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : discountResultingBalance === 0
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-slate-50 border-slate-200/80 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-3">
                            <span className="text-xs font-medium">Quedarán</span>
                            <div className="font-mono tabular-nums flex items-baseline gap-1.5">
                              {discountResultingBalance === null ? (
                                <span className="text-base font-bold">—</span>
                              ) : (
                                <>
                                  <span className="text-xs text-slate-400">
                                    {locator.saldoActual} →
                                  </span>
                                  <span className="text-lg font-bold text-slate-900">
                                    {discountResultingBalance}
                                  </span>
                                  <span className="text-xs text-slate-500">pzs</span>
                                </>
                              )}
                            </div>
                          </div>
                          {discountResultingBalance !== null && discountResultingBalance < 0 && (
                            <p className="text-xs font-semibold text-rose-700">
                              Excede el saldo por {Math.abs(discountResultingBalance)} pzs.
                            </p>
                          )}
                          {discountResultingBalance === 0 && (
                            <p className="text-xs font-medium text-amber-800">
                              El localizador quedará agotado (0 pzs).
                            </p>
                          )}
                        </div>

                        {expirationInfo?.status === 'expired' && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                            <Checkbox
                              checked={confirmedExpiredPick}
                              onChange={setConfirmedExpiredPick}
                              tone="danger"
                              label={`Autorizo surtir este producto caducado (${formatCaducidadDisplay(locator.caducidad)}).`}
                            />
                          </div>
                        )}

                        {showDiscountNote || discountNotes.length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label
                                htmlFor="mov-obs"
                                className="text-xs font-semibold text-slate-700"
                              >
                                Nota
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setDiscountNotes('');
                                  setShowDiscountNote(false);
                                }}
                                className="text-xs text-slate-500 hover:text-slate-800 underline cursor-pointer"
                              >
                                Quitar
                              </button>
                            </div>
                            <input
                              id="mov-obs"
                              type="text"
                              autoFocus
                              value={discountNotes}
                              onChange={(e) => setDiscountNotes(e.target.value)}
                              placeholder="Escribe una nota si hace falta"
                              disabled={submitting}
                              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowDiscountNote(true)}
                            className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            + Agregar nota (opcional)
                          </button>
                        )}

                        <motion.button
                          type="submit"
                          disabled={
                            submitting ||
                            (discountResultingBalance !== null && discountResultingBalance < 0) ||
                            (expirationInfo?.status === 'expired' && !confirmedExpiredPick)
                          }
                          whileTap={{ scale: 0.98 }}
                          className="w-full min-h-[52px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm sm:text-base font-bold cursor-pointer shadow-sm"
                        >
                          {discountButtonLabel}
                        </motion.button>
                      </form>
                    )
                  ) : (
                    <form onSubmit={handleSubmitAdjustment} className="space-y-4">
                      <div className="space-y-1.5">
                        <span className="text-xs font-semibold text-slate-700 block">
                          Tipo de ajuste *
                        </span>
                        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-slate-100">
                          <button
                            type="button"
                            onClick={() => {
                              setIsReturnToStock(true);
                              setAjusteModo('sumar');
                              setShowAjusteRef(true);
                              setConfirmedReturnPhysical(false);
                              setConfirmedReturnOverInitial(false);
                              setAjusteQty(skuPackSize ? String(skuPackSize) : '1');
                              setFormError(null);
                            }}
                            className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              isReturnToStock
                                ? 'bg-emerald-700 text-white'
                                : 'text-emerald-800 hover:bg-white'
                            }`}
                          >
                            Devolución (+)
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setIsReturnToStock(false);
                              setShowAjusteRef(false);
                              setConfirmedReturnPhysical(false);
                              setConfirmedReturnOverInitial(false);
                              setAjusteModo('restar');
                              setAjusteQty('1');
                              setFormError(null);
                            }}
                            className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              !isReturnToStock && ajusteModo === 'restar'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-700 hover:bg-white'
                            }`}
                          >
                            Restar (-)
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setIsReturnToStock(false);
                              setShowAjusteRef(false);
                              setConfirmedReturnPhysical(false);
                              setConfirmedReturnOverInitial(false);
                              setAjusteModo('fijar');
                              setAjusteQty(String(locator.saldoActual));
                              setFormError(null);
                            }}
                            className={`min-h-[44px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                              !isReturnToStock && ajusteModo === 'fijar'
                                ? 'bg-slate-900 text-white'
                                : 'text-slate-700 hover:bg-white'
                            }`}
                          >
                            Fijar exacto
                          </button>
                        </div>
                        <p
                          className={`text-[11px] font-medium rounded-xl px-3 py-2 border ${
                            isReturnToStock
                              ? 'text-emerald-900 bg-emerald-50 border-emerald-200'
                              : 'text-slate-700 bg-slate-50 border-slate-200'
                          }`}
                        >
                          {isReturnToStock
                            ? 'Poka-Yoke activo: todo ingreso al saldo pasa por devolución con folio de origen, motivo detallado (mín. 8 caracteres) y conteo físico.'
                            : 'Poka-Yoke activo: exige motivo detallado (mín. 8 caracteres) y confirmación de verificación física. Los pickers no pueden usar ajustes.'}
                        </p>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="adj-cantidad"
                          className="text-xs font-semibold text-slate-700 block"
                        >
                          {isReturnToStock
                            ? 'Piezas devueltas *'
                            : ajusteModo === 'fijar'
                              ? 'Saldo exacto *'
                              : 'Cantidad *'}
                        </label>
                        <div className="flex items-center gap-2">
                          <motion.button
                            type="button"
                            whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                            onClick={() =>
                              setAjusteQty((q) =>
                                String(
                                  Math.max(
                                    !isReturnToStock && ajusteModo === 'fijar' ? 0 : 1,
                                    (parseInt(q, 10) || 0) - 1
                                  )
                                )
                              )
                            }
                            aria-label="Disminuir ajuste"
                            className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </motion.button>

                          <input
                            id="adj-cantidad"
                            type="number"
                            inputMode="numeric"
                            min={!isReturnToStock && ajusteModo === 'fijar' ? 0 : 1}
                            value={ajusteQty}
                            onChange={(e) => setAjusteQty(e.target.value)}
                            className="w-full min-h-[48px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-2xl font-bold text-center text-slate-900 tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                          />

                          <motion.button
                            type="button"
                            whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                            onClick={() =>
                              setAjusteQty((q) => String((parseInt(q, 10) || 0) + 1))
                            }
                            aria-label="Aumentar ajuste"
                            className="min-w-[48px] min-h-[48px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </motion.button>
                        </div>
                        {skuPackSize && (isReturnToStock || ajusteModo !== 'fijar') && (
                          <div className="grid grid-cols-3 gap-2 pt-1">
                            {buildPackQuickSteps(skuPackSize, 3).map((step) => (
                              <button
                                key={step}
                                type="button"
                                onClick={() =>
                                  setAjusteQty((q) => String((parseInt(q, 10) || 0) + step))
                                }
                                className="min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 font-mono text-xs font-semibold cursor-pointer"
                              >
                                +{step}
                              </button>
                            ))}
                          </div>
                        )}
                      </div>

                      <div className="px-4 py-3 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1">
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-xs font-medium text-slate-600">Saldo final</span>
                          <div className="font-mono tabular-nums flex items-baseline gap-1.5">
                            {ajustePreview ? (
                              <>
                                <span
                                  className={`text-lg font-bold ${
                                    ajustePreview.nextSaldo < 0 ? 'text-rose-700' : 'text-slate-900'
                                  }`}
                                >
                                  {ajustePreview.nextSaldo} pzs
                                </span>
                                <span className="text-xs text-slate-500">
                                  ({ajustePreview.delta >= 0 ? '+' : ''}
                                  {ajustePreview.delta})
                                </span>
                              </>
                            ) : (
                              <span className="text-base font-bold">—</span>
                            )}
                          </div>
                        </div>
                        {ajustePreview && ajustePreview.nextSaldo > locator.cantidadInicial && (
                          <p className="text-xs font-medium text-amber-700">
                            Supera la cantidad inicial ({locator.cantidadInicial} pzs).
                          </p>
                        )}
                      </div>

                      {isReturnToStock && (
                        <div className="space-y-1.5">
                          <label
                            htmlFor="adj-ref"
                            className="text-xs font-semibold text-slate-700 block"
                          >
                            Pedido o folio de origen *
                          </label>
                          <input
                            id="adj-ref"
                            type="text"
                            required
                            autoComplete="off"
                            autoCorrect="off"
                            spellCheck={false}
                            value={ajusteRef}
                            onBlur={() => setAjusteRef((v) => v.trim().toUpperCase())}
                            onChange={(e) => setAjusteRef(e.target.value)}
                            placeholder="Ej. PED-39665 o DEV-102"
                            className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
                          />
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <label
                          htmlFor="adj-obs"
                          className="text-xs font-semibold text-slate-700 block"
                        >
                          {isReturnToStock ? 'Motivo de la devolución *' : 'Motivo *'}
                        </label>
                        <input
                          id="adj-obs"
                          type="text"
                          value={ajusteNotes}
                          onChange={(e) => setAjusteNotes(e.target.value)}
                          placeholder={
                            isReturnToStock
                              ? 'Ej. Pedido cancelado, cajas selladas'
                              : 'Ej. Conteo físico o merma'
                          }
                          className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                        />
                      </div>

                      {!isReturnToStock &&
                        (showAjusteRef || ajusteRef.length > 0 ? (
                          <div className="space-y-1.5">
                            <div className="flex items-center justify-between">
                              <label
                                htmlFor="adj-ref"
                                className="text-xs font-semibold text-slate-700"
                              >
                                Referencia
                              </label>
                              <button
                                type="button"
                                onClick={() => {
                                  setAjusteRef('');
                                  setShowAjusteRef(false);
                                }}
                                className="text-xs text-slate-500 hover:text-slate-800 underline cursor-pointer"
                              >
                                Quitar
                              </button>
                            </div>
                            <input
                              id="adj-ref"
                              type="text"
                              autoFocus
                              autoComplete="off"
                              autoCorrect="off"
                              spellCheck={false}
                              value={ajusteRef}
                              onChange={(e) => setAjusteRef(e.target.value)}
                              placeholder="Ej. INV-04"
                              className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                            />
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setShowAjusteRef(true)}
                            className="text-xs font-medium text-slate-500 hover:text-slate-900 cursor-pointer"
                          >
                            + Agregar referencia (opcional)
                          </button>
                        ))}

                      <div className="space-y-2">
                        <div
                          className={`p-3 rounded-xl border ${
                            isReturnToStock
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-950'
                              : 'bg-slate-50 border-slate-200 text-slate-900'
                          }`}
                        >
                          <Checkbox
                            checked={confirmedReturnPhysical}
                            onChange={setConfirmedReturnPhysical}
                            label={
                              isReturnToStock
                                ? 'Confirmo que recibí y conté físicamente las piezas en esta ubicación.'
                                : ajusteModo === 'restar'
                                  ? 'Confirmo haber verificado físicamente la merma, daño o faltante.'
                                  : `Confirmo que el conteo físico exacto es ${Number.isInteger(parsedAjusteQty) && parsedAjusteQty >= 0 ? parsedAjusteQty : 0} pzs.`
                            }
                          />
                        </div>
                        {ajustePreview && ajustePreview.nextSaldo > locator.cantidadInicial && (
                          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
                            <Checkbox
                              checked={confirmedReturnOverInitial}
                              onChange={setConfirmedReturnOverInitial}
                              label={`Verifiqué que el saldo (${ajustePreview.nextSaldo}) supere la cantidad inicial (${locator.cantidadInicial}).`}
                            />
                          </div>
                        )}
                        {ajustePreview && ajustePreview.nextSaldo === 0 && (
                          <div className="p-3 rounded-xl bg-amber-50 border border-amber-200 text-amber-950">
                            <Checkbox
                              checked={confirmedReturnOverInitial}
                              onChange={setConfirmedReturnOverInitial}
                              tone="danger"
                              label="Confirmo que este ajuste dejará el localizador agotado (0 pzs)."
                            />
                          </div>
                        )}
                      </div>

                      <motion.button
                        type="submit"
                        disabled={
                          submitting ||
                          !confirmedReturnPhysical ||
                          (Boolean(ajustePreview) &&
                            (ajustePreview!.nextSaldo > locator.cantidadInicial ||
                              ajustePreview!.nextSaldo === 0) &&
                            !confirmedReturnOverInitial)
                        }
                        whileTap={{ scale: 0.98 }}
                        className={`w-full min-h-[52px] px-5 rounded-xl disabled:opacity-50 text-white text-sm sm:text-base font-bold cursor-pointer ${
                          isReturnToStock
                            ? 'bg-emerald-700 hover:bg-emerald-800'
                            : 'bg-slate-900 hover:bg-slate-800'
                        }`}
                      >
                        {isReturnToStock
                          ? `Registrar devolución (+${Number.isInteger(parsedAjusteQty) && parsedAjusteQty > 0 ? parsedAjusteQty : 0} pzs)`
                          : ajusteButtonLabel}
                      </motion.button>
                    </form>
                  )}
                </section>
              )}
            </motion.div>

            {/* 3. Movimientos: lectura rápida de Mayor a Menor importancia */}
            <motion.section
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.26, delay: 0.04, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-7 lg:col-start-1 lg:row-start-2 glass-panel rounded-3xl p-6 space-y-4"
            >
              <div className="flex items-baseline justify-between gap-2">
                <h2 className="type-h3 text-slate-900">
                  Movimientos
                </h2>
                {currentUser && (
                  <span className="font-mono text-xs text-slate-400 tabular-nums">
                    {movements.length}
                  </span>
                )}
              </div>

              {!currentUser ? (
                <div className="py-5 px-3 text-center border-t border-slate-100 space-y-2">
                  <p className="text-sm text-slate-600">
                    Por seguridad, los pedidos, observaciones y nombres de operadores solo se muestran al iniciar sesión.
                  </p>
                  <button
                    type="button"
                    onClick={onRequestLogin}
                    className="min-h-[40px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <LogIn className="w-3.5 h-3.5" />
                    <span>Iniciar sesión</span>
                  </button>
                </div>
              ) : movements.length === 0 ? (
                <p className="text-sm text-slate-500 py-5 text-center border-t border-slate-100">
                  Sin movimientos todavía.
                </p>
              ) : (
                <div className="divide-y divide-slate-100 border-t border-slate-100">
                  {movements.map((mov) => {
                    const isPositive = mov.cantidad > 0;
                    const formattedDelta = isPositive ? `+${mov.cantidad}` : `${mov.cantidad}`;
                    const deltaColor =
                      mov.tipo === 'ajuste'
                        ? isPositive
                          ? 'text-emerald-700'
                          : 'text-amber-700'
                        : 'text-blue-700';

                    return (
                      <div key={mov.id} className="py-3.5 flex items-start gap-4">
                        {/* 1° más importante: Cantidad que cambió */}
                        <div className="w-20 shrink-0 pt-0.5">
                          <span className={`font-mono text-base sm:text-lg font-bold tabular-nums leading-none block ${deltaColor}`}>
                            {formattedDelta}
                          </span>
                          <span className="text-[11px] font-medium text-slate-400">
                            {Math.abs(mov.cantidad) === 1 ? 'pza' : 'pzs'}
                          </span>
                        </div>

                        {/* 2° Pedido/Motivo + 3° Quién y cuándo */}
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <p className="text-sm font-semibold text-slate-900 break-words leading-snug">
                            {mov.tipo === 'ajuste' ? 'Ajuste' : 'Pedido'}{' '}
                            <span className="font-mono font-bold">{mov.pedido}</span>
                          </p>
                          {mov.observaciones && (
                            <p className="text-xs text-slate-600 leading-snug">
                              {mov.observaciones}
                            </p>
                          )}
                          <p className="text-xs text-slate-400">
                            {mov.usuarioNombre}
                            <span aria-hidden="true"> · </span>
                            <span className="font-mono tabular-nums">{formatMovementDate(mov.createdAt)}</span>
                          </p>
                        </div>

                        {/* 2° Saldo resultante */}
                        <div className="text-right shrink-0 pt-0.5 font-mono tabular-nums">
                          <span className="text-xs text-slate-400">{mov.saldoAnterior} → </span>
                          <span className="text-sm sm:text-base font-bold text-slate-900">
                            {mov.saldoResultante}
                          </span>
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </motion.section>
          </div>
        )}
      </main>

      {currentUser && (
        <ZeroStockActionModal
          open={zeroStockModalOpen}
          locator={locator}
          siblingLocators={siblingLocators}
          justDepleted={zeroStockJustDepleted}
          onClose={() => {
            setZeroStockModalOpen(false);
            setZeroStockJustDepleted(false);
          }}
          onSubmit={handleZeroStockSubmit}
        />
      )}
    </div>
  );
}
