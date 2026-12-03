import type { CreateLocatorInput, Locator } from '../types/warehouse';

// Límites de validación para localizadores Rack A (sincronizados con Supabase)
export const BLUEPRINT_LIMITS = {
  UID_MAX: 128,
  DISPLAY_NAME_MAX: 80,
  PHOTO_URL_MAX: 500,
  EMAIL_MAX: 120,
  UBICACION_MIN: 6,
  UBICACION_MAX: 7,
  SKU_MIN: 2,
  SKU_MAX: 40,
  LOTE_MIN: 0,
  LOTE_MAX: 40,
  TALLA_MIN: 0,
  TALLA_MAX: 20,
  RESPONSABLE_MIN: 2,
  RESPONSABLE_MAX: 80,
  DESCRIPCION_MAX: 200,
  CANTIDAD_MIN: 1,
  CANTIDAD_MAX: 1000000,
} as const;

export const UBICACION_REGEX = /^A-(0[1-9]|[1-4][0-9]|5[0-4])-1$/;
export const SKU_REGEX = /^[a-zA-Z0-9._\-/]+$/;
export const CADUCIDAD_REGEX = /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/;
export const ID_REGEX = /^[a-zA-Z0-9_\-]+$/;

export function normalizeSku(raw: string): string {
  return raw.trim().toUpperCase().replace(/\s+/g, '');
}

export function normalizeStandardTalla(raw: string): string {
  const cleaned = raw.trim();
  const upper = cleaned.toUpperCase();
  if (
    !cleaned ||
    upper === 'NO APLICA' ||
    upper === 'N/A' ||
    upper === 'NA' ||
    upper === 'SIN TALLA' ||
    upper === '-'
  ) {
    return '';
  }
  if (upper === 'CH' || upper === 'M' || upper === 'G' || upper === 'XG') {
    return upper;
  }
  if (upper === 'UNICA' || upper === 'ÚNICA') {
    return 'Única';
  }
  return cleaned;
}

export function normalizeCsvDate(raw: string): string {
  const trimmed = raw.trim();
  const upper = trimmed.toUpperCase();
  if (
    !trimmed ||
    upper === 'NO APLICA' ||
    upper === 'N/A' ||
    upper === 'NA' ||
    upper === 'SIN CADUCIDAD' ||
    upper === '-'
  ) {
    return '';
  }
  // Convierte DD/MM/YYYY o DD-MM-YYYY común de Excel es-MX a AAAA-MM-DD
  const dmy = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(trimmed);
  if (dmy) {
    const day = dmy[1].padStart(2, '0');
    const month = dmy[2].padStart(2, '0');
    const year = dmy[3];
    return `${year}-${month}-${day}`;
  }
  return trimmed;
}

