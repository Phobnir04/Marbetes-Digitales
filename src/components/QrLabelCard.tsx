import { QRCodeSVG } from 'qrcode.react';
import type { QrLabelFormat, RackLetter } from '../types/warehouse';
import { buildLocatorQrUrl } from '../utils/qrUrl';

export type QrSizePreset = 'standard' | 'large';

interface QrLabelCardProps {
  ubicacion: string;
  rack: RackLetter;
  format: QrLabelFormat;
  qrSize?: QrSizePreset;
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
}: QrLabelCardProps) {
  const qrUrl = buildLocatorQrUrl(ubicacion);

  if (format === 'zebra_15x10') {
    const qrBoxClass =
      qrSize === 'large'
        ? 'w-[86%] max-w-[248px] print:w-[76mm] print:h-[76mm] print:max-w-none'
        : 'w-[72%] max-w-[208px] print:w-[62mm] print:h-[62mm] print:max-w-none';

    return (
      <div className="zebra-label-15x10 w-full max-w-[567px] aspect-[3/2] mx-auto bg-white border-2 border-black rounded-xl overflow-hidden grid grid-cols-12">
        <div className="col-span-6 h-full border-r-2 border-black p-4 sm:p-6 print:p-[6mm] flex flex-col justify-between min-w-0">
          <div className="bg-black text-white px-3 py-1.5 print:px-[3.5mm] print:py-[2mm] inline-block self-start">
            <p className="text-xs sm:text-sm print:text-[11pt] font-bold tracking-wide whitespace-nowrap">
              Marbete QR
            </p>
          </div>

          <div className="space-y-1.5 print:space-y-[2.5mm]">
            <p className="text-sm sm:text-base print:text-[14pt] font-bold text-black">
              Rack {rack}
            </p>
            <p className="font-mono text-4xl sm:text-5xl print:text-[46pt] font-extrabold tracking-tight text-black leading-none tabular-nums">
              {ubicacion}
            </p>
          </div>
        </div>

        <div className="col-span-6 h-full bg-white p-3 sm:p-4 print:p-[4mm] flex items-center justify-center">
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
    const qrBoxClass =
      qrSize === 'large'
        ? 'w-[86%] max-w-[268px] print:w-[78mm] print:h-[78mm] print:max-w-none'
        : 'w-[72%] max-w-[220px] print:w-[64mm] print:h-[64mm] print:max-w-none';

    return (
      <div className="zebra-label-10x15 w-full max-w-[378px] aspect-[2/3] mx-auto bg-white border-2 border-black rounded-xl overflow-hidden flex flex-col justify-between">
        <div className="bg-black text-white px-4 py-3.5 print:px-[5mm] print:py-[5mm] text-center space-y-1">
          <p className="text-xs sm:text-sm print:text-[11pt] font-bold tracking-wide">
            Marbete QR · Rack {rack}
          </p>
          <p className="font-mono text-4xl sm:text-5xl print:text-[44pt] font-extrabold tracking-tight leading-none tabular-nums">
            {ubicacion}
          </p>
        </div>

        <div className="flex-1 flex items-center justify-center p-4 print:p-[5mm] bg-white">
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
