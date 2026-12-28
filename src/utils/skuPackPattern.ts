import { normalizeSku } from './validation';

const STORAGE_KEY = 'marbete_sku_pack_patterns_v1';
export const MIN_PACK_SIZE = 2;
export const MAX_PACK_SIZE = 500;

type PackPatternMap = Record<string, number>;

function readMap(): PackPatternMap {
  if (typeof window === 'undefined') return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
    const clean: PackPatternMap = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      const sku = normalizeSku(k);
      const num = typeof v === 'number' ? Math.trunc(v) : NaN;
      if (sku && Number.isInteger(num) && num >= MIN_PACK_SIZE && num <= MAX_PACK_SIZE) {
        clean[sku] = num;
      }
    }
    return clean;
  } catch {
    return {};
  }
}

function writeMap(map: PackPatternMap): void {
  if (typeof window === 'undefined') return;
  try {
    if (Object.keys(map).length === 0) {
      window.localStorage.removeItem(STORAGE_KEY);
    } else {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(map));
    }
  } catch {
    // ignore storage quota errors
  }
}

export function getSkuPackSize(sku: string): number | null {
  const key = normalizeSku(sku);
  if (!key) return null;
  const map = readMap();
  return map[key] ?? null;
}

export function setSkuPackSize(sku: string, packSize: number | null): number | null {
  const key = normalizeSku(sku);
  if (!key) return null;
  const map = readMap();
  if (packSize === null) {
    delete map[key];
    writeMap(map);
    return null;
  }
  const safe = Math.trunc(packSize);
  if (!Number.isInteger(safe) || safe < MIN_PACK_SIZE || safe > MAX_PACK_SIZE) {
    throw new Error(`El patrón debe ser un entero entre ${MIN_PACK_SIZE} y ${MAX_PACK_SIZE} pzs.`);
  }
  map[key] = safe;
  writeMap(map);
  return safe;
}

export function buildPackQuickSteps(packSize: number, count = 3): number[] {
  const safe = Math.max(MIN_PACK_SIZE, Math.trunc(packSize));
  const steps: number[] = [];
  for (let i = 1; i <= count; i += 1) {
    steps.push(safe * i);
  }
  return steps;
}
