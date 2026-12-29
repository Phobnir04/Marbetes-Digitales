import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Upload,
  X,
} from 'lucide-react';
import type { CreateLocatorInput, Locator } from '../types/warehouse';
import { formatCaducidadDisplay, getExpirationStatus } from '../utils/expiration';
import { lookupSkuDescription } from '../utils/skuDescriptionCatalog';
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
  onClose: () => void;
  onImportValid: (items: CreateLocatorInput[]) => Promise<number>;
}

interface ParsedCsvRow {
  rowNumber: number;
  payload: CreateLocatorInput;
  errors: string[];
}

function detectCsvDelimiter(headerLine: string): ',' | ';' {
  let commas = 0;
  let semicolons = 0;
  let inQuotes = false;

  for (let i = 0; i < headerLine.length; i++) {
    const ch = headerLine[i];
    if (ch === '"') {
      if (inQuotes && headerLine[i + 1] === '"') {
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes) {
      if (ch === ',') commas += 1;
      else if (ch === ';') semicolons += 1;
    }
  }

  return semicolons > commas ? ';' : ',';
}

function parseCsvLine(line: string, delimiter: ',' | ';' = ','): string[] {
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
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current.trim());
  return result;
}

function parseStrictPositiveInt(raw: string): { value: number; valid: boolean } {
  const cleaned = raw.trim();
  if (!cleaned || !/^\d+$/.test(cleaned)) {
    return { value: 0, valid: false };
  }
  const num = Number(cleaned);
  if (!Number.isSafeInteger(num) || num < 1) {
    return { value: 0, valid: false };
  }
  return { value: num, valid: true };
}

export function CsvImportModal({
  open,
  existingLocators,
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
      setParseError('El archivo debe tener encabezados y al menos 1 fila.');
      return;
    }

    const delimiter = detectCsvDelimiter(lines[0]);
    const headerCells = parseCsvLine(lines[0], delimiter).map((h) => h.toLowerCase());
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
        'Faltan columnas obligatorias: Ubicación, SKU, Cantidad Inicial, Responsable Fijo.'
      );
      return;
    }

    const seenInFile = new Set<string>();
    const parsedRows: ParsedCsvRow[] = [];

    for (let i = 1; i < lines.length; i++) {
      const cells = parseCsvLine(lines[i], delimiter);
      const rawUbicacion = normalizeUbicacion(cells[idxUbicacion] ?? '');
      const rawQtyCell = cells[idxCantidad] ?? '';
      const parsedQty = parseStrictPositiveInt(rawQtyCell);

      const normSku = normalizeSku(cells[idxSku] ?? '');
      const rawDesc = idxDesc !== -1 ? (cells[idxDesc] ?? '').trim() : '';
      const payload: CreateLocatorInput = {
        ubicacion: rawUbicacion,
        sku: normSku,
        lote: idxLote !== -1 ? (cells[idxLote] ?? '').trim() : '',
        caducidad: idxCaducidad !== -1 ? normalizeCsvDate(cells[idxCaducidad] ?? '') : '',
        talla: idxTalla !== -1 ? normalizeStandardTalla(cells[idxTalla] ?? '') : '',
        cantidadInicial: parsedQty.value,
        responsableFijo: (cells[idxResp] ?? '').trim(),
        descripcion: rawDesc || lookupSkuDescription(normSku),
      };

      const validation = validateLocatorForm(payload, existingLocators);
      if (!parsedQty.valid) {
        validation.cantidadInicial = rawQtyCell.trim()
          ? `Cantidad inválida ("${rawQtyCell.trim()}"). Usa solo números enteros ≥ 1.`
          : 'La cantidad inicial es obligatoria (entero ≥ 1).';
      }
      const errList = Object.values(validation).filter((v): v is string => Boolean(v));

      const compositeKey =
        rawUbicacion && payload.sku ? `${rawUbicacion}::${payload.sku}` : '';
      if (compositeKey && seenInFile.has(compositeKey)) {
        errList.push(`SKU ${payload.sku} repetido para ${rawUbicacion} en el archivo.`);
      } else if (compositeKey) {
        seenInFile.add(compositeKey);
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
      setParseError('Elige un archivo con extensión .csv');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      processCsvText(file.name, String(reader.result ?? ''));
    };
    reader.onerror = () => {
      setParseError('No se pudo leer el archivo.');
    };
    reader.readAsText(file, 'utf-8');
  };

  const validRows = useMemo(() => rows.filter((r) => r.errors.length === 0), [rows]);
  const invalidRows = useMemo(() => rows.filter((r) => r.errors.length > 0), [rows]);

  const handleDownloadTemplate = () => {
    const csv =
      '\uFEFFUbicación,SKU,Lote,Caducidad,Talla,Cantidad Inicial,Responsable Fijo,Descripción\r\n' +
      'A-15-1,SKU-1040-AZ,LOT-2026-01,2027-06-30,M,24,Ana López,Camisa operativa azul\r\n' +
      'B-04-1,SKU-GEN-02,,,,15,Ana López,Producto en Rack B\r\n' +
      'B-04-1,SKU-GEN-03,,,,10,Ana López,Segundo SKU en B-04-1\r\n';
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'plantilla-racks-a-l.csv';
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleConfirmImport = async () => {
    if (validRows.length === 0 || importing) return;
    setImporting(true);
    try {
      const imported = await onImportValid(validRows.map((r) => r.payload));
      if (imported > 0) {
        resetState();
        onClose();
      }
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
                    Subir archivo CSV
                  </h2>
                  <p className="text-xs text-slate-500">
                    Carga localizadores de Racks A–L (acepta varios SKUs por ubicación)
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={importing}
                onClick={onClose}
                aria-label="Cerrar"
                className="min-w-[44px] min-h-[44px] rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 flex items-center justify-center cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 overflow-y-auto space-y-5">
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
                  {fileName ? fileName : 'Toca aquí o arrastra tu archivo .CSV'}
                </p>
                <p className="text-xs text-slate-500 mt-1">
                  Obligatorias: Ubicación, SKU, Cantidad Inicial, Responsable · Opcionales: Lote, Caducidad, Talla, Descripción
                </p>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={handleDownloadTemplate}
                  className="min-h-[42px] px-4 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-800 text-xs font-semibold flex items-center gap-1.5 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Descargar plantilla (.csv)</span>
                </button>
                {rows.length > 0 && (
                  <button
                    type="button"
                    onClick={resetState}
                    className="text-xs font-semibold text-slate-500 hover:text-slate-900 cursor-pointer"
                  >
                    Quitar archivo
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
                      <p className="text-xs text-emerald-700 font-medium">Listos para subir</p>
                      <p className="font-mono text-2xl font-bold text-emerald-900 tabular-nums">
                        {validRows.length}
                      </p>
                    </div>
                    <div className="p-3.5 rounded-2xl bg-rose-50 border border-rose-200">
                      <p className="text-xs text-rose-700 font-medium">Con error (omitidos)</p>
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
                          ? 'Caducado'
                          : exp.status === 'soon'
                            ? exp.label
                            : r.payload.cantidadInicial <= 2
                              ? 'Saldo bajo'
                              : 'Listo';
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
                                  r.payload.caducidad
                                    ? `Cad. ${formatCaducidadDisplay(r.payload.caducidad)}`
                                    : '',
                                  r.payload.responsableFijo,
                                  statusNote,
                                ]
                                  .filter(Boolean)
                                  .join(' · ')}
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
                  ? 'Subiendo...'
                  : `Subir ${validRows.length} localizador${validRows.length === 1 ? '' : 'es'}`}
              </motion.button>
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
