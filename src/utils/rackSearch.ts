import type { Locator, RackLetter } from '../types/warehouse';
import { formatCaducidadDisplay } from './expiration';
import { extractRackLetter, isLocatorEmpty } from './validation';

export type SearchMatchField =
  | 'ubicacion'
  | 'sku'
  | 'lote'
  | 'descripcion'
  | 'responsable';

export interface TermPredictionSuggestion {
  kind: 'term';
  key: string;
  field: Exclude<SearchMatchField, 'ubicacion'>;
  value: string;
  label: string;
  matchCount: number;
  locationCount: number;
  totalSaldo: number;
  racks: RackLetter[];
  score: number;
}

export interface LocatorPredictionSuggestion {
  kind: 'locator';
  key: string;
  locator: Locator;
  rack: RackLetter;
  inCurrentRack: boolean;
  matchedField: SearchMatchField;
  empty: boolean;
  score: number;
}

export type RackSearchSuggestion = TermPredictionSuggestion | LocatorPredictionSuggestion;

export interface HighlightSegment {
  text: string;
  match: boolean;
}

/**
 * Normaliza texto para búsquedas en español: minúsculas, sin acentos ni espacios repetidos.
 */
export function normalizeSearchText(raw: string): string {
  return raw
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function compactAlphanumeric(raw: string): string {
  return normalizeSearchText(raw).replace(/[\s\-_/]+/g, '');
}

/**
 * Convierte entradas flexibles de ubicación ("a 1", "A-1-1", "b05", "c12")
 * en formas canónicas comparables contra "A-01-1".
 */
function buildUbicacionQueryVariant(rawNormalized: string): string | null {
  const m = /^([a-l])[\s-]?(\d{1,2})(?:[\s-]?(\d))?$/.exec(rawNormalized);
  if (!m) return null;
  const rack = m[1];
  const bay = m[2].padStart(2, '0');
  const level = m[3];
  return level ? `${rack}-${bay}-${level}` : `${rack}-${bay}-`;
}

export function tokenizeSearchQuery(raw: string): string[] {
  const normalized = normalizeSearchText(raw);
  if (!normalized) return [];
  return normalized.split(' ').filter(Boolean);
}

function getUbicacionSearchBlob(ubicacion: string): {
  norm: string;
  compact: string;
} {
  const norm = normalizeSearchText(ubicacion);
  return {
    norm,
    compact: norm.replace(/[\s-]+/g, ''),
  };
}

/**
 * Comprueba si un localizador coincide con una búsqueda por ubicación, SKU,
 * lote, descripción, responsable, talla o caducidad (insensible a acentos y con
 * soporte multipalabra tipo AND).
 */
export function matchesLocatorSearch(loc: Locator, rawQuery: string): boolean {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) return true;

  const ub = getUbicacionSearchBlob(loc.ubicacion);
  const compactQuery = compactAlphanumeric(rawQuery);

  // Coincidencia directa por formato flexible de localizador ("a 1 1", "b-5", "c081")
  const ubVariant = buildUbicacionQueryVariant(normQuery);
  const hasExplicitSeparator = /^[a-l][\s-]\d/.test(normQuery);
  if (ubVariant) {
    if (ub.norm.startsWith(ubVariant)) return true;
    // Si escribió separador explícito ("a-1", "a 1", "b-5"), respetar exactamente esa columna
    if (hasExplicitSeparator) return false;
  }
  if (
    !hasExplicitSeparator &&
    compactQuery.length >= 2 &&
    /^[a-l]\d+$/.test(compactQuery) &&
    ub.compact.startsWith(compactQuery)
  ) {
    return true;
  }

  const haystackNorm = [
    ub.norm,
    normalizeSearchText(loc.sku),
    normalizeSearchText(loc.lote),
    normalizeSearchText(loc.descripcion),
    normalizeSearchText(loc.responsableFijo),
    normalizeSearchText(loc.talla),
    normalizeSearchText(loc.caducidad),
    normalizeSearchText(formatCaducidadDisplay(loc.caducidad)),
  ];
  const haystackCompact = [
    ub.compact,
    compactAlphanumeric(loc.sku),
    compactAlphanumeric(loc.lote),
  ];

  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return true;

  return tokens.every((token) => {
    const tokenCompact = token.replace(/[\s\-_/]+/g, '');
    const tokenUbVariant = buildUbicacionQueryVariant(token);
    if (tokenUbVariant) {
      if (ub.norm.startsWith(tokenUbVariant)) return true;
      // Si el usuario escribió separador explícito ("a-1", "b-5"), no ampliar a "a-10"
      if (/^[a-l][\s-]\d/.test(token)) return false;
    }
    if (haystackNorm.some((field) => field.includes(token))) return true;
    if (tokenCompact.length >= 2 && haystackCompact.some((field) => field.includes(tokenCompact))) {
      return true;
    }
    return false;
  });
}

