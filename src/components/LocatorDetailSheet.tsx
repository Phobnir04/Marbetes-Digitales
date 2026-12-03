import { useEffect } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  Calendar,
  Copy,
  FileText,
  Layers,
  Package,
  Pencil,
  QrCode,
  Trash2,
  UserCheck,
  X,
} from 'lucide-react';
import type { Locator } from '../types/warehouse';
import { getExpirationStatus } from '../utils/expiration';
import { buildLocatorQrUrl } from '../utils/qrUrl';
import { Badge } from './ui/Primitives';

interface LocatorDetailSheetProps {
  locator: Locator | null;
  canEdit: boolean;
  canDelete?: boolean;
  canGenerateQr: boolean;
  onClose: () => void;
  onEdit: (locator: Locator) => void;
  onDuplicate?: (locator: Locator) => void;
  onDelete?: (locator: Locator) => void;
  onShowQr: (locator: Locator) => void;
  onOpenMarbete?: (locator: Locator) => void;
}

export function LocatorDetailSheet({
  locator,
  canEdit,
  canDelete = false,
  canGenerateQr,
  onClose,
  onEdit,
  onDuplicate,
  onDelete,
  onShowQr,
  onOpenMarbete,
}: LocatorDetailSheetProps) {
  useEffect(() => {
    if (!locator) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !document.querySelector('[role="alertdialog"]')) {
        onClose();
      }
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [locator, onClose]);

  const targetUrl = locator ? buildLocatorQrUrl(locator.id) : '';
  const exp = locator ? getExpirationStatus(locator.caducidad) : null;
  const isDepleted = locator ? locator.saldoActual === 0 : false;

  return (
    <AnimatePresence>
      {locator && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-stretch sm:justify-end">
          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/50 backdrop-blur-sm"
          />

          {/* Bottom Sheet en móvil · Drawer lateral en escritorio */}
          <motion.div
            initial={{ y: 40, x: 40, opacity: 0.6 }}
            animate={{ y: 0, x: 0, opacity: 1 }}
            exit={{ y: 40, x: 40, opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="locator-detail-title"
            className="relative z-10 w-full sm:max-w-md max-h-[90vh] sm:max-h-none sm:h-full bg-white rounded-t-3xl sm:rounded-l-3xl sm:rounded-r-none shadow-2xl border border-slate-200 sm:border-r-0 flex flex-col overflow-hidden"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-200 glass-surface flex items-center justify-between gap-4 shrink-0">
              <div>
                <div className="flex items-center gap-2">
                  <p className="text-xs font-medium text-slate-500">Ficha · Rack A</p>
                  {isDepleted ? (
                    <Badge tone="danger">Agotado</Badge>
                  ) : exp?.status === 'expired' ? (
                    <Badge tone="danger">Caducado</Badge>
                  ) : exp?.status === 'soon' ? (
                    <Badge tone="warning">{exp.label}</Badge>
                  ) : locator.caducidad ? (
                    <Badge tone="success">Vigente</Badge>
                  ) : (
                    <Badge tone="neutral">Sin caducidad</Badge>
                  )}
                </div>
                <h2 id="locator-detail-title" className="font-mono text-2xl font-bold text-slate-900 mt-0.5">
                  {locator.ubicacion}
                </h2>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Cerrar detalle"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 p-6 overflow-y-auto space-y-4">
              <div className="grid grid-cols-2 gap-3">
                <div
                  className={`p-4 rounded-2xl text-white ${
                    isDepleted ? 'bg-rose-900' : 'bg-slate-900'
                  }`}
                >
                  <p className="text-xs text-slate-300">
                    {isDepleted ? 'Saldo agotado' : 'Saldo actual'}
                  </p>
                  <p className="font-mono text-3xl font-bold tabular-nums mt-1">
                    {locator.saldoActual}
                    <span className="text-xs font-normal text-slate-300 ml-1.5">pzs</span>
                  </p>
                </div>
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">Cantidad inicial</p>
                  <p className="font-mono text-3xl font-bold text-slate-900 tabular-nums mt-1">
                    {locator.cantidadInicial}
                    <span className="text-xs font-normal text-slate-500 ml-1.5">pzs</span>
                  </p>
                </div>
              </div>

              {(isDepleted || (exp && exp.status !== 'ok')) && (
                <div
                  role="alert"
                  className={`p-3.5 rounded-2xl border text-xs font-medium flex items-start gap-2.5 ${
                    exp?.status === 'expired' || isDepleted
                      ? 'bg-rose-50 border-rose-200 text-rose-800'
                      : 'bg-amber-50 border-amber-200 text-amber-900'
                  }`}
                >
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <div className="space-y-0.5">
                    {isDepleted && (
                      <p>Sin saldo disponible (0 pzs). No se permiten descuentos hasta reposición o ajuste.</p>
                    )}
                    {exp?.status === 'expired' && (
                      <p>Lote caducado ({locator.caducidad}). Requiere validación de Supervisor o Mesa de Control.</p>
                    )}
                    {exp?.status === 'soon' && (
                      <p>Prioridad FEFO: {exp.label} ({locator.caducidad}).</p>
                    )}
                  </div>
                </div>
              )}

              <div className="rounded-2xl border border-slate-200 divide-y divide-slate-100">
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-500 flex items-center gap-2">
                    <Package className="w-4 h-4 text-slate-400" />
                    Clave (SKU)
                  </span>
                  <span className="font-mono text-sm font-bold text-blue-700">{locator.sku}</span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-500 flex items-center gap-2">
                    <Layers className="w-4 h-4 text-slate-400" />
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
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-500 flex items-center gap-2">
                    <Calendar className="w-4 h-4 text-slate-400" />
                    Caducidad
                  </span>
                  <span
                    className={`font-mono text-sm font-semibold tabular-nums text-right ${
                      locator.caducidad ? 'text-slate-900' : 'text-slate-400 font-normal'
                    }`}
                  >
                    {locator.caducidad || 'No aplica'}
                  </span>
                </div>
                <div className="px-4 py-3 flex items-center justify-between gap-4">
                  <span className="text-xs text-slate-500 flex items-center gap-2">
                    <UserCheck className="w-4 h-4 text-slate-400" />
                    Responsable fijo
                  </span>
                  <span className="text-sm font-semibold text-slate-900 text-right">
                    {locator.responsableFijo}
                  </span>
                </div>
              </div>

              {locator.descripcion && (
                <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200">
                  <p className="text-xs font-semibold text-slate-500 mb-1">Descripción</p>
                  <p className="text-sm text-slate-800 leading-relaxed">{locator.descripcion}</p>
                </div>
              )}

              {canGenerateQr && (
                <div className="p-3.5 rounded-2xl bg-slate-50 border border-slate-200">
                  <p className="text-xs text-slate-500">URL asignada al código QR</p>
                  <p className="font-mono text-xs text-slate-800 truncate mt-0.5">{targetUrl}</p>
                </div>
              )}

              <div className="space-y-3 pt-1">
                {onOpenMarbete && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      onClose();
                      onOpenMarbete(locator);
                    }}
                    className="w-full min-h-[50px] px-4 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <FileText className="w-4 h-4" />
                    <span>Abrir marbete y movimientos</span>
                  </motion.button>
                )}

                {(canGenerateQr || canEdit) && (
                  <div
                    className={`grid gap-3 ${
                      canGenerateQr && canEdit ? 'grid-cols-2' : 'grid-cols-1'
                    }`}
                  >
                    {canGenerateQr && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => {
                          onClose();
                          onShowQr(locator);
                        }}
                        className="min-h-[50px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <QrCode className="w-4 h-4" />
                        <span>Ver / Generar QR</span>
                      </motion.button>
                    )}

                    {canEdit && (
                      <motion.button
                        type="button"
                        whileTap={{ scale: 0.97 }}
                        onClick={() => {
                          onClose();
                          onEdit(locator);
                        }}
                        className="min-h-[50px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                      >
                        <Pencil className="w-4 h-4" />
                        <span>Editar</span>
                      </motion.button>
                    )}
                  </div>
                )}

                {canEdit && onDuplicate && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => {
                      onClose();
                      onDuplicate(locator);
                    }}
                    className="w-full min-h-[46px] px-4 rounded-xl border border-slate-200 bg-white hover:bg-slate-50 text-slate-800 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Copy className="w-4 h-4 text-slate-500" />
                    <span>Duplicar en otra ubicación</span>
                  </motion.button>
                )}

                {canDelete && onDelete && (
                  <motion.button
                    type="button"
                    whileTap={{ scale: 0.98 }}
                    onClick={() => onDelete(locator)}
                    className="w-full min-h-[46px] px-4 rounded-xl border border-rose-200 bg-rose-50/70 hover:bg-rose-100 text-rose-700 text-sm font-semibold flex items-center justify-center gap-2 cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Borrar localizador</span>
                  </motion.button>
                )}
              </div>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
