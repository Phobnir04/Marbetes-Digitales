import type { CSSProperties } from 'react';
import { QRCodeSVG } from 'qrcode.react';
import type { QrLabelFormat, RackLetter } from '../types/warehouse';
import {
  clampQr10x15Cm,
  DEFAULT_QR_10X15_CM,
  getRackPositionLabel,
} from '../utils/qrLabelHelpers';
import { buildLocatorQrUrl } from '../utils/qrUrl';

export type QrSizePreset = 'standard' | 'large';

interface QrLabelCardProps {
  ubicacion: string;
  rack: RackLetter;
  format: QrLabelFormat;
  qrSize?: QrSizePreset;
  qrWidthCm?: number;
}

export function QrPrintPageStyle({ format }: { format: QrLabelFormat }) {
  const pageRule =
    format === 'zebra_15x10'
      ? '@page { size: 150mm 100mm; margin: 0; }'
      : format === 'zebra_10x15'
        ? '@page { size: 100mm 150mm; margin: 0; }'
        : '@page { size: auto; margin: 10mm; }';

  return <style>{`@media print { ${pageRule} }`}</style>;
}

export function QrLabelCard({
  ubicacion,
  rack,
  format,
  qrSize = 'large',
  qrWidthCm = DEFAULT_QR_10X15_CM,
}: QrLabelCardProps) {
  const qrUrl = buildLocatorQrUrl(ubicacion);

  if (format === 'zebra_15x10') {
    const qrBoxClass =
      qrSize === 'large'
        ? 'w-[42%] max-w-[248px] print:w-[68mm] print:h-[68mm] print:max-w-none'
        : 'w-[35%] max-w-[198px] print:w-[54mm] print:h-[54mm] print:max-w-none';

    return (
      <div className="zebra-label-15x10 w-full max-w-[567px] aspect-[3/2] mx-auto bg-white border-2 border-black rounded-xl overflow-hidden flex flex-col justify-between">
        <div className="bg-black text-white px-4 py-2 sm:py-2.5 print:px-[4mm] print:py-[2.5mm] text-center space-y-0.5 shrink-0">
          <p className="text-[11px] sm:text-xs print:text-[9.5pt] font-bold tracking-wide">
            Marbete QR · Rack {rack}
          </p>
          <p className="font-mono text-3xl sm:text-4xl print:text-[32pt] font-extrabold tracking-tight leading-none tabular-nums">
            {ubicacion}
          </p>
        </div>

        <div className="flex-1 min-h-0 flex items-center justify-center p-2 sm:p-2.5 print:p-[2.5mm] bg-white">
          <div className={`${qrBoxClass} aspect-square flex items-center justify-center bg-white`}>
            <QRCodeSVG
              value={qrUrl}
              size={300}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#000000"
              className="w-full h-full"
            />
          </div>
        </div>
      </div>
    );
  }

  if (format === 'zebra_10x15') {
    const clampedCm = clampQr10x15Cm(qrWidthCm);
    const widthPct = (clampedCm / 10) * 100;
    const widthMm = clampedCm * 10;
    const positionLabel = getRackPositionLabel(rack);

    const qrStyle = {
      '--qr-pct': `${widthPct.toFixed(1)}%`,
      '--qr-mm': `${widthMm.toFixed(1)}mm`,
    } as CSSProperties;

    return (
      <div className="zebra-label-10x15 w-full max-w-[378px] aspect-[2/3] mx-auto bg-white border-2 border-black rounded-xl overflow-hidden flex flex-col justify-between">
        <div className="bg-black text-white px-4 py-2.5 sm:py-3 print:px-[4mm] print:py-[3.5mm] text-center space-y-0.5 shrink-0">
          <p className="text-xs sm:text-sm print:text-[11pt] font-bold tracking-wide">
            Marbete QR
          </p>
          <p className="font-mono text-3xl sm:text-4xl print:text-[38pt] font-extrabold tracking-tight leading-none tabular-nums">
            {ubicacion}
          </p>
        </div>

        <div className="flex-1 min-h-0 flex items-center justify-center px-0 py-1.5 sm:py-2 print:px-0 print:py-[2mm] bg-white">
          <div
            style={qrStyle}
            className="zebra-10x15-qr-box aspect-square flex items-center justify-center bg-white"
          >
            <QRCodeSVG
              value={qrUrl}
              size={320}
              level="M"
              bgColor="#FFFFFF"
              fgColor="#000000"
              className="w-full h-full"
            />
          </div>
        </div>

        <div className="border-t-2 border-black bg-white px-4 py-2 sm:py-2.5 print:px-[4mm] print:py-[3mm] text-center shrink-0 flex flex-col items-center justify-center gap-0.5">
          <p className="text-lg sm:text-xl print:text-[18pt] font-extrabold text-black leading-tight">
            Rack {rack}
          </p>
          {positionLabel && (
            <p className="text-sm sm:text-base print:text-[13pt] font-bold uppercase tracking-[0.14em] text-black leading-tight">
              {positionLabel}
            </p>
          )}
        </div>
      </div>
    );
  }

  // Hoja Carta / A4 estándar
  const svgSize = qrSize === 'large' ? 212 : 176;
  return (
    <div className="rounded-2xl border-2 border-slate-900 overflow-hidden bg-white break-inside-avoid">
      <div className="bg-slate-900 text-white px-4 py-3 text-center">
        <p className="text-xs font-semibold text-blue-300">Marbete QR · Rack {rack}</p>
        <p className="font-mono text-3xl font-bold tracking-tight mt-0.5 tabular-nums">
          {ubicacion}
        </p>
      </div>

      <div className="p-5 flex items-center justify-center">
        <div className="p-2 bg-white rounded-xl border border-slate-200">
          <QRCodeSVG
            value={qrUrl}
            size={svgSize}
            level="M"
            bgColor="#FFFFFF"
            fgColor="#0F172A"
          />
        </div>
      </div>
    </div>
  );
}