export function isValidCalendarDate(isoDate: string): boolean {
  if (!CADUCIDAD_REGEX.test(isoDate)) return false;
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(y, m - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d;
}

export function normalizeUbicacion(raw: string): string {
  const cleaned = raw.trim().toUpperCase().replace(/\s+/g, '');
  // Permite escribir A-1-1 y normaliza visualmente solo si coincide patrón simple
  const match = /^A-(\d{1,2})-(\d{1,2})$/.exec(cleaned);
  if (match) {
    const bay = match[1].padStart(2, '0');
    const level = String(parseInt(match[2], 10));
    return `A-${bay}-${level}`;
  }
  return cleaned;
}

export function extractBayNumber(ubicacion: string): number {
  const match = /^A-(\d{2})-/.exec(ubicacion);
  return match ? parseInt(match[1], 10) : 0;
}

export function extractLevelNumber(ubicacion: string): number {
  const match = /^A-\d{2}-(\d+)$/.exec(ubicacion);
  return match ? parseInt(match[1], 10) : 0;
}

export function compareUbicaciones(a: string, b: string): number {
  const bayDiff = extractBayNumber(a) - extractBayNumber(b);
  if (bayDiff !== 0) return bayDiff;
  return extractLevelNumber(a) - extractLevelNumber(b);
}

export interface LocatorValidationErrors {
  ubicacion?: string;
  sku?: string;
  lote?: string;
  caducidad?: string;
  talla?: string;
  cantidadInicial?: string;
  saldoActual?: string;
  responsableFijo?: string;
  descripcion?: string;
}

export function validateLocatorForm(
  input: CreateLocatorInput & { saldoActual?: number },
  existingLocators: Locator[],
  editingId?: string
): LocatorValidationErrors {
  const errors: LocatorValidationErrors = {};
  const ubicacion = normalizeUbicacion(input.ubicacion);
  const sku = input.sku.trim();
  const lote = input.lote.trim();
  const caducidad = input.caducidad.trim();
  const talla = input.talla.trim();
  const responsable = input.responsableFijo.trim();
  const descripcion = (input.descripcion ?? '').trim();

  if (!ubicacion) {
    errors.ubicacion = 'La ubicación es obligatoria.';
  } else if (!UBICACION_REGEX.test(ubicacion)) {
    errors.ubicacion = 'Formato válido: A-01-1 hasta A-54-1 (ej. A-08-1).';
  } else {
    const duplicate = existingLocators.find(
      (loc) => loc.ubicacion === ubicacion && loc.id !== editingId
    );
    if (duplicate) {
      errors.ubicacion = `La ubicación ${ubicacion} ya está ocupada (${duplicate.sku}).`;
    }
  }

  if (!sku) {
    errors.sku = 'La clave (SKU) es obligatoria.';
  } else if (sku.length < BLUEPRINT_LIMITS.SKU_MIN || sku.length > BLUEPRINT_LIMITS.SKU_MAX) {
    errors.sku = `Debe tener entre ${BLUEPRINT_LIMITS.SKU_MIN} y ${BLUEPRINT_LIMITS.SKU_MAX} caracteres.`;
  } else if (!SKU_REGEX.test(sku)) {
    errors.sku = 'Solo letras, números y . _ - / sin espacios.';
  }

  if (lote.length > BLUEPRINT_LIMITS.LOTE_MAX) {
    errors.lote = `Máximo ${BLUEPRINT_LIMITS.LOTE_MAX} caracteres.`;
  }

  if (caducidad && !isValidCalendarDate(caducidad)) {
    errors.caducidad = 'Usa una fecha real válida (AAAA-MM-DD).';
  }

  if (talla.length > BLUEPRINT_LIMITS.TALLA_MAX) {
    errors.talla = `Máximo ${BLUEPRINT_LIMITS.TALLA_MAX} caracteres.`;
  }

  if (
    !Number.isInteger(input.cantidadInicial) ||
    input.cantidadInicial < BLUEPRINT_LIMITS.CANTIDAD_MIN ||
    input.cantidadInicial > BLUEPRINT_LIMITS.CANTIDAD_MAX
  ) {
    errors.cantidadInicial = 'Ingresa un entero mayor o igual a 1.';
  }

  if (editingId && input.saldoActual !== undefined) {
    if (
      !Number.isInteger(input.saldoActual) ||
      input.saldoActual < 0 ||
      input.saldoActual > BLUEPRINT_LIMITS.CANTIDAD_MAX
    ) {
      errors.saldoActual = 'El saldo debe ser un entero mayor o igual a 0.';
    }
  }

  if (!responsable) {
    errors.responsableFijo = 'El responsable fijo es obligatorio.';
  } else if (
    responsable.length < BLUEPRINT_LIMITS.RESPONSABLE_MIN ||
    responsable.length > BLUEPRINT_LIMITS.RESPONSABLE_MAX
  ) {
    errors.responsableFijo = `Debe tener entre ${BLUEPRINT_LIMITS.RESPONSABLE_MIN} y ${BLUEPRINT_LIMITS.RESPONSABLE_MAX} caracteres.`;
  }

  if (descripcion.length > BLUEPRINT_LIMITS.DESCRIPCION_MAX) {
    errors.descripcion = `Máximo ${BLUEPRINT_LIMITS.DESCRIPCION_MAX} caracteres.`;
  }

  return errors;
}

export function sanitizeLocatorPayload(raw: CreateLocatorInput): CreateLocatorInput {
  return {
    ubicacion: normalizeUbicacion(raw.ubicacion).slice(0, BLUEPRINT_LIMITS.UBICACION_MAX),
    sku: raw.sku.trim().slice(0, BLUEPRINT_LIMITS.SKU_MAX),
    lote: raw.lote.trim().slice(0, BLUEPRINT_LIMITS.LOTE_MAX),
    caducidad: raw.caducidad.trim().slice(0, 10),
    talla: raw.talla.trim().slice(0, BLUEPRINT_LIMITS.TALLA_MAX),
    cantidadInicial: Math.max(1, Math.min(BLUEPRINT_LIMITS.CANTIDAD_MAX, Math.trunc(raw.cantidadInicial))),
    responsableFijo: raw.responsableFijo.trim().slice(0, BLUEPRINT_LIMITS.RESPONSABLE_MAX),
    descripcion: (raw.descripcion ?? '').trim().slice(0, BLUEPRINT_LIMITS.DESCRIPCION_MAX),
  };
}
