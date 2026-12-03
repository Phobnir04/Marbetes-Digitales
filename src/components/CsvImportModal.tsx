import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FlaskConical,
  Upload,
  X,
} from 'lucide-react';
import type { CreateLocatorInput, Locator } from '../types/warehouse';
import { getExpirationStatus } from '../utils/expiration';
import {
  normalizeCsvDate,
  normalizeSku,
  normalizeStandardTalla,
  normalizeUbicacion,
  sanitizeLocatorPayload,
  validateLocatorForm,
} from '../utils/validation';

interface CsvImportModalProps {
  open: boolean;
  existingLocators: Locator[];
  teamNames?: string[];
  onClose: () => void;
  onImportValid: (items: CreateLocatorInput[]) => Promise<number>;
}

interface ParsedCsvRow {
  rowNumber: number;
  payload: CreateLocatorInput;
  errors: string[];
}

function addDaysIso(offsetDays: number): string {
  const dt = new Date();
  dt.setDate(dt.getDate() + offsetDays);
  const y = dt.getFullYear();
  const m = String(dt.getMonth() + 1).padStart(2, '0');
  const d = String(dt.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function buildPilotCsvText(existingLocators: Locator[], teamNames: string[]): string {
  const occupied = new Set(existingLocators.map((l) => l.ubicacion));
  const freeSlots: string[] = [];
  for (let b = 1; b <= 54 && freeSlots.length < 10; b++) {
    const code = `A-${String(b).padStart(2, '0')}-1`;
    if (!occupied.has(code)) {
      freeSlots.push(code);
    }
  }
  for (let b = 1; b <= 54 && freeSlots.length < 10; b++) {
    const fallback = `A-${String(b).padStart(2, '0')}-1`;
    if (!freeSlots.includes(fallback)) {
      freeSlots.push(fallback);
    }
  }

  const respA = teamNames[0] || 'Ana López';
  const respB = teamNames[1] || respA;

  const pilotRows = [
    [freeSlots[0], 'SKU-1001-BLK', 'LOT-PIL-01', addDaysIso(240), 'CH', 30, respA, 'Piloto normal 1 · Playera negra'],
    [freeSlots[1], 'SKU-1002-AZ', 'LOT-PIL-02', addDaysIso(310), 'M', 40, respA, 'Piloto normal 2 · Camisa azul'],
    [freeSlots[2], 'SKU-1003-GR', 'LOT-PIL-03', addDaysIso(195), 'G', 25, respB, 'Piloto normal 3 · Pantalón gris'],
    [freeSlots[3], 'SKU-1004-BL', 'LOT-PIL-04', addDaysIso(365), 'XG', 20, respB, 'Piloto normal 4 · Bata blanca'],
    [freeSlots[4], 'SKU-1005-RJ', '', '', '', 35, respA, 'Sin lote, caducidad ni talla · Accesorio genérico'],
    [freeSlots[5], 'SKU-1006-NV', 'LOT-PIL-06', '', 'M', 24, respB, 'Sin caducidad · Chaleco marino'],
    [freeSlots[6], 'SKU-2001-FEF', 'LOT-FEFO-01', addDaysIso(10), 'M', 18, respA, 'Caso FEFO crítico · Vence en 10 días'],
    [freeSlots[7], 'SKU-2002-FEF', 'LOT-FEFO-02', addDaysIso(24), 'G', 15, respB, 'Caso FEFO próximo · Vence en 24 días'],
    [freeSlots[8], 'SKU-3001-CAD', 'LOT-CAD-01', addDaysIso(-15), 'CH', 12, respA, 'Caso Caducado · Bloqueo Poka-Yoke'],
    [freeSlots[9], 'SKU-4001-BAJ', '', '', '', 2, respB, 'Caso Saldo bajo sin lote/cad./talla'],
  ];

  const header =
    '\uFEFFUbicación,SKU,Lote,Caducidad,Talla,Cantidad Inicial,Responsable Fijo,Descripción';
  const lines = pilotRows.map((cols) => cols.join(','));
  return [header, ...lines].join('\r\n') + '\r\n';
}

function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

export function CsvImportModal({
  open,
  existingLocators,
  teamNames = [],
  onClose,
  onImportValid,
}: CsvImportModalProps) {
  const [dragging, setDragging] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [rows, setRows] = useState<ParsedCsvRow[]>([]);
  const [parseError, setParseError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !importing) onClose();
    };
    document.addEventListener('keydown', handleEsc);
    return () => document.removeEventListener('keydown', handleEsc);
  }, [open, importing, onClose]);

  const resetState = () => {
    setFileName(null);
    setRows([]);
    setParseError(null);
  };

  const processCsvText = (name: string, text: string) => {
    setParseError(null);
    setFileName(name);

    const lines = text
      .replace(/^\uFEFF/, '')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 0);

    if (lines.length < 2) {
      setRows([]);
      setParseError('El archivo debe incluir una fila de encabezados y al menos 1 registro.');
      return;
    }

    const headerCells = parseCsvLine(lines[0]).map((h) => h.toLowerCase());
    const idxUbicacion = headerCells.findIndex((h) => h.includes('ubic'));
    const idxSku = headerCells.findIndex((h) => h.includes('sku') || h.includes('clave'));
    const idxLote = headerCells.findIndex((h) => h.includes('lote'));
    const idxCaducidad = headerCells.findIndex((h) => h.includes('caduc'));
    const idxTalla = headerCells.findIndex((h) => h.includes('talla'));
    const idxCantidad = headerCells.findIndex((h) => h.includes('cantidad'));
    const idxResp = headerCells.findIndex((h) => h.includes('responsable'));
    const idxDesc = headerCells.findIndex((h) => h.includes('descrip'));

    if (
      idxUbicacion === -1 ||
      idxSku === -1 ||
      idxCantidad === -1 ||
      idxResp === -1
    ) {
      setRows([]);
      setParseError(
        'Encabezados obligatorios: Ubicación, SKU, Cantidad Inicial, Responsable Fijo. (Opcionales: Lote, Caducidad, Talla, Descripción).'
      );
      return;
    }

    const seenInFile = new Set<string>();
    const parsedRows: ParsedCsvRow[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cells = parseCsvLine(lines[i]);
      const rawUbicacion = normalizeUbicacion(cells[idxUbicacion] ?? '');
      const rawQty = parseInt(cells[idxCantidad] ?? '', 10);

      const payload: CreateLocatorInput = {
        ubicacion: rawUbicacion,
        sku: normalizeSku(cells[idxSku] ?? ''),
        lote: idxLote !== -1 ? (cells[idxLote] ?? '').trim() : '',
        caducidad: idxCaducidad !== -1 ? normalizeCsvDate(cells[idxCaducidad] ?? '') : '',
        talla: idxTalla !== -1 ? normalizeStandardTalla(cells[idxTalla] ?? '') : '',
        cantidadInicial: Number.isNaN(rawQty) ? 0 : rawQty,
        responsableFijo: (cells[idxResp] ?? '').trim(),
        descripcion: idxDesc !== -1 ? (cells[idxDesc] ?? '').trim() : '',
      };

      const validation = validateLocatorForm(payload, existingLocators);
      const errList = Object.values(validation).filter((v): v is string => Boolean(v));

      if (rawUbicacion && seenInFile.has(rawUbicacion)) {
        errList.push(`Ubicación ${rawUbicacion} duplicada dentro del archivo.`);
      } else if (rawUbicacion) {
        seenInFile.add(rawUbicacion);
      }

      parsedRows.push({
        rowNumber: i + 1,
        payload: sanitizeLocatorPayload(payload),
        errors: errList,
      });
    }

    setRows(parsedRows);
  };

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    if (!file.name.toLowerCase().endsWith('.csv') && file.type !== 'text/csv') {
      setParseError('Selecciona un archivo con extensión .csv.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      processCsvText(file.name, String(reader.result ?? ''));
    };
    reader.onerror = () => {
      setParseError('No se pudo leer el archivo seleccionado.');
    };
    reader.readAsText(file, 'utf-8');
  };

  const validRows = useMemo(() => rows.filter((r) => r.errors.length === 0), [rows]);
  const invalidRows = useMemo(() => rows.filter((r) => r.errors.length > 0), [rows]);

  const handleDownloadTemplate = () => {
    const csv =
      '\uFEFFUbicación,SKU,Lote,Caducidad,Talla,Cantidad Inicial,Responsable Fijo,Descripción\r\n' +
      'A-15-1,SKU-1040-AZ,LOT-2026-01,2027-06-30,M,24,Ana López,Camisa operativa azul\r\n' +
      'A-16-1,SKU-GEN-02,,,,15,Ana López,Accesorio genérico sin lote ni caducidad\r\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-localizadores-rack-a.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDownloadPilotCsv = () => {
    const csv = buildPilotCsvText(existingLocators, teamNames);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'piloto-fase1-rack-a.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handlePreviewPilotCsv = () => {
    const csv = buildPilotCsvText(existingLocators, teamNames);
    processCsvText('piloto-fase1-rack-a.csv (10 casos)', csv);
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0 || importing) return;
    setImporting(true);
    try {
      await onImportValid(validRows.map((r) => r.payload));
      resetState();
      onClose();
    } finally {
      setImporting(false);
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
            onClick={() => {
              if (!importing) onClose();
            }}
            className="fixed inset-0 bg-slate-950/55 backdrop-blur-sm"
          />

          <motion.div
            initial={{ y: '100%', opacity: 0.7 }}
            animate={{ y: 0, opacity: 1 }}
            exit={{ y: '100%', opacity: 0 }}
            transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="csv-import-title"
            className="relative z-10 w-full sm:max-w-2xl max-h-[90vh] bg-white rounded-t-3xl sm:rounded-3xl shadow-2xl border border-slate-200 flex flex-col overflow-hidden"
          >
            <div className="sm:hidden pt-3 pb-1 flex justify-center shrink-0">
              <div className="w-10 h-1.5 rounded-full bg-slate-300" />
            </div>

            <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                  <FileSpreadsheet className="w-5 h-5" />
                </div>
                <div>
                  <h2 id="csv-import-title" className="text-lg font-bold text-slate-900">
                    Carga masiva CSV · Rack A
                  </h2>
                  <p className="text-xs text-slate-500">
                    Valida ubicaciones disponibles antes de crear marbetes en Supabase
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={onClose}
                aria-label="Cerrar importación CSV"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
              {/* Dropzone */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragging(true);
                }}
                onDragLeave={() => setDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragging(false);
                  handleFile(e.dataTransfer.files?.[0]);
                }}
                onClick={() => fileInputRef.current?.click()}
                role="button"
                tabIndex={0}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    fileInputRef.current?.click();
                  }
                }}
                className={`rounded-2xl border-2 border-dashed p-6 sm:p-8 text-center transition-all cursor-pointer ${
                  dragging
                    ? 'border-blue-600 bg-blue-50/70'
                    : 'border-slate-300 bg-slate-50/70 hover:border-blue-500 hover:bg-blue-50/30'
                }`}
              >
                <input
                  ref={fileInputRef}
                  type="file"
                  accept=".csv,text/csv"
                  className="hidden"
                  onChange={(e) => {
                    handleFile(e.target.files?.[0]);
                    e.target.value = '';
                  }}
                />
                <div className="w-12 h-12 rounded-2xl bg-white border border-slate-200 text-blue-700 flex items-center justify-center mx-auto mb-3 shadow-sm">
                  <Upload className="w-5 h-5" />
                </div>
                <p className="text-sm font-bold text-slate-900">
                  {fileName ? `Archivo cargado: ${fileName}` : 'Arrastra tu archivo .CSV aquí o toca para elegir'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Obligatorias: Ubicación, SKU, Cantidad Inicial, Responsable Fijo · Opcionales: Lote, Caducidad (AAAA-MM-DD), Talla, Descripción
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={handleDownloadTemplate}
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Plantilla vacía</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleDownloadPilotCsv}
                    className="min-h-[40px] px-3.5 rounded-xl bg-blue-50 hover:bg-blue-100 text-blue-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Descargar CSV piloto (10)</span>
                  </button>
                  <button
                    type="button"
                    onClick={handlePreviewPilotCsv}
                    className="min-h-[40px] px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                  >
                    <FlaskConical className="w-3.5 h-3.5" />
                    <span>Previsualizar piloto</span>
                  </button>
                </div>
                {rows.length > 0 && (
                  <button
                    type="button"
                    onClick={resetState}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Limpiar archivo
                  </button>
                )}
              </div>

              {parseError && (
                <div role="alert" className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-800 text-xs font-medium flex items-center gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{parseError}</span>
                </div>
              )}

              {rows.length > 0 && (
                <div className="space-y-3">
                  <div className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-2xl bg-emerald-50 border border-emerald-200">
                      <p className="text-xs text-emerald-700 font-medium">Listos para importar</p>
                      <p className="font-mono text-2xl font-bold text-emerald-900 tabular-nums">
                        {validRows.length}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200">
                      <p className="text-xs text-rose-700 font-medium">Con errores (omitidos)</p>
                      <p className="font-mono text-2xl font-bold text-rose-900 tabular-nums">
                        {invalidRows.length}
                      </p>
                    </div>
                  </div>

                  <div className="max-h-56 overflow-y-auto rounded-2xl border border-slate-200 divide-y divide-slate-100">
                    {rows.map((r) => {
                      const exp = getExpirationStatus(r.payload.caducidad);
                      const statusNote =
                        exp.status === 'expired'
                          ? 'Caducado (Poka-Yoke)'
                          : exp.status === 'soon'
                            ? `FEFO (${exp.label})`
                            : r.payload.cantidadInicial <= 2
                              ? 'Saldo bajo'
                              : 'Normal';
                      return (
                        <div key={r.rowNumber} className="px-4 py-2.5 flex items-start justify-between gap-3 text-xs">
                          <div className="min-w-0">
                            <p className="font-mono font-bold text-slate-900">
                              Fila {r.rowNumber}: {r.payload.ubicacion || '—'} · {r.payload.sku || '—'}
                            </p>
                            {r.errors.length > 0 ? (
                              <p className="text-rose-700 mt-0.5">{r.errors[0]}</p>
                            ) : (
                              <p className="text-slate-500 mt-0.5">
                                {[
                                  `${r.payload.cantidadInicial} pzs`,
                                  r.payload.talla ? `Talla ${r.payload.talla}` : '',
                                  r.payload.lote ? `Lote ${r.payload.lote}` : '',
                                  r.payload.caducidad ? `Cad. ${r.payload.caducidad}` : '',
                                  r.payload.responsableFijo,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}{' '}
                                ·{' '}
                                <span
                                  className={
                                    exp.status === 'expired'
                                      ? 'font-semibold text-rose-700'
                                      : exp.status === 'soon'
                                        ? 'font-semibold text-amber-700'
                                        : 'text-slate-600'
                                  }
                                >
                                  {statusNote}
                                </span>
                              </p>
                            )}
                          </div>
                          {r.errors.length === 0 ? (
                            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                          ) : (
                            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                          )}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>

            <div className="px-6 py-4 border-t border-slate-200 bg-slate-50 flex items-center justify-end gap-3">
              <button
                type="button"
                disabled={importing}
                onClick={onClose}
                className="min-h-[46px] px-4 rounded-xl bg-white border border-slate-200 hover:bg-slate-100 text-slate-700 text-sm font-semibold cursor-pointer"
              >
                Cancelar
              </button>
              <motion.button
                type="button"
                disabled={validRows.length === 0 || importing}
                whileTap={{ scale: 0.97 }}
                onClick={() => void handleConfirmImport()}
                className="min-h-[46px] px-5 rounded-xl bg-blue-700 hover:bg-blue-800 disabled:opacity-50 text-white text-sm font-semibold cursor-pointer"
              >
                {importing
                  ? 'Importando...'
                  : `Importar ${validRows.length} localizador${validRows.length === 1 ? '' : 'es'}`}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