function scoreFieldMatch(
  rawValue: string,
  normQuery: string,
  compactQuery: string,
  weights: { exact: number; prefix: number; wordPrefix: number; contains: number; compactContains: number }
): number {
  const norm = normalizeSearchText(rawValue);
  if (!norm) return 0;
  if (norm === normQuery) return weights.exact;
  if (norm.startsWith(normQuery)) return weights.prefix;
  const words = norm.split(/[\s\-_/.,;:()]+/);
  if (words.some((w) => w.startsWith(normQuery))) return weights.wordPrefix;
  if (norm.includes(normQuery)) return weights.contains;
  if (compactQuery.length >= 2) {
    const compact = norm.replace(/[\s\-_/]+/g, '');
    if (compact === compactQuery) return weights.exact - 10;
    if (compact.startsWith(compactQuery)) return weights.prefix - 15;
    if (compact.includes(compactQuery)) return weights.compactContains;
  }
  return 0;
}

function evaluateLocatorMatch(
  loc: Locator,
  normQuery: string,
  compactQuery: string,
  ubVariant: string | null,
  currentRack: RackLetter | 'TODOS'
): { score: number; matchedField: SearchMatchField; inCurrentRack: boolean } | null {
  if (!matchesLocatorSearch(loc, normQuery)) return null;

  const rack = extractRackLetter(loc.ubicacion);
  const inCurrentRack = currentRack === 'TODOS' || rack === currentRack;

  const candidates: Array<{ field: SearchMatchField; score: number }> = [];

  const ubNorm = normalizeSearchText(loc.ubicacion);
  const ubCompact = ubNorm.replace(/[\s-]+/g, '');
  let ubScore = scoreFieldMatch(loc.ubicacion, normQuery, compactQuery, {
    exact: 1000,
    prefix: 860,
    wordPrefix: 720,
    contains: 540,
    compactContains: 520,
  });
  if (ubVariant && ubNorm.startsWith(ubVariant)) {
    const exactVariant = ubVariant.endsWith('-') ? ubNorm === `${ubVariant}1` : ubNorm === ubVariant;
    ubScore = Math.max(ubScore, exactVariant ? 980 : 880);
  } else if (compactQuery.length >= 2 && ubCompact.startsWith(compactQuery)) {
    ubScore = Math.max(ubScore, 840);
  }
  if (ubScore > 0) candidates.push({ field: 'ubicacion', score: ubScore });

  const skuScore = scoreFieldMatch(loc.sku, normQuery, compactQuery, {
    exact: 960,
    prefix: 830,
    wordPrefix: 750,
    contains: 560,
    compactContains: 530,
  });
  if (skuScore > 0) candidates.push({ field: 'sku', score: skuScore });

  const loteScore = scoreFieldMatch(loc.lote, normQuery, compactQuery, {
    exact: 920,
    prefix: 790,
    wordPrefix: 710,
    contains: 520,
    compactContains: 500,
  });
  if (loteScore > 0) candidates.push({ field: 'lote', score: loteScore });

  const descScore = scoreFieldMatch(loc.descripcion, normQuery, compactQuery, {
    exact: 880,
    prefix: 740,
    wordPrefix: 640,
    contains: 430,
    compactContains: 400,
  });
  if (descScore > 0) candidates.push({ field: 'descripcion', score: descScore });

  const respScore = scoreFieldMatch(loc.responsableFijo, normQuery, compactQuery, {
    exact: 810,
    prefix: 670,
    wordPrefix: 590,
    contains: 380,
    compactContains: 360,
  });
  if (respScore > 0) candidates.push({ field: 'responsable', score: respScore });

  // Si coincidió por combinación multipalabra (ej. "guante LT-10") o talla/caducidad
  if (candidates.length === 0) {
    const fallbackField: SearchMatchField = !isLocatorEmpty(loc) ? 'descripcion' : 'ubicacion';
    candidates.push({ field: fallbackField, score: 350 });
  }

  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];

  const rackBoost = inCurrentRack ? 90 : 0;
  const stockBoost = loc.saldoActual > 0 ? 35 : isLocatorEmpty(loc) ? -25 : 0;

  return {
    score: best.score + rackBoost + stockBoost,
    matchedField: best.field,
    inCurrentRack,
  };
}

