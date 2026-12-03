import { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowLeft,
  Calendar,
  History,
  Layers,
  LogIn,
  Minus,
  Package,
  PackageX,
  Pencil,
  Plus,
  QrCode,
  RefreshCw,
  ScanLine,
  SlidersHorizontal,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { warehouseRepository } from '../repositories/supabaseWarehouseAdapter';
import type {
  AdjustmentMode,
  Locator,
  LocatorMovement,
  UserProfile,
} from '../types/warehouse';
import { getExpirationStatus } from '../utils/expiration';
import { getRoleLabel, getRolePermissions, type RolePermissions } from '../utils/roles';
import { extractBayNumber } from '../utils/validation';
import { Badge, Breadcrumb, Checkbox, EmptyState } from './ui/Primitives';

interface MarbeteDigitalViewProps {
  locatorId: string;
  currentUser: UserProfile | null;
  permissions?: RolePermissions | null;
  onBackToWorkspace?: () => void;
  onRequestLogin: () => void;
  onOpenScanner?: () => void;
  onEditLocator?: (locator: Locator) => void;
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
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function MarbeteDigitalView({
  locatorId,
  currentUser,
  permissions: permissionsProp,
  onBackToWorkspace,
  onRequestLogin,
  onOpenScanner,
  onEditLocator,
  onDeleteLocator,
  onShowQr,
  onLocatorUpdated,
  onDirtyStateChange,
  onNotify,
}: MarbeteDigitalViewProps) {
  const [locator, setLocator] = useState<Locator | null>(null);
  const [movements, setMovements] = useState<LocatorMovement[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const resolvedPermissions =
    permissionsProp ?? (currentUser ? getRolePermissions(currentUser.role) : null);
  const canAdjustStock = resolvedPermissions?.canAdjustStock ?? false;
  const canEditLocators = resolvedPermissions?.canEditLocators ?? false;
  const canDeleteLocators = resolvedPermissions?.canDeleteLocators ?? false;
  const canGenerateQr = resolvedPermissions?.canGenerateQr ?? false;

  const [operationTab, setOperationTab] = useState<'descuento' | 'ajuste'>('descuento');

  // Formulario de descuento
  const [pedido, setPedido] = useState('');
  const [discountQty, setDiscountQty] = useState('1');
  const [discountNotes, setDiscountNotes] = useState('');
  const [confirmedExpiredPick, setConfirmedExpiredPick] = useState(false);

  // Formulario de ajuste
  const [ajusteModo, setAjusteModo] = useState<AdjustmentMode>('sumar');
  const [ajusteQty, setAjusteQty] = useState('1');
  const [ajusteRef, setAjusteRef] = useState('');
  const [ajusteNotes, setAjusteNotes] = useState('');

  const [formError, setFormError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [shaking, setShaking] = useState(false);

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

  const loadMarbete = useCallback(
    async (manual = false) => {
      setLoading(true);
      setLoadError(null);
      try {
        const data = currentUser
          ? await warehouseRepository.fetchMarbete(locatorId)
          : await warehouseRepository.fetchPublicMarbete(locatorId);
        setLocator(data.locator);
        setMovements(data.movements);
        onLocatorUpdatedRef.current?.(data.locator);
        if (manual) {
          onNotifyRef.current('info', `Marbete ${data.locator.ubicacion} actualizado.`);
        }
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'No se pudo cargar el marbete del localizador.'
        );
      } finally {
        setLoading(false);
      }
    },
    [locatorId, currentUser]
  );

  useEffect(() => {
    setLoading(true);
    setLoadError(null);
    const unsubscribe = warehouseRepository.subscribeMarbete(
      locatorId,
      !currentUser,
      (data) => {
        setLocator(data.locator);
        setMovements(data.movements);
        onLocatorUpdatedRef.current?.(data.locator);
        setLoading(false);
      },
      (err) => {
        setLoadError(
          err.message || 'No se pudo cargar el marbete del localizador.'
        );
        setLoading(false);
      }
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
    setConfirmedExpiredPick(false);
    setFormError(null);
  };

  const handleClearAdjustmentDraft = () => {
    setAjusteQty(defaultAjusteQty);
    setAjusteRef('');
    setAjusteNotes('');
    setFormError(null);
  };

  const expirationInfo = locator ? getExpirationStatus(locator.caducidad) : null;

  const parsedDiscountQty = discountQty.trim() === '' ? NaN : Number(discountQty);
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
      setFormError('Ingresa un número de pedido válido (mínimo 2 caracteres).');
      setShaking(true);
      return;
    }
    if (!Number.isInteger(parsedDiscountQty) || parsedDiscountQty < 1) {
      setFormError('La cantidad a descontar debe ser un número entero mayor o igual a 1.');
      setShaking(true);
      return;
    }
    if (parsedDiscountQty > locator.saldoActual) {
      setFormError(
        `No puedes surtir ${parsedDiscountQty} piezas porque el saldo actual es ${locator.saldoActual}.`
      );
      setShaking(true);
      return;
    }
    if (expirationInfo?.status === 'expired' && !confirmedExpiredPick) {
      setFormError(
        'Este lote está caducado. Marca la casilla de autorización antes de registrar el descuento.'
      );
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
      setConfirmedExpiredPick(false);
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(40);
      }
      onNotifyRef.current(
        'success',
        `Descuento aplicado (-${parsedDiscountQty} pzs). Saldo: ${result.locator.saldoActual} pzs.`
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'No se pudo registrar el descuento.';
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
          ? 'Ingresa un saldo físico entero mayor o igual a 0.'
          : 'Ingresa una cantidad entera mayor o igual a 1.'
      );
      setShaking(true);
      return;
    }
    if (ajustePreview && ajustePreview.nextSaldo < 0) {
      setFormError('El ajuste no puede dejar el saldo en negativo.');
      setShaking(true);
      return;
    }
    if (ajustePreview && ajustePreview.delta === 0) {
      setFormError('El saldo resultante es igual al saldo actual.');
      setShaking(true);
      return;
    }
    if (ajusteNotes.trim().length < 3) {
      setFormError('Describe el motivo del ajuste en observaciones (mínimo 3 caracteres).');
      setShaking(true);
      return;
    }

    setSubmitting(true);
    try {
      const result = await warehouseRepository.registerMovement(locator.id, {
        tipo: 'ajuste',
        ajusteModo,
        cantidad: parsedAjusteQty,
        pedido: ajusteRef.trim() || undefined,
        observaciones: ajusteNotes.trim(),
      });
      setLocator(result.locator);
      setMovements((prev) => [result.movement, ...prev]);
      onLocatorUpdatedRef.current?.(result.locator);
      setAjusteQty('1');
      setAjusteRef('');
      setAjusteNotes('');
      if (typeof navigator !== 'undefined' && 'vibrate' in navigator) {
        navigator.vibrate?.(40);
      }
      onNotifyRef.current(
        'success',
        `Ajuste aplicado. Nuevo saldo en ${result.locator.ubicacion}: ${result.locator.saldoActual} pzs.`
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

  const bayNumber = locator ? extractBayNumber(locator.ubicacion) : 0;

  return (
    <div className="min-h-screen warehouse-mesh pb-12">
      <header className="sticky top-0 z-30 glass-surface border-b border-slate-200/80">
        <div className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 h-14 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            {currentUser && onBackToWorkspace ? (
              <button
                type="button"
                onClick={onBackToWorkspace}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Rack A</span>
              </button>
            ) : (
              <span className="text-sm sm:text-base font-display font-bold tracking-tight text-slate-900 whitespace-nowrap shrink-0">
                Marbete Digital Picking
              </span>
            )}

            {locator && (
              <span className="font-mono text-sm font-bold text-blue-700 truncate">
                {locator.ubicacion}
              </span>
            )}
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {currentUser && onOpenScanner && (
              <button
                type="button"
                onClick={onOpenScanner}
                aria-label="Escanear siguiente QR"
                className="min-h-[40px] px-3 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ScanLine className="w-4 h-4" />
                <span>Escanear</span>
              </button>
            )}

            <button
              type="button"
              onClick={() => void loadMarbete(true)}
              aria-label="Actualizar marbete"
              className="min-w-[40px] min-h-[40px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
            >
              <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {currentUser && canGenerateQr && locator && onShowQr && (
              <button
                type="button"
                onClick={() => onShowQr(locator)}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <QrCode className="w-4 h-4" />
                <span className="hidden sm:inline">QR</span>
              </button>
            )}

            {canEditLocators && locator && onEditLocator && (
              <button
                type="button"
                onClick={() => onEditLocator(locator)}
                className="min-h-[40px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Pencil className="w-4 h-4" />
                <span className="hidden sm:inline">Editar</span>
              </button>
            )}

            {canDeleteLocators && locator && onDeleteLocator && (
              <button
                type="button"
                onClick={() => onDeleteLocator(locator)}
                aria-label={`Borrar localizador ${locator.ubicacion}`}
                className="min-h-[40px] px-3 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span className="hidden sm:inline">Borrar</span>
              </button>
            )}

            {!currentUser && (
              <button
                type="button"
                onClick={onRequestLogin}
                className="min-h-[40px] px-3.5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <LogIn className="w-4 h-4" />
                <span>Iniciar sesión</span>
              </button>
            )}
          </div>
        </div>
      </header>

      <main className="w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 pt-4 sm:pt-6 space-y-4">
        {currentUser && onBackToWorkspace && locator && (
          <Breadcrumb
            items={[
              { label: 'Rack A', onClick: onBackToWorkspace },
              ...(bayNumber > 0
                ? [{ label: `Columna A-${String(bayNumber).padStart(2, '0')}`, mono: true }]
                : []),
              { label: locator.ubicacion, mono: true },
            ]}
          />
        )}

        {loading && !locator ? (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start" aria-busy="true" aria-label="Cargando marbete digital">
            <div className="lg:col-span-7 space-y-5">
              <div className="bg-white rounded-3xl border border-slate-200/90 overflow-hidden">
                <div className="bg-slate-900 p-6 flex items-end justify-between gap-4">
                  <div className="space-y-2.5">
                    <div className="h-3.5 w-44 rounded-md skeleton-shimmer-dark" />
                    <div className="h-9 w-32 rounded-lg skeleton-shimmer-dark" />
                  </div>
                  <div className="space-y-2 flex flex-col items-end">
                    <div className="h-3 w-32 rounded-md skeleton-shimmer-dark" />
                    <div className="h-11 w-24 rounded-lg skeleton-shimmer-dark" />
                  </div>
                </div>
                <div className="p-5 sm:p-6 divide-y divide-slate-100">
                  {[1, 2, 3, 4, 5].map((row) => (
                    <div key={row} className="py-3.5 first:pt-0 last:pb-0 flex items-center justify-between gap-4">
                      <div className="h-4 w-28 rounded-md skeleton-shimmer" />
                      <div className="h-4 w-32 rounded-md skeleton-shimmer" />
                    </div>
                  ))}
                </div>
              </div>
            </div>
            <div className="lg:col-span-5 bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 space-y-4">
              <div className="h-3.5 w-48 rounded-md skeleton-shimmer" />
              <div className="h-6 w-56 rounded-md skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
              <div className="h-12 w-full rounded-xl skeleton-shimmer" />
            </div>
          </div>
        ) : loadError || !locator ? (
          <div className="max-w-lg mx-auto">
            <EmptyState
              icon={<PackageX className="w-6 h-6" />}
              title="Localizador no disponible"
              description={loadError || 'No se encontró el marbete solicitado en Rack A.'}
              actionLabel={currentUser && onBackToWorkspace ? 'Ir a Rack A' : 'Iniciar sesión'}
              onAction={currentUser && onBackToWorkspace ? onBackToWorkspace : onRequestLogin}
            />
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 space-y-5">
              <motion.section
                initial={{ opacity: 0, y: 20 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                className="bg-white rounded-3xl border border-slate-200/90 overflow-hidden"
              >
                <div
                  className={`text-white p-6 flex flex-wrap items-end justify-between gap-5 ${
                    locator.saldoActual === 0 ? 'bg-rose-950' : 'bg-slate-900'
                  }`}
                >
                  <div>
                    <p className="text-xs font-medium text-blue-200">
                      Verificación física · Rack {locator.rack}
                    </p>
                    <h1 className="font-mono text-3xl sm:text-4xl font-bold tracking-tight mt-1">
                      {locator.ubicacion}
                    </h1>
                    <p className="font-mono text-xs sm:text-sm text-slate-300 mt-1.5">
                      {[
                        locator.sku,
                        locator.talla ? `Talla ${locator.talla}` : '',
                        locator.lote ? `Lote ${locator.lote}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ')}
                    </p>
                  </div>

                  <div className="text-left sm:text-right">
                    <p className="text-xs text-slate-300">
                      {locator.saldoActual === 0 ? 'Sin saldo disponible' : 'Saldo actual disponible'}
                    </p>
                    <p className="font-mono text-4xl sm:text-5xl font-bold tabular-nums leading-none mt-1">
                      {locator.saldoActual}
                      <span className="text-sm font-normal text-slate-300 ml-1.5">pzs</span>
                    </p>
                  </div>
                </div>

                {(locator.saldoActual === 0 || (expirationInfo && expirationInfo.status !== 'ok')) && (
                  <div
                    role="alert"
                    className={`px-5 py-3 border-b text-xs font-semibold flex items-center gap-2 ${
                      locator.saldoActual === 0 || expirationInfo?.status === 'expired'
                        ? 'bg-rose-50 border-rose-200 text-rose-800'
                        : 'bg-amber-50 border-amber-200 text-amber-900'
                    }`}
                  >
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>
                      {locator.saldoActual === 0
                        ? 'Localizador agotado (0 pzs). No permite descuentos.'
                        : expirationInfo?.status === 'expired'
                          ? `${locator.lote ? `Lote ${locator.lote}` : 'Producto'} caducado (${locator.caducidad}). Requiere autorización antes de surtir.`
                          : `Prioridad FEFO: ${expirationInfo?.label} (${locator.caducidad}).`}
                    </span>
                  </div>
                )}

                <div className="p-5 sm:p-6 divide-y divide-slate-100">
                  <div className="py-3 first:pt-0 flex items-center justify-between gap-4">
                    <span className="text-xs sm:text-sm text-slate-500 flex items-center gap-2">
                      <Package className="w-4 h-4 text-slate-400 shrink-0" />
                      Clave (SKU)
                    </span>
                    <span className="font-mono text-sm sm:text-base font-bold text-blue-700 text-right">
                      {locator.sku}
                    </span>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <span className="text-xs sm:text-sm text-slate-500 flex items-center gap-2">
                      <Layers className="w-4 h-4 text-slate-400 shrink-0" />
                      Lote y Talla
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold text-right ${
                        locator.lote || locator.talla ? 'text-slate-900' : 'text-slate-400 font-normal'
                      }`}
                    >
                      {[
                        locator.lote ? `Lote ${locator.lote}` : '',
                        locator.talla ? `Talla ${locator.talla}` : '',
                      ]
                        .filter(Boolean)
                        .join(' · ') || 'No aplica'}
                    </span>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <span className="text-xs sm:text-sm text-slate-500 flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                      Caducidad
                    </span>
                    <span
                      className={`font-mono text-sm font-semibold tabular-nums flex items-center gap-2 ${
                        locator.caducidad ? 'text-slate-900' : 'text-slate-400 font-normal'
                      }`}
                    >
                      {locator.caducidad || 'No aplica'}
                      {expirationInfo && expirationInfo.status !== 'ok' && (
                        <Badge tone={expirationInfo.status === 'expired' ? 'danger' : 'warning'}>
                          {expirationInfo.label}
                        </Badge>
                      )}
                    </span>
                  </div>

                  <div className="py-3 flex items-center justify-between gap-4">
                    <span className="text-xs sm:text-sm text-slate-500">Cantidad inicial</span>
                    <span className="font-mono text-sm font-semibold text-slate-900 tabular-nums">
                      {locator.cantidadInicial} pzs
                    </span>
                  </div>

                  <div className="py-3 last:pb-0 flex items-center justify-between gap-4">
                    <span className="text-xs sm:text-sm text-slate-500 flex items-center gap-2">
                      <UserCheck className="w-4 h-4 text-slate-400 shrink-0" />
                      Responsable fijo
                    </span>
                    <span className="text-sm font-semibold text-slate-900 text-right">
                      {locator.responsableFijo}
                    </span>
                  </div>

                  {locator.descripcion && (
                    <div className="pt-4">
                      <p className="text-xs font-semibold text-slate-500 mb-1">
                        Descripción del producto
                      </p>
                      <p className="text-sm text-slate-700 leading-relaxed">
                        {locator.descripcion}
                      </p>
                    </div>
                  )}
                </div>
              </motion.section>

              <motion.section
                initial={{ opacity: 0, y: 22 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.3, delay: 0.05, ease: [0.16, 1, 0.3, 1] }}
                className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center gap-2.5">
                  <History className="w-5 h-5 text-slate-600" />
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      Bitácora de movimientos ({movements.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      Registro inmutable de descuentos y ajustes
                    </p>
                  </div>
                </div>

                {movements.length === 0 ? (
                  <p className="text-sm text-slate-500 py-5 text-center border-t border-slate-100">
                    Sin movimientos registrados todavía. El saldo coincide con la cantidad inicial.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 border-t border-slate-100">
                    {movements.map((mov, idx) => {
                      const isPositive = mov.cantidad > 0;
                      const formattedDelta = isPositive ? `+${mov.cantidad}` : `${mov.cantidad}`;
                      return (
                        <motion.div
                          key={mov.id}
                          initial={{ opacity: 0, y: 12 }}
                          animate={{ opacity: 1, y: 0 }}
                          transition={{
                            duration: 0.22,
                            delay: Math.min(idx * 0.035, 0.22),
                            ease: [0.16, 1, 0.3, 1],
                          }}
                          className="py-4 space-y-2"
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
                              <Badge tone={mov.tipo === 'ajuste' ? 'neutral' : 'info'}>
                                {mov.tipo === 'ajuste' ? 'Ajuste' : 'Descuento'}
                              </Badge>
                              <span className="text-xs font-medium text-slate-500">Pedido: </span>
                              <span className="font-mono text-sm text-slate-900">{mov.pedido}</span>
                            </div>

                            <div className="font-mono text-sm font-bold tabular-nums">
                              <span className={isPositive ? 'text-emerald-700' : 'text-blue-700'}>
                                {formattedDelta} pzs
                              </span>
                              <span aria-hidden="true" className="text-slate-300 mx-1.5">
                                ·
                              </span>
                              <span className="text-xs font-semibold text-slate-700">
                                {mov.saldoAnterior} → {mov.saldoResultante}
                              </span>
                            </div>
                          </div>

                          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1 text-xs text-slate-600">
                            <p>
                              Registrado por:{' '}
                              <span className="font-semibold text-slate-800">
                                {mov.usuarioNombre}
                              </span>
                            </p>
                            <p>
                              Responsable fijo del localizador:{' '}
                              <span className="font-semibold text-slate-800">
                                {mov.responsableFijoSnapshot}
                              </span>
                            </p>
                          </div>

                          <div className="text-xs text-slate-500">
                            <span className="font-mono tabular-nums">
                              Fecha y hora: {formatMovementDate(mov.createdAt)}
                            </span>
                          </div>

                          {mov.observaciones && (
                            <p className="text-xs text-slate-700 pt-0.5">
                              <span className="font-semibold text-slate-600">Observaciones:</span>{' '}
                              {mov.observaciones}
                            </p>
                          )}
                        </motion.div>
                      );
                    })}
                  </div>
                )}
              </motion.section>
            </div>

            {/* Columna derecha: Operación */}
            <motion.div
              initial={{ opacity: 0, y: 22 }}
              animate={{
                opacity: 1,
                y: 0,
                x: shaking ? [0, -6, 6, -4, 4, 0] : 0,
              }}
              transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
              className="lg:col-span-5 lg:sticky lg:top-20 space-y-4"
            >
              {!currentUser ? (
                <section className="bg-white rounded-3xl border border-slate-200/90 p-6 space-y-4">
                  <div>
                    <p className="text-xs font-semibold text-blue-700">Solo visualización</p>
                    <h2 className="text-lg font-bold text-slate-900 mt-1">
                      Consulta pública del marbete
                    </h2>
                    <p className="text-sm text-slate-600 mt-2 leading-relaxed">
                      Estás viendo este localizador sin una sesión iniciada. Puedes consultar el
                      saldo disponible, los datos maestros y la bitácora.
                    </p>
                  </div>

                  <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 text-xs text-slate-600 space-y-1.5">
                    <p>
                      <strong className="text-slate-900">Picker:</strong> permite registrar
                      descuentos de piezas por pedido.
                    </p>
                    <p>
                      <strong className="text-slate-900">Admin / Supervisor / Gerente / Mesa de Control:</strong>{' '}
                      permite descontar, aplicar ajustes de saldo y editar datos del localizador.
                    </p>
                  </div>

                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={onRequestLogin}
                    className="w-full min-h-[50px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <LogIn className="w-4 h-4" />
                    <span>Iniciar sesión para operar</span>
                  </motion.button>
                </section>
              ) : (
                <section className="bg-white rounded-3xl border border-slate-200/90 p-5 sm:p-6 space-y-5">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <p className="text-xs text-slate-500">
                        Operando como{' '}
                        <strong className="font-semibold text-slate-900">
                          {currentUser.displayName}
                        </strong>{' '}
                        <span aria-hidden="true">·</span>{' '}
                        <span className="font-semibold text-blue-700">
                          {getRoleLabel(currentUser.role)}
                        </span>
                      </p>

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
                          Limpiar borrador
                        </button>
                      )}
                    </div>
                    <h2 className="text-lg font-bold text-slate-900">
                      {operationTab === 'ajuste'
                        ? 'Reajuste de saldo (Supervisión)'
                        : 'Registrar descuento de piezas'}
                    </h2>
                    {hasUnsavedDiscount && (
                      <p className="text-xs font-medium text-amber-700">
                        Descuento pendiente de guardar · guarda o limpia antes de cambiar de localizador
                      </p>
                    )}
                  </div>

                  {canAdjustStock && (
                    <div
                      role="tablist"
                      aria-label="Tipo de movimiento"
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
                        className={`relative min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          operationTab === 'descuento'
                            ? 'text-slate-900'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {operationTab === 'descuento' && (
                          <motion.span
                            layoutId="marbeteOpTab"
                            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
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
                        className={`relative min-h-[42px] px-3 rounded-lg text-xs sm:text-sm font-semibold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap cursor-pointer ${
                          operationTab === 'ajuste'
                            ? 'text-slate-900'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {operationTab === 'ajuste' && (
                          <motion.span
                            layoutId="marbeteOpTab"
                            transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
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
                      <div className="p-5 rounded-2xl bg-rose-50 border border-rose-200 text-center space-y-2">
                        <PackageX className="w-7 h-7 text-rose-600 mx-auto" />
                        <p className="text-sm font-bold text-rose-900">
                          Sin saldo disponible (0 pzs)
                        </p>
                        <p className="text-xs text-rose-800 leading-relaxed">
                          El sistema bloquea descuentos en ubicaciones agotadas para evitar saldos negativos.
                          {canAdjustStock
                            ? ' Cambia a la pestaña Ajuste si necesitas reabastecer.'
                            : ' Solicita reposición o ajuste a Supervisión / Mesa de Control.'}
                        </p>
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
                            value={pedido}
                            onBlur={() => setPedido((v) => v.trim().toUpperCase())}
                            onChange={(e) => setPedido(e.target.value)}
                            placeholder="Ej. PED-10428"
                            disabled={submitting}
                            className="w-full min-h-[46px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                          />
                        </div>

                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between">
                            <label
                              htmlFor="mov-cantidad"
                              className="text-xs font-semibold text-slate-700"
                            >
                              Piezas a descontar *
                            </label>
                            <span className="font-mono text-xs text-slate-500 tabular-nums">
                              Disponible: {locator.saldoActual}
                            </span>
                          </div>

                          <div className="flex items-center gap-2">
                            <motion.button
                              type="button"
                              whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                              disabled={submitting}
                              onClick={() =>
                                setDiscountQty((q) => String(Math.max(1, (parseInt(q, 10) || 1) - 1)))
                              }
                              aria-label="Disminuir cantidad"
                              className="min-w-[46px] min-h-[46px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center disabled:opacity-50 cursor-pointer"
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
                              className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-lg font-bold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20 disabled:bg-slate-50"
                            />

                            <motion.button
                              type="button"
                              whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                              disabled={submitting}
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
                              className="min-w-[46px] min-h-[46px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center disabled:opacity-50 cursor-pointer"
                            >
                              <Plus className="w-4 h-4" />
                            </motion.button>
                          </div>

                          <div className="grid grid-cols-3 gap-2 pt-1">
                            {[1, 5, 10].map((step) => (
                              <button
                                key={step}
                                type="button"
                                disabled={step > locator.saldoActual || submitting}
                                onClick={() => setDiscountQty(String(step))}
                                className="min-h-[38px] rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-800 font-mono text-xs font-semibold disabled:opacity-40 cursor-pointer"
                              >
                                {step} pzs
                              </button>
                            ))}
                          </div>
                        </div>

                        <div
                          className={`p-3.5 rounded-2xl border space-y-1 text-xs sm:text-sm ${
                            discountResultingBalance !== null && discountResultingBalance < 0
                              ? 'bg-rose-50 border-rose-200 text-rose-800'
                              : discountResultingBalance === 0
                                ? 'bg-amber-50 border-amber-200 text-amber-900'
                                : 'bg-slate-50 border-slate-200/80 text-slate-700'
                          }`}
                        >
                          <div className="flex items-center justify-between">
                            <span>Saldo resultante</span>
                            <span className="font-mono font-bold tabular-nums">
                              {discountResultingBalance === null
                                ? '—'
                                : `${locator.saldoActual} → ${discountResultingBalance} pzs`}
                            </span>
                          </div>
                          {discountResultingBalance !== null && discountResultingBalance < 0 && (
                            <p className="text-xs font-semibold text-rose-700">
                              Excede el saldo disponible por {Math.abs(discountResultingBalance)} pzs.
                            </p>
                          )}
                          {discountResultingBalance === 0 && (
                            <p className="text-xs font-medium text-amber-800">
                              Atención: este descuento dejará el localizador en 0 pzs (Agotado).
                            </p>
                          )}
                        </div>

                        {expirationInfo?.status === 'expired' && (
                          <div className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-rose-900">
                            <Checkbox
                              checked={confirmedExpiredPick}
                              onChange={setConfirmedExpiredPick}
                              tone="danger"
                              label={`Confirmo autorización de Supervisión para surtir este ${locator.lote ? `lote (${locator.lote})` : 'producto'} caducado (${locator.caducidad}).`}
                            />
                          </div>
                        )}

                        <div className="space-y-1.5">
                          <label
                            htmlFor="mov-obs"
                            className="text-xs font-semibold text-slate-700 block"
                          >
                            Observaciones (opcional)
                          </label>
                          <input
                            id="mov-obs"
                            type="text"
                            value={discountNotes}
                            onChange={(e) => setDiscountNotes(e.target.value)}
                            placeholder="Ej. Surtido completo de tarima"
                            disabled={submitting}
                            className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                          />
                        </div>

                        <motion.button
                          type="submit"
                          disabled={
                            submitting ||
                            (discountResultingBalance !== null && discountResultingBalance < 0) ||
                            (expirationInfo?.status === 'expired' && !confirmedExpiredPick)
                          }
                          whileTap={{ scale: 0.98 }}
                          className="w-full min-h-[50px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                        >
                          {submitting ? 'Registrando...' : 'Registrar descuento'}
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
                          {(
                            [
                              { id: 'sumar', label: 'Sumar (+)' },
                              { id: 'restar', label: 'Restar (-)' },
                              { id: 'fijar', label: 'Fijar saldo' },
                            ] as const
                          ).map((mode) => (
                            <button
                              key={mode.id}
                              type="button"
                              onClick={() => {
                                setAjusteModo(mode.id);
                                if (mode.id === 'fijar') {
                                  setAjusteQty(String(locator.saldoActual));
                                } else {
                                  setAjusteQty('1');
                                }
                              }}
                              className={`min-h-[40px] px-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                                ajusteModo === mode.id
                                  ? 'bg-slate-900 text-white'
                                  : 'text-slate-700 hover:bg-white'
                              }`}
                            >
                              {mode.label}
                            </button>
                          ))}
                        </div>
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="adj-cantidad"
                          className="text-xs font-semibold text-slate-700 block"
                        >
                          {ajusteModo === 'fijar'
                            ? 'Nuevo saldo físico exacto *'
                            : 'Cantidad del ajuste *'}
                        </label>
                        <div className="flex items-center gap-2">
                          <motion.button
                            type="button"
                            whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                            onClick={() =>
                              setAjusteQty((q) =>
                                String(
                                  Math.max(
                                    ajusteModo === 'fijar' ? 0 : 1,
                                    (parseInt(q, 10) || 0) - 1
                                  )
                                )
                              )
                            }
                            aria-label="Disminuir ajuste"
                            className="min-w-[46px] min-h-[46px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center cursor-pointer"
                          >
                            <Minus className="w-4 h-4" />
                          </motion.button>

                          <input
                            id="adj-cantidad"
                            type="number"
                            inputMode="numeric"
                            min={ajusteModo === 'fijar' ? 0 : 1}
                            value={ajusteQty}
                            onChange={(e) => setAjusteQty(e.target.value)}
                            className="w-full min-h-[46px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-lg font-bold text-center tabular-nums focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                          />

                          <motion.button
                            type="button"
                            whileTap={{ scaleX: 1.05, scaleY: 0.92 }}
                            onClick={() =>
                              setAjusteQty((q) => String((parseInt(q, 10) || 0) + 1))
                            }
                            aria-label="Aumentar ajuste"
                            className="min-w-[46px] min-h-[46px] rounded-xl tactile-pad text-slate-800 flex items-center justify-center cursor-pointer"
                          >
                            <Plus className="w-4 h-4" />
                          </motion.button>
                        </div>
                      </div>

                      <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1 text-xs sm:text-sm">
                        <div className="flex items-center justify-between">
                          <span className="text-slate-600">Saldo tras ajuste</span>
                          <span
                            className={`font-mono font-bold tabular-nums ${
                              ajustePreview && ajustePreview.nextSaldo < 0
                                ? 'text-rose-700'
                                : 'text-slate-900'
                            }`}
                          >
                            {ajustePreview
                              ? `${ajustePreview.nextSaldo} pzs (${ajustePreview.delta >= 0 ? '+' : ''}${ajustePreview.delta})`
                              : '—'}
                          </span>
                        </div>
                        {ajustePreview && ajustePreview.nextSaldo > locator.cantidadInicial && (
                          <p className="text-xs font-medium text-amber-700">
                            Nota: supera la cantidad inicial registrada ({locator.cantidadInicial} pzs).
                          </p>
                        )}
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="adj-ref"
                          className="text-xs font-semibold text-slate-700 block"
                        >
                          Folio o referencia (opcional)
                        </label>
                        <input
                          id="adj-ref"
                          type="text"
                          value={ajusteRef}
                          onChange={(e) => setAjusteRef(e.target.value)}
                          placeholder="Ej. INV-CICLICO-04"
                          className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white font-mono text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                        />
                      </div>

                      <div className="space-y-1.5">
                        <label
                          htmlFor="adj-obs"
                          className="text-xs font-semibold text-slate-700 block"
                        >
                          Motivo del ajuste *
                        </label>
                        <input
                          id="adj-obs"
                          type="text"
                          value={ajusteNotes}
                          onChange={(e) => setAjusteNotes(e.target.value)}
                          placeholder="Ej. Conteo físico cíclico / devolución"
                          className="w-full min-h-[44px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm focus:outline-none focus:ring-2 focus:ring-blue-600/20"
                        />
                      </div>

                      <motion.button
                        type="submit"
                        disabled={submitting}
                        whileTap={{ scale: 0.98 }}
                        className="w-full min-h-[50px] px-5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
                      >
                        {submitting ? 'Aplicando...' : 'Aplicar ajuste'}
                      </motion.button>
                    </form>
                  )}
                </section>
              )}
            </motion.div>
          </div>
        )}
      </main>
    </div>
  );
}
