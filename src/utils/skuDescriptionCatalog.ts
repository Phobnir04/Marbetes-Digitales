import { BLUEPRINT_LIMITS, normalizeSku } from './validation';

const STORAGE_KEY = 'marbete_sku_desc_catalog_v1';

export type SkuCatalogMap = Record<string, string>;

export interface SkuCatalogEntry {
  sku: string;
  descripcion: string;
}

export interface ParsedSkuCatalogRowError {
  rowNumber: number;
  reason: string;
}

export interface ParsedSkuCatalogResult {
  entries: SkuCatalogEntry[];
  errors: ParsedSkuCatalogRowError[];
  duplicateCount: number;
  delimiter: ',' | ';' | '\t';
}

function normalizeHeader(raw: string): string {
  return raw
    .replace(/^\uFEFF/, '')
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function sanitizeDescription(raw: string): string {
  return raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, BLUEPRINT_LIMITS.DESCRIPCION_MAX);
}

function normalizeCatalogSku(raw: string): string {
  return normalizeSku(raw.replace(/^\uFEFF/, '')).replace(/\s+/g, '').slice(0, BLUEPRINT_LIMITS.SKU_MAX);
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  if (/[",\n\r;]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

function detectDelimiter(sampleLine: string): ',' | ';' | '\t' {
  const countOutsideQuotes = (delim: string): number => {
    let inQuotes = false;
    let count = 0;
    for (let i = 0; i < sampleLine.length; i++) {
      const ch = sampleLine[i];
      if (ch === '"') {
        if (inQuotes && sampleLine[i + 1] === '"') {
          i++;
        } else {
          inQuotes = !inQuotes;
        }
      } else if (!inQuotes && ch === delim) {
        count++;
      }
    }
    return count;
  };

  const tabs = countOutsideQuotes('\t');
  const semis = countOutsideQuotes(';');
  const commas = countOutsideQuotes(',');

  if (tabs >= semis && tabs >= commas && tabs > 0) return '\t';
  if (semis > commas) return ';';
  return ',';
}

function parseDelimitedLine(line: string, delimiter: ',' | ';' | '\t'): string[] {
  const cells: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (!inQuotes && ch === delimiter) {
      cells.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current);
  return cells;
}

function isSkuHeaderAlias(normalized: string): boolean {
  return (
    normalized === 'sku' ||
    normalized === 'clave' ||
    normalized === 'codigo' ||
    normalized === 'codigo sku' ||
    normalized === 'clave sku' ||
    normalized === 'clave producto' ||
    normalized === 'codigo producto' ||
    normalized === 'articulo' ||
    normalized === 'item'
  );
}

function isDescHeaderAlias(normalized: string): boolean {
  return (
    normalized === 'descripcion' ||
    normalized === 'descripcion del producto' ||
    normalized === 'descripcion producto' ||
    normalized === 'nombre' ||
    normalized === 'nombre producto' ||
    normalized === 'nombre del producto' ||
    normalized === 'producto' ||
    normalized === 'detalle' ||
    normalized === 'description'
  );
}

export function getSkuCatalogMap(): SkuCatalogMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: SkuCatalogMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v !== 'string') continue;
      const sku = normalizeCatalogSku(k);
      const desc = sanitizeDescription(v);
      if (sku && desc) {
        clean[sku] = desc;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeSkuCatalogMap(map: SkuCatalogMap): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
  } catch {
    // Ignore storage quota errors silently
  }
}

export function lookupSkuDescription(sku: string | null | undefined): string {
  if (!sku) return '';
  const key = normalizeCatalogSku(sku);
  if (!key) return '';
  const catalog = getSkuCatalogMap();
  return catalog[key] ?? '';
}

export function getSkuCatalogCount(): number {
  return Object.keys(getSkuCatalogMap()).length;
}

export function setSkuCatalogCache(entries: SkuCatalogEntry[]): SkuCatalogMap {
  const next: SkuCatalogMap = {};
  for (const entry of entries) {
    const sku = normalizeCatalogSku(entry.sku);
    const desc = sanitizeDescription(entry.descripcion);
    if (sku && desc) {
      next[sku] = desc;
    }
  }
  writeSkuCatalogMap(next);
  return next;
}

export function saveSkuCatalogEntries(
  entries: SkuCatalogEntry[],
  mode: 'merge' | 'replace' = 'merge'
): { total: number; added: number; updated: number } {
  const previous = getSkuCatalogMap();
  const next: SkuCatalogMap = mode === 'replace' ? {} : { ...previous };

  let added = 0;
  let updated = 0;

  for (const entry of entries) {
    const sku = normalizeCatalogSku(entry.sku);
    const desc = sanitizeDescription(entry.descripcion);
    if (!sku || !desc) continue;
    if (previous[sku] !== undefined) {
      if (previous[sku] !== desc) {
        updated++;
      }
    } else {
      added++;
    }
    next[sku] = desc;
  }

  writeSkuCatalogMap(next);
  return { total: Object.keys(next).length, added, updated };
}

export function removeSkuCatalogEntry(sku: string): SkuCatalogMap {
  const key = normalizeCatalogSku(sku);
  const current = getSkuCatalogMap();
  if (key in current) {
    delete current[key];
    writeSkuCatalogMap(current);
  }
  return current;
}

export function clearSkuCatalog(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function parseSkuCatalogCsv(text: string): ParsedSkuCatalogResult {
  const cleaned = text.replace(/^\uFEFF/, '');
  const rawLines = cleaned.split(/\r?\n/);
  const nonEmptyLines: { lineNumber: number; content: string }[] = [];

  for (let i = 0; i < rawLines.length; i++) {
    const line = rawLines[i];
    if (line.trim().length > 0) {
      nonEmptyLines.push({ lineNumber: i + 1, content: line });
    }
  }

  if (nonEmptyLines.length === 0) {
    return {
      entries: [],
      errors: [{ rowNumber: 1, reason: 'El archivo está vacío.' }],
      duplicateCount: 0,
      delimiter: ',',
    };
  }

  const delimiter = detectDelimiter(nonEmptyLines[0].content);
  const firstCells = parseDelimitedLine(nonEmptyLines[0].content, delimiter).map(normalizeHeader);

  let idxSku = firstCells.findIndex(isSkuHeaderAlias);
  let idxDesc = firstCells.findIndex(isDescHeaderAlias);
  let startIndex = 0;

  if (idxSku !== -1 && idxDesc !== -1 && idxSku !== idxDesc) {
    startIndex = 1;
  } else {
    // Sin encabezados reconocibles: si tiene al menos 2 columnas, asumir SKU | Descripción
    if (firstCells.length >= 2) {
      idxSku = 0;
      idxDesc = 1;
      startIndex = 0;
    } else {
      return {
        entries: [],
        errors: [
          {
            rowNumber: 1,
            reason:
              'No se encontraron columnas válidas. Usa encabezados "SKU" y "Descripción" separados por coma, punto y coma o tabulador.',
          },
        ],
        duplicateCount: 0,
        delimiter,
      };
    }
  }

  const seen = new Map<string, SkuCatalogEntry>();
  const errors: ParsedSkuCatalogRowError[] = [];
  let duplicateCount = 0;

  for (let i = startIndex; i < nonEmptyLines.length; i++) {
    const { lineNumber, content } = nonEmptyLines[i];
    const cells = parseDelimitedLine(content, delimiter);
    const sku = normalizeCatalogSku(cells[idxSku] ?? '');
    const descripcion = sanitizeDescription(cells[idxDesc] ?? '');

    if (!sku) {
      errors.push({ rowNumber: lineNumber, reason: 'Falta el código SKU.' });
      continue;
    }
    if (sku.length < BLUEPRINT_LIMITS.SKU_MIN) {
      errors.push({ rowNumber: lineNumber, reason: `SKU "${sku}" demasiado corto.` });
      continue;
    }
    if (!descripcion) {
      errors.push({ rowNumber: lineNumber, reason: `Falta la descripción para ${sku}.` });
      continue;
    }

    if (seen.has(sku)) {
      duplicateCount++;
    }
    seen.set(sku, { sku, descripcion });
  }

  return {
    entries: Array.from(seen.values()),
    errors,
    duplicateCount,
    delimiter,
  };
}

export function exportSkuCatalogTemplateCsv(includeExisting = false): void {
  const header = 'SKU,Descripción';
  const rows: string[] = [header];

  if (includeExisting) {
    const map = getSkuCatalogMap();
    const sorted = Object.entries(map).sort(([a], [b]) => a.localeCompare(b, 'es'));
    for (const [sku, desc] of sorted) {
      rows.push(`${escapeCsvCell(sku)},${escapeCsvCell(desc)}`);
    }
  } else {
    rows.push('30678-00,Ejemplo de descripción del producto');
    rows.push('C0477-00,Otro producto del catálogo');
  }

  const csvContent = `\uFEFF${rows.join('\r\n')}\r\n`;
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.setAttribute(
    'download',
    includeExisting ? 'catalogo-descripciones-sku.csv' : 'plantilla-descripciones-sku.csv'
  );
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