export interface RackSearchSuggestionGroups {
  terms: TermPredictionSuggestion[];
  currentRackLocators: LocatorPredictionSuggestion[];
  otherRackLocators: LocatorPredictionSuggestion[];
  totalMatchingInCurrentRack: number;
  totalMatchingOtherRacks: number;
}

export function buildRackSearchSuggestions(
  allLocators: Locator[],
  rawQuery: string,
  currentRack: RackLetter | 'TODOS',
  options?: { maxTerms?: number; maxCurrentLocators?: number; maxOtherLocators?: number }
): RackSearchSuggestionGroups {
  const normQuery = normalizeSearchText(rawQuery);
  if (!normQuery) {
    return {
      terms: [],
      currentRackLocators: [],
      otherRackLocators: [],
      totalMatchingInCurrentRack: 0,
      totalMatchingOtherRacks: 0,
    };
  }

  const maxTerms = options?.maxTerms ?? 4;
  const maxCurrentLocators = options?.maxCurrentLocators ?? 5;
  const maxOtherLocators = options?.maxOtherLocators ?? 4;
  const compactQuery = compactAlphanumeric(rawQuery);
  const ubVariant = buildUbicacionQueryVariant(normQuery);

  const termBuckets = new Map<
    string,
    {
      field: Exclude<SearchMatchField, 'ubicacion'>;
      value: string;
      score: number;
      matchCount: number;
      locations: Set<string>;
      racks: Set<RackLetter>;
      totalSaldo: number;
    }
  >();

  const registerTerm = (
    field: Exclude<SearchMatchField, 'ubicacion'>,
    rawVal: string,
    loc: Locator,
    score: number
  ) => {
    const cleaned = rawVal.trim();
    if (!cleaned || score <= 0) return;
    const key = `${field}:${normalizeSearchText(cleaned)}`;
    const rack = extractRackLetter(loc.ubicacion);
    const existing = termBuckets.get(key);
    if (existing) {
      existing.matchCount += 1;
      existing.locations.add(loc.ubicacion);
      existing.racks.add(rack);
      existing.totalSaldo += Math.max(0, loc.saldoActual);
      if (score > existing.score) existing.score = score;
    } else {
      termBuckets.set(key, {
        field,
        value: cleaned,
        score,
        matchCount: 1,
        locations: new Set([loc.ubicacion]),
        racks: new Set([rack]),
        totalSaldo: Math.max(0, loc.saldoActual),
      });
    }
  };

  const currentMatches: LocatorPredictionSuggestion[] = [];
  const otherMatches: LocatorPredictionSuggestion[] = [];

  for (const loc of allLocators) {
    const evaluated = evaluateLocatorMatch(loc, normQuery, compactQuery, ubVariant, currentRack);
    if (!evaluated) continue;

    const rack = extractRackLetter(loc.ubicacion);
    const suggestion: LocatorPredictionSuggestion = {
      kind: 'locator',
      key: `loc:${loc.id}`,
      locator: loc,
      rack,
      inCurrentRack: evaluated.inCurrentRack,
      matchedField: evaluated.matchedField,
      empty: isLocatorEmpty(loc),
      score: evaluated.score,
    };

    if (evaluated.inCurrentRack) {
      currentMatches.push(suggestion);
    } else {
      otherMatches.push(suggestion);
    }

    // Agrupación para predicción de términos repetidos (SKU, Lote, Descripción, Responsable)
    const skuScore = scoreFieldMatch(loc.sku, normQuery, compactQuery, {
      exact: 960,
      prefix: 830,
      wordPrefix: 750,
      contains: 560,
      compactContains: 530,
    });
    if (skuScore > 0) registerTerm('sku', loc.sku, loc, skuScore);

    const loteScore = scoreFieldMatch(loc.lote, normQuery, compactQuery, {
      exact: 920,
      prefix: 790,
      wordPrefix: 710,
      contains: 520,
      compactContains: 500,
    });
    if (loteScore > 0) registerTerm('lote', loc.lote, loc, loteScore);

    const descScore = scoreFieldMatch(loc.descripcion, normQuery, compactQuery, {
      exact: 880,
      prefix: 740,
      wordPrefix: 640,
      contains: 430,
      compactContains: 400,
    });
    if (descScore > 0) registerTerm('descripcion', loc.descripcion, loc, descScore);

    const respScore = scoreFieldMatch(loc.responsableFijo, normQuery, compactQuery, {
      exact: 810,
      prefix: 670,
      wordPrefix: 590,
      contains: 380,
      compactContains: 360,
    });
    if (respScore > 0) registerTerm('responsable', loc.responsableFijo, loc, respScore);
  }

  currentMatches.sort((a, b) => b.score - a.score || a.locator.ubicacion.localeCompare(b.locator.ubicacion));
  otherMatches.sort((a, b) => b.score - a.score || a.locator.ubicacion.localeCompare(b.locator.ubicacion));

  // Priorizar predicciones agrupadas útiles (que agrupan ≥2 registros o coinciden con SKU/Lote/Descripción/Resp.)
  // Evita duplicar exactamente un único término que ya es igual al texto escrito
  const terms: TermPredictionSuggestion[] = Array.from(termBuckets.entries())
    .map(([key, bucket]) => ({
      kind: 'term' as const,
      key: `term:${key}`,
      field: bucket.field,
      value: bucket.value,
      label: bucket.value,
      matchCount: bucket.matchCount,
      locationCount: bucket.locations.size,
      totalSaldo: bucket.totalSaldo,
      racks: Array.from(bucket.racks).sort(),
      score:
        bucket.score +
        (bucket.locations.size >= 2 ? 75 : 0) +
        Math.min(40, bucket.locations.size * 5),
    }))
    .filter((term) => {
      // Si el usuario ya escribió exactamente el término y solo existe en 1 ubicación, ya se ve abajo
      const isExactSame = normalizeSearchText(term.value) === normQuery;
      if (isExactSame && term.locationCount <= 1) return false;
      return term.locationCount >= 2 || term.field !== 'responsable';
    })
    .sort((a, b) => b.score - a.score || b.locationCount - a.locationCount)
    .slice(0, maxTerms);

  return {
    terms,
    currentRackLocators: currentMatches.slice(0, maxCurrentLocators),
    otherRackLocators: otherMatches.slice(0, maxOtherLocators),
    totalMatchingInCurrentRack: currentMatches.length,
    totalMatchingOtherRacks: otherMatches.length,
  };
}

