import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Download, ExternalLink, Loader2, Printer, QrCode, X } from 'lucide-react';
import {
  RACK_LETTERS,
  type Locator,
  type QrLabelFormat,
  type RackLetter,
} from '../types/warehouse';
import { triggerNativePrint } from '../utils/printHelper';
import {
  clampQr10x15Cm,
  clampQr15x10Cm,
  DEFAULT_QR_10X15_CM,
  DEFAULT_QR_15X10_CM,
  getMaxQr15x10Cm,
  isZebra15x10SplitLayout,
  MAX_QR_10X15_CM,
  MIN_QR_10X15_CM,
  MIN_QR_15X10_CM,
  type QrElementAlign,
} from '../utils/qrLabelHelpers';
import { exportQrLabelsPdf } from '../utils/qrPdfExport';
import {
  buildUbicacionRange,
  compareUbicaciones,
  extractBayNumber,
  formatUbicacionCode,
  RACK_FIXED_ROW,
  TOTAL_BAYS_PER_RACK,
} from '../utils/validation';
import { QrLabelCard, QrPrintPageStyle, type QrSizePreset } from './QrLabelCard';
import { EmptyState, Switch } from './ui/Primitives';

interface BatchQrPrintSheetProps {
  open: boolean;
  locators: Locator[];
  allLocators?: Locator[];
  defaultRack?: RackLetter;
  loadingRack?: boolean;
  onRackSelected?: (rack: RackLetter) => void;
  onClose: () => void;
}

type PrintSourceMode = 'range' | 'current';

interface PrintableLabelItem {
  ubicacion: string;
  rack: RackLetter;
}

const FORMAT_OPTIONS: { id: QrLabelFormat; label: string }[] = [
  { id: 'zebra_15x10', label: 'Zebra 15 × 10 cm' },
  { id: 'zebra_10x15', label: 'Zebra 10 × 15 cm' },
  { id: 'sheet_a4', label: 'Hoja estándar' },
];

const ALIGN_OPTIONS: { id: QrElementAlign; label: string }[] = [
  { id: 'left', label: 'Izquierda' },
  { id: 'center', label: 'Centro' },
  { id: 'right', label: 'Derecha' },
];

