import type { RackLetter } from '../types/warehouse';

export const MIN_QR_10X15_CM = 5.0;
export const MAX_QR_10X15_CM = 10.0;
export const DEFAULT_QR_10X15_CM = 8.2;

const FRENTE_RACKS: ReadonlySet<RackLetter> = new Set(['B', 'C', 'F', 'G', 'J']);
const FONDO_RACKS: ReadonlySet<RackLetter> = new Set(['A', 'D', 'E', 'H', 'I']);

export function getRackPositionLabel(rack: RackLetter): 'Frente' | 'Fondo' | null {
  if (FRENTE_RACKS.has(rack)) return 'Frente';
  if (FONDO_RACKS.has(rack)) return 'Fondo';
  return null;
}

export function clampQr10x15Cm(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_QR_10X15_CM;
  return Math.max(MIN_QR_10X15_CM, Math.min(MAX_QR_10X15_CM, Number(value.toFixed(1))));
}
