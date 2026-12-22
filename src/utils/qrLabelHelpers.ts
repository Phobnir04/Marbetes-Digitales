import type { RackLetter } from '../types/warehouse';

export type QrElementAlign = 'left' | 'center' | 'right';

export const MIN_QR_10X15_CM = 5.0;
export const MAX_QR_10X15_CM = 10.0;
export const DEFAULT_QR_10X15_CM = 8.2;

export const MIN_QR_15X10_CM = 3.5;
export const MAX_QR_15X10_CM = 6.2;
export const MAX_QR_15X10_STACKED_CM = MAX_QR_15X10_CM;
export const MAX_QR_15X10_SPLIT_CM = MAX_QR_15X10_CM;
export const DEFAULT_QR_15X10_CM = 5.6;
export const ZEBRA_15X10_SIDE_ZONE_PCT = 56;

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

export function isZebra15x10SplitLayout(
  qrAlign: QrElementAlign,
  textAlign: QrElementAlign
): boolean {
  return (
    (qrAlign === 'left' && textAlign === 'right') ||
    (qrAlign === 'right' && textAlign === 'left')
  );
}

export function getMaxQr15x10Cm(
  _qrAlign: QrElementAlign = 'center',
  _textAlign: QrElementAlign = 'center'
): number {
  return MAX_QR_15X10_CM;
}

export function clampQr15x10Cm(
  value: number,
  _qrAlign: QrElementAlign = 'center',
  _textAlign: QrElementAlign = 'center'
): number {
  if (!Number.isFinite(value)) return DEFAULT_QR_15X10_CM;
  return Math.max(MIN_QR_15X10_CM, Math.min(MAX_QR_15X10_CM, Number(value.toFixed(1))));
}

export function getZebra15x10SplitPanelMm(qrMm: number, cardW: number = 147): number {
  const minQrPanelMm = cardW * 0.37;
  const maxQrPanelMm = cardW * 0.45; // Garantiza que el bloque de datos abarque al menos 55% (> mitad)
  return Math.min(maxQrPanelMm, Math.max(qrMm + 6, minQrPanelMm));
}