export function BatchQrPrintSheet({
  open,
  locators,
  allLocators,
  defaultRack = 'A',
  loadingRack = false,
  onRackSelected,
  onClose,
}: BatchQrPrintSheetProps) {
  const [sourceMode, setSourceMode] = useState<PrintSourceMode>('range');
  const [rack, setRack] = useState<RackLetter>(defaultRack);
  const [startBay, setStartBay] = useState(1);
  const [endBay, setEndBay] = useState(TOTAL_BAYS_PER_RACK);
  const [format, setFormat] = useState<QrLabelFormat>('zebra_15x10');
  const [qrSize, setQrSize] = useState<QrSizePreset>('large');
  const [qrWidthCm, setQrWidthCm] = useState<number>(DEFAULT_QR_10X15_CM);
  const [qrWidth15x10Cm, setQrWidth15x10Cm] = useState<number>(DEFAULT_QR_15X10_CM);
  const [qrAlign15x10, setQrAlign15x10] = useState<QrElementAlign>('center');
  const [textAlign15x10, setTextAlign15x10] = useState<QrElementAlign>('center');
  const [onlyWithStock, setOnlyWithStock] = useState(false);
  const [includeUnregistered, setIncludeUnregistered] = useState(false);
  const [printBlockedBanner, setPrintBlockedBanner] = useState(false);

  const maxQr15x10Cm = getMaxQr15x10Cm(qrAlign15x10, textAlign15x10);
  const effectiveQr15x10Cm = clampQr15x10Cm(qrWidth15x10Cm, qrAlign15x10, textAlign15x10);
  const is15x10Split = isZebra15x10SplitLayout(qrAlign15x10, textAlign15x10);

  const wasOpenRef = useRef(false);
  const onRackSelectedRef = useRef(onRackSelected);
  onRackSelectedRef.current = onRackSelected;

  const poolLocators = allLocators ?? locators;

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      setPrintBlockedBanner(false);
      return;
    }
    if (wasOpenRef.current) return;
    wasOpenRef.current = true;

    setPrintBlockedBanner(false);
    setRack(defaultRack);
    onRackSelectedRef.current?.(defaultRack);
    setSourceMode('range');
    setOnlyWithStock(false);
    setIncludeUnregistered(false);

    const bays = (allLocators ?? locators)
      .filter((l) => l.rack === defaultRack)
      .map((l) => extractBayNumber(l.ubicacion))
      .filter((b) => b >= 1 && b <= TOTAL_BAYS_PER_RACK);

    if (bays.length > 0) {
      setStartBay(Math.min(...bays));
      setEndBay(Math.max(...bays));
    } else {
      setStartBay(1);
      setEndBay(TOTAL_BAYS_PER_RACK);
    }
  }, [open, defaultRack, allLocators, locators]);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, onClose]);

  const currentViewGroups = useMemo<PrintableLabelItem[]>(() => {
    const scoped = onlyWithStock ? locators.filter((l) => l.saldoActual > 0) : locators;
    const map = new Map<string, PrintableLabelItem>();
    for (const loc of scoped) {
      if (!map.has(loc.ubicacion)) {
        map.set(loc.ubicacion, {
          ubicacion: loc.ubicacion,
          rack: loc.rack,
        });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      compareUbicaciones(a.ubicacion, b.ubicacion)
    );
  }, [locators, onlyWithStock]);

  const rangeGroups = useMemo<PrintableLabelItem[]>(() => {
    if (startBay > endBay) return [];
    const rangeCodes = buildUbicacionRange(rack, startBay, endBay);
    const rangeSet = new Set(rangeCodes);

    const byUbicacion = new Map<string, Locator[]>();
    for (const loc of poolLocators) {
      if (!rangeSet.has(loc.ubicacion)) continue;
      const list = byUbicacion.get(loc.ubicacion);
      if (list) list.push(loc);
      else byUbicacion.set(loc.ubicacion, [loc]);
    }

    const result: PrintableLabelItem[] = [];
    for (const code of rangeCodes) {
      const items = byUbicacion.get(code) ?? [];
      if (items.length === 0) {
        if (includeUnregistered && !onlyWithStock) {
          result.push({ ubicacion: code, rack });
        }
        continue;
      }

      if (onlyWithStock && !items.some((l) => l.saldoActual > 0)) {
        continue;
      }

      result.push({
        ubicacion: code,
        rack,
      });
    }
    return result;
  }, [poolLocators, rack, startBay, endBay, includeUnregistered, onlyWithStock]);

  const printableGroups = sourceMode === 'range' ? rangeGroups : currentViewGroups;

  const handleSelectExistingSpan = (targetRack: RackLetter) => {
    const bays = poolLocators
      .filter((l) => l.rack === targetRack)
      .map((l) => extractBayNumber(l.ubicacion))
      .filter((b) => b >= 1 && b <= TOTAL_BAYS_PER_RACK);
    if (bays.length === 0) {
      setStartBay(1);
      setEndBay(TOTAL_BAYS_PER_RACK);
      return;
    }
    setStartBay(Math.min(...bays));
    setEndBay(Math.max(...bays));
  };

  const formatSummaryLabel =
    format === 'zebra_15x10'
      ? 'Zebra 15 × 10 cm'
      : format === 'zebra_10x15'
        ? 'Zebra 10 × 15 cm'
        : 'Hoja Carta/A4';

  const handleDownloadPdf = () => {
    if (printableGroups.length === 0) return;
    const baseName =
      sourceMode === 'range'
        ? `marbetes-qr-${rack}-${String(startBay).padStart(2, '0')}-${String(endBay).padStart(2, '0')}-${format}`
        : `marbetes-qr-lote-${format}`;
    exportQrLabelsPdf(printableGroups, format, qrSize, baseName, qrWidthCm, {
      qrWidthCm: effectiveQr15x10Cm,
      qrAlign: qrAlign15x10,
      textAlign: textAlign15x10,
    });
  };

  const handlePrintClick = () => {
    if (printableGroups.length === 0) return;
    const opened = triggerNativePrint();
    if (!opened) {
      setPrintBlockedBanner(true);
    } else {
      setPrintBlockedBanner(false);
    }
  };

  return (
    <AnimatePresence>
      {open && (
        <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center print:static print:inset-auto print:block">
          <QrPrintPageStyle format={format} />

          <motion.div
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 bg-slate-950/60 backdrop-blur-sm print:hidden"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="batch-qr-title"
            className="relative z-10 w-full sm:max-w-4xl max-h-[92vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden print:static print:max-w-none print:max-h-none print:shadow-none print:border-0 print:overflow-visible"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0 print:hidden">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            {/* Encabezado */}
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 glass-surface flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <QrCode className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="batch-qr-title" className="text-lg font-bold text-slate-900">
                    Imprimir etiquetas QR
                  </h2>
                  <p className="text-xs text-slate-500 font-mono tabular-nums">
                    {printableGroups.length}{' '}
                    {printableGroups.length === 1 ? 'etiqueta' : 'etiquetas'} ·{' '}
                    {formatSummaryLabel}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={printableGroups.length === 0}
                  onClick={handleDownloadPdf}
                  className="min-h-[44px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Download className="w-4 h-4" />
                  <span>PDF</span>
                </motion.button>

                <motion.button
                  type="button"
                  whileTap={{ scale: 0.97 }}
                  disabled={printableGroups.length === 0}
                  onClick={handlePrintClick}
                  className="min-h-[44px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-xs sm:text-sm font-semibold flex items-center gap-2 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  <Printer className="w-4 h-4" />
                  <span>Imprimir ({printableGroups.length})</span>
                </motion.button>

                <button
                  type="button"
                  onClick={onClose}
                  aria-label="Cerrar impresión por lote"
                  className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>
            </div>

            {printBlockedBanner && (
              <div className="px-5 sm:px-6 py-3 bg-amber-50 border-b border-amber-200 flex flex-wrap items-center justify-between gap-3 shrink-0 print:hidden">
                <p className="text-xs text-amber-950 font-medium leading-snug">
                  La vista previa dentro de AI Studio bloquea el cuadro de impresión del navegador. Descarga el PDF listo para Zebra o abre la app en una pestaña aparte.
                </p>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={handleDownloadPdf}
                    className="min-h-[36px] px-3 rounded-lg bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar PDF</span>
                  </button>
                  <a
                    href={typeof window !== 'undefined' ? window.location.href : './'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[36px] px-3 rounded-lg bg-white border border-amber-300 hover:bg-amber-100 text-amber-950 text-xs font-semibold flex items-center gap-1.5 whitespace-nowrap shrink-0"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    <span>Abrir en pestaña nueva</span>
                  </a>
                </div>
              </div>
            )}

            {/* Panel de configuración de rango y formato Zebra */}
            <div className="px-5 sm:px-6 py-4 border-b border-slate-200 bg-slate-50/70 space-y-3.5 shrink-0 print:hidden">
              <div className="flex flex-wrap items-center justify-between gap-2.5">
                {/* Modo de selección */}
                <div
                  role="tablist"
                  aria-label="Alcance de impresión"
                  className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70"
                >
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === 'range'}
                    onClick={() => setSourceMode('range')}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      sourceMode === 'range'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Por rango
                  </button>
                  <button
                    type="button"
                    role="tab"
                    aria-selected={sourceMode === 'current'}
                    onClick={() => setSourceMode('current')}
                    className={`min-h-[38px] px-3 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                      sourceMode === 'current'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    Vista actual ({currentViewGroups.length})
                  </button>
                </div>

                {/* Tamaño / formato de etiqueta */}
                <div
                  role="tablist"
                  aria-label="Formato de etiqueta"
                  className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-200/70"
                >
                  {FORMAT_OPTIONS.map((opt) => {
                    const active = format === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setFormat(opt.id)}
                        className={`min-h-[38px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                          active
                            ? 'bg-white text-slate-900 shadow-sm'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>

                {/* Tamaño del código QR */}
                {format === 'zebra_15x10' ? (
                  <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-200/70 min-h-[44px]">
                    <label
                      htmlFor="batch-qr-15x10-slider"
                      className="text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                    >
                      Ancho QR
                    </label>
                    <input
                      id="batch-qr-15x10-slider"
                      type="range"
                      min={MIN_QR_15X10_CM}
                      max={maxQr15x10Cm}
                      step={0.2}
                      value={effectiveQr15x10Cm}
                      onChange={(e) =>
                        setQrWidth15x10Cm(
                          clampQr15x10Cm(Number(e.target.value), qrAlign15x10, textAlign15x10)
                        )
                      }
                      className="warehouse-slider w-24 sm:w-28 cursor-pointer"
                    />
                    <span className="font-mono text-xs font-bold text-blue-700 tabular-nums whitespace-nowrap shrink-0 min-w-[46px] text-right">
                      {effectiveQr15x10Cm.toFixed(1)} cm
                    </span>
                    <button
                      type="button"
                      onClick={() => setQrWidth15x10Cm(maxQr15x10Cm)}
                      className={`min-h-[28px] px-2 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        effectiveQr15x10Cm >= maxQr15x10Cm
                          ? 'bg-blue-700 text-white'
                          : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                      }`}
                    >
                      Máx
                    </button>
                  </div>
                ) : format === 'zebra_10x15' ? (
                  <div className="flex items-center gap-2.5 px-3 py-1.5 rounded-xl bg-slate-200/70 min-h-[44px]">
                    <label
                      htmlFor="batch-qr-width-slider"
                      className="text-xs font-semibold text-slate-700 whitespace-nowrap shrink-0"
                    >
                      Ancho QR
                    </label>
                    <input
                      id="batch-qr-width-slider"
                      type="range"
                      min={MIN_QR_10X15_CM}
                      max={MAX_QR_10X15_CM}
                      step={0.2}
                      value={qrWidthCm}
                      onChange={(e) => setQrWidthCm(clampQr10x15Cm(Number(e.target.value)))}
                      className="warehouse-slider w-24 sm:w-28 cursor-pointer"
                    />
                    <span className="font-mono text-xs font-bold text-blue-700 tabular-nums whitespace-nowrap shrink-0 min-w-[46px] text-right">
                      {qrWidthCm.toFixed(1)} cm
                    </span>
                    <button
                      type="button"
                      onClick={() => setQrWidthCm(MAX_QR_10X15_CM)}
                      className={`min-h-[28px] px-2 rounded-lg text-[11px] font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                        qrWidthCm >= MAX_QR_10X15_CM
                          ? 'bg-blue-700 text-white'
                          : 'bg-white text-slate-700 hover:bg-slate-100 border border-slate-200'
                      }`}
                    >
                      Máx
                    </button>
                  </div>
                ) : (
                  <div
                    role="tablist"
                    aria-label="Tamaño del código QR"
                    className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-slate-200/70"
                  >
                    {(
                      [
                        { id: 'standard', label: 'QR Normal' },
                        { id: 'large', label: 'QR Grande' },
                      ] as const
                    ).map((sz) => {
                      const active = qrSize === sz.id;
                      return (
                        <button
                          key={sz.id}
                          type="button"
                          role="tab"
                          aria-selected={active}
                          onClick={() => setQrSize(sz.id)}
                          className={`min-h-[38px] px-2.5 rounded-lg text-xs font-semibold whitespace-nowrap shrink-0 transition-colors cursor-pointer ${
                            active
                              ? 'bg-white text-slate-900 shadow-sm'
                              : 'text-slate-600 hover:text-slate-900'
                          }`}
                        >
                          {sz.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              {format === 'zebra_15x10' && (
                <div className="p-3 rounded-2xl bg-white border border-slate-200/90 space-y-2">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-slate-600 block">
                        Posición del QR
                      </span>
                      <div
                        role="tablist"
                        aria-label="Posición del QR"
                        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100"
                      >
                        {ALIGN_OPTIONS.map((opt) => {
                          const active = qrAlign15x10 === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              onClick={() => setQrAlign15x10(opt.id)}
                              className={`min-h-[34px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="space-y-1">
                      <span className="text-[11px] font-semibold text-slate-600 block">
                        Marbete QR · Rack · Frente/Fondo
                      </span>
                      <div
                        role="tablist"
                        aria-label="Posición de Marbete QR, Rack y Frente o Fondo"
                        className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-slate-100"
                      >
                        {ALIGN_OPTIONS.map((opt) => {
                          const active = textAlign15x10 === opt.id;
                          return (
                            <button
                              key={opt.id}
                              type="button"
                              role="tab"
                              aria-selected={active}
                              onClick={() => setTextAlign15x10(opt.id)}
                              className={`min-h-[34px] px-2 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors cursor-pointer ${
                                active
                                  ? 'bg-white text-slate-900 shadow-sm'
                                  : 'text-slate-600 hover:text-slate-900'
                              }`}
                            >
                              {opt.label}
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 leading-snug">
                    {is15x10Split
                      ? 'Modo lateral activo: el bloque de datos abarca más de la mitad y las letras quedan centradas.'
                      : 'Tip: coloca el QR y los datos en lados opuestos (Izquierda / Derecha) para formato lateral; las letras siempre quedan centradas respecto al QR.'}
                  </p>
                </div>
              )}

              {sourceMode === 'range' && (
                <div className="space-y-3 pt-1">
                  {/* Rack A–L */}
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
                          className={`min-h-[40px] rounded-xl font-mono text-xs font-bold border transition-colors cursor-pointer ${
                            active
                              ? 'bg-blue-700 text-white border-blue-700 shadow-sm'
                              : 'bg-white text-slate-800 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {letter}
                        </button>
                      );
                    })}
                  </div>

                  {/* Desde / Hasta + accesos rápidos */}
                  <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                    <div className="sm:col-span-4 space-y-1">
                      <label htmlFor="qr-range-start" className="text-xs font-semibold text-slate-600">
                        Desde (fila {RACK_FIXED_ROW})
                      </label>
                      <select
                        id="qr-range-start"
                        value={startBay}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setStartBay(val);
                          if (val > endBay) setEndBay(val);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/20"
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

                    <div className="sm:col-span-4 space-y-1">
                      <label htmlFor="qr-range-end" className="text-xs font-semibold text-slate-600">
                        Hasta
                      </label>
                      <select
                        id="qr-range-end"
                        value={endBay}
                        onChange={(e) => {
                          const val = Number(e.target.value);
                          setEndBay(val);
                          if (val < startBay) setStartBay(val);
                        }}
                        className="w-full min-h-[44px] px-3 rounded-xl border border-slate-300 bg-white font-mono text-sm font-bold text-slate-900 cursor-pointer focus:outline-none focus:ring-2 focus:ring-blue-600/20"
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

                    <div className="sm:col-span-4 flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setStartBay(1);
                          setEndBay(TOTAL_BAYS_PER_RACK);
                        }}
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-blue-700 whitespace-nowrap cursor-pointer"
                      >
                        01–{TOTAL_BAYS_PER_RACK}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleSelectExistingSpan(rack)}
                        className="flex-1 min-h-[44px] px-3 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-xs font-semibold text-slate-700 whitespace-nowrap cursor-pointer"
                      >
                        Existentes
                      </button>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                <div className="flex flex-wrap items-center gap-4">
                  <Switch
                    checked={onlyWithStock}
                    onChange={(next) => {
                      setOnlyWithStock(next);
                      if (next) setIncludeUnregistered(false);
                    }}
                    label="Solo con saldo"
                  />

                  {sourceMode === 'range' && (
                    <Switch
                      checked={includeUnregistered}
                      onChange={(next) => {
                        setIncludeUnregistered(next);
                        if (next) setOnlyWithStock(false);
                      }}
                      label="Incluir columnas aún no creadas"
                    />
                  )}
                </div>

                {loadingRack && sourceMode === 'range' && (
                  <span className="text-xs font-medium text-blue-700 flex items-center gap-1.5">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Cargando Rack {rack}...</span>
                  </span>
                )}
              </div>
            </div>

            {/* Vista previa / Salida de impresión */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-6 print:p-0 print:overflow-visible">
              {printableGroups.length === 0 ? (
                <div className="print:hidden">
                  <EmptyState
                    icon={<QrCode className="w-6 h-6" />}
                    title="Sin etiquetas para imprimir"
                    description={
                      sourceMode === 'range'
                        ? `No hay ubicaciones registradas en ${formatUbicacionCode(rack, startBay)} → ${formatUbicacionCode(rack, endBay)}.`
                        : 'No hay localizadores con saldo en la vista actual.'
                    }
                    actionLabel={
                      sourceMode === 'range' && !includeUnregistered
                        ? 'Generar códigos del rango'
                        : onlyWithStock
                          ? 'Incluir ubicaciones sin saldo'
                          : undefined
                    }
                    onAction={
                      sourceMode === 'range' && !includeUnregistered
                        ? () => {
                            setOnlyWithStock(false);
                            setIncludeUnregistered(true);
                          }
                        : onlyWithStock
                          ? () => setOnlyWithStock(false)
                          : undefined
                    }
                  />
                </div>
              ) : format === 'sheet_a4' ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 print:grid-cols-2 gap-4">
                  {printableGroups.map((group) => (
                    <QrLabelCard
                      key={group.ubicacion}
                      ubicacion={group.ubicacion}
                      rack={group.rack}
                      format="sheet_a4"
                      qrSize={qrSize}
                    />
                  ))}
                </div>
              ) : (
                <div className="space-y-4 print:space-y-0">
                  {printableGroups.map((group) => (
                    <QrLabelCard
                      key={group.ubicacion}
                      ubicacion={group.ubicacion}
                      rack={group.rack}
                      format={format}
                      qrSize={qrSize}
                      qrWidthCm={qrWidthCm}
                      qrWidth15x10Cm={effectiveQr15x10Cm}
                      qrAlign={qrAlign15x10}
                      textAlign={textAlign15x10}
                    />
                  ))}
                </div>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
