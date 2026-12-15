import { motion } from 'motion/react';
import { CheckCircle2, PackageCheck, QrCode, ScanLine } from 'lucide-react';
import type { UserProfile } from '../types/warehouse';

interface PickerScanHomeProps {
  user: UserProfile;
  hideScannerButton?: boolean;
  onOpenScanner: () => void;
}

export function PickerScanHome({
  user,
  hideScannerButton = false,
  onOpenScanner,
}: PickerScanHomeProps) {
  return (
    <div className="space-y-5 pb-10">
      <div>
        <h1 className="text-2xl sm:text-3xl font-bold text-slate-900 tracking-tight text-balance">
          Escáner de picking
        </h1>
        <p className="text-xs sm:text-sm text-slate-500 mt-1">
          Escanea el marbete QR de la ubicación para consultar saldo y descontar piezas.
        </p>
      </div>

      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
        className="bg-slate-900 text-white rounded-3xl p-6 sm:p-8 relative overflow-hidden"
      >
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-45"
          style={{
            backgroundImage:
              'radial-gradient(circle at 90% 10%, rgba(37,99,235,0.55), transparent 52%)',
          }}
        />

        <div className="relative z-10 flex flex-col sm:flex-row sm:items-center justify-between gap-6">
          <div className="space-y-2 max-w-lg">
            <p className="text-xs font-medium text-blue-200 font-mono">
              Picker · @{user.username}
            </p>
            <h2 className="text-2xl sm:text-3xl font-bold tracking-tight">
              {user.displayName}
            </h2>
            <p className="text-sm text-slate-300 leading-relaxed">
              Escanea el marbete QR del rack con el lector o escribe la ubicación para abrirla al instante.
            </p>
          </div>

          <div className="shrink-0">
            {hideScannerButton ? (
              <button
                type="button"
                onClick={onOpenScanner}
                className="w-full sm:w-auto min-h-[52px] px-5 py-3 rounded-2xl bg-white/10 hover:bg-white/15 border border-white/15 text-white text-sm font-semibold flex items-center justify-center gap-2.5 transition-colors cursor-pointer"
              >
                <QrCode className="w-5 h-5 text-blue-300 shrink-0" />
                <span>Toca el botón flotante o pulsa aquí</span>
              </button>
            ) : (
              <motion.button
                type="button"
                whileTap={{ scale: 0.96 }}
                onClick={onOpenScanner}
                className="w-full sm:w-auto min-h-[54px] px-7 py-3 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white text-base font-bold flex items-center justify-center gap-2.5 shadow-lg shadow-blue-950/40 transition-colors cursor-pointer"
              >
                <ScanLine className="w-5 h-5" />
                <span>Escanear QR</span>
              </motion.button>
            )}
          </div>
        </div>
      </motion.div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 sm:gap-4">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
            <QrCode className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">1. Escanea el QR</p>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Abre directo el marbete de la ubicación física.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-slate-100 text-slate-700 flex items-center justify-center shrink-0">
            <PackageCheck className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">2. Verifica SKU y saldo</p>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Si hay más de un SKU en el espacio, elige el correcto.
            </p>
          </div>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-5 flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
            <CheckCircle2 className="w-5 h-5" />
          </div>
          <div>
            <p className="text-sm font-bold text-slate-900">3. Descuenta el pedido</p>
            <p className="text-xs text-slate-500 mt-0.5 leading-relaxed">
              Captura número de pedido y cantidad para actualizar.
            </p>
          </div>
        </div>
      </div>
    </div>
  );
}