/**
 * Divide un texto en segmentos para resaltar coincidencias ignorando acentos y mayúsculas.
 * Seguro contra XSS porque devuelve datos planos para renderizar con React.
 */
export function buildHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
  if (!text) return [];
  const tokens = tokenizeSearchQuery(rawQuery);
  if (tokens.length === 0) return [{ text, match: false }];

  // Mapa de cada carácter normalizado al índice en el texto original
  const normChars: string[] = [];
  const charToOrigIndex: number[] = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    const stripped = ch.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
    for (let j = 0; j < stripped.length; j += 1) {
      normChars.push(stripped[j]);
      charToOrigIndex.push(i);
    }
  }
  const normText = normChars.join('');
  const matchedOrig = new Array<boolean>(text.length).fill(false);

  for (const token of tokens) {
    if (token.length < 1) continue;
    let start = 0;
    while (start < normText.length) {
      const idx = normText.indexOf(token, start);
      if (idx === -1) break;
      const end = idx + token.length;
      for (let k = idx; k < end; k += 1) {
        const origIdx = charToOrigIndex[k];
        if (origIdx !== undefined) matchedOrig[origIdx] = true;
      }
      start = end;
    }
  }

  const segments: HighlightSegment[] = [];
  let currentMatch = matchedOrig[0];
  let buffer = text[0];
  for (let i = 1; i < text.length; i += 1) {
    if (matchedOrig[i] === currentMatch) {
      buffer += text[i];
    } else {
      segments.push({ text: buffer, match: currentMatch });
      currentMatch = matchedOrig[i];
      buffer = text[i];
    }
  }
  segments.push({ text: buffer, match: currentMatch });
  return segments;
}

export function getSearchFieldLabel(field: SearchMatchField): string {
  switch (field) {
    case 'ubicacion':
      return 'Localizador';
    case 'sku':
      return 'SKU';
    case 'lote':
      return 'Lote';
    case 'descripcion':
      return 'Descripción';
    case 'responsable':
      return 'Responsable';
  }
}
