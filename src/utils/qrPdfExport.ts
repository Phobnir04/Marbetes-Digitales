import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import type { QrLabelFormat, RackLetter } from '../types/warehouse';
import {
  clampQr10x15Cm,
  clampQr15x10Cm,
  DEFAULT_QR_10X15_CM,
  DEFAULT_QR_15X10_CM,
  getRackPositionLabel,
  getZebra15x10SplitPanelMm,
  isZebra15x10SplitLayout,
  ZEBRA_15X10_SIDE_ZONE_PCT,
  type QrElementAlign,
} from './qrLabelHelpers';
import { buildLocatorQrUrl } from './qrUrl';

export interface PrintableQrPdfItem {
  ubicacion: string;
  rack: RackLetter;
}

export type QrPdfSizePreset = 'standard' | 'large';

function drawVectorQr(
  doc: jsPDF,
  url: string,
  xMm: number,
  yMm: number,
  sizeMm: number
): void {
  const qr = QRCode.create(url, { errorCorrectionLevel: 'M' });
  const moduleCount = qr.modules.size;
  const cellMm = sizeMm / moduleCount;
  // Ligero traslape de 0.025 mm para evitar líneas blancas subpíxel en visores PDF
  const overlapMm = 0.025;

  doc.setFillColor(0, 0, 0);
  for (let row = 0; row < moduleCount; row += 1) {
    for (let col = 0; col < moduleCount; col += 1) {
      if (qr.modules.get(row, col)) {
        doc.rect(
          xMm + col * cellMm,
          yMm + row * cellMm,
          cellMm + overlapMm,
          cellMm + overlapMm,
          'F'
        );
      }
    }
  }
}

function drawZebra15x10Page(
  doc: jsPDF,
  item: PrintableQrPdfItem,
  qrWidth15x10Cm: number,
  qrAlign: QrElementAlign,
  textAlign: QrElementAlign
): void {
  const margin = 1.5;
  const cardW = 150 - margin * 2;
  const cardH = 100 - margin * 2;
  const positionLabel = getRackPositionLabel(item.rack);
  const clampedCm = clampQr15x10Cm(qrWidth15x10Cm, qrAlign, textAlign);
  const qrMm = clampedCm * 10;
  const isSplit = isZebra15x10SplitLayout(qrAlign, textAlign);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.rect(margin, margin, cardW, cardH, 'S');

  if (isSplit) {
    const qrPanelW = getZebra15x10SplitPanelMm(qrMm, cardW);
    const infoPanelW = cardW - qrPanelW;
    const qrOnLeft = qrAlign === 'left';
    const qrPanelX = qrOnLeft ? margin : margin + infoPanelW;
    const infoPanelX = qrOnLeft ? margin + qrPanelW : margin;
    const dividerX = qrOnLeft ? margin + qrPanelW : margin + infoPanelW;

    const qrX = qrPanelX + (qrPanelW - qrMm) / 2;
    const qrY = margin + (cardH - qrMm) / 2;
    drawVectorQr(doc, buildLocatorQrUrl(item.ubicacion), qrX, qrY, qrMm);

    const footerH = 31;
    const headerH = cardH - footerH;
    const footerTop = margin + headerH;

    doc.setFillColor(0, 0, 0);
    doc.rect(infoPanelX, margin, infoPanelW, headerH, 'F');

    doc.setDrawColor(0, 0, 0);
    doc.setLineWidth(0.55);
    doc.line(dividerX, margin, dividerX, margin + cardH);
    doc.line(infoPanelX, footerTop, infoPanelX + infoPanelW, footerTop);

    const infoCenterX = infoPanelX + infoPanelW / 2;
    doc.setTextColor(255, 255, 255);
    doc.setFont('helvetica', 'bold');
    doc.setFontSize(10.5);
    doc.text('Marbete QR', infoCenterX, margin + headerH / 2 - 5.5, { align: 'center' });

    doc.setFont('courier', 'bold');
    doc.setFontSize(29);
    doc.text(item.ubicacion, infoCenterX, margin + headerH / 2 + 8.5, { align: 'center' });

    doc.setTextColor(0, 0, 0);
    doc.setFont('helvetica', 'bold');
    if (positionLabel) {
      doc.setFontSize(16.5);
      doc.text(`Rack ${item.rack}`, infoCenterX, footerTop + 12.5, { align: 'center' });
      doc.setFontSize(12);
      doc.text(positionLabel.toUpperCase(), infoCenterX, footerTop + 21.5, { align: 'center' });
    } else {
      doc.setFontSize(17.5);
      doc.text(`Rack ${item.rack}`, infoCenterX, footerTop + 17.5, { align: 'center' });
    }
    return;
  }

  const headerH = 19.5;
  const footerH = 13.5;
  const sideZoneW = cardW * (ZEBRA_15X10_SIDE_ZONE_PCT / 100);

  doc.setFillColor(0, 0, 0);
  doc.rect(margin, margin, cardW, headerH, 'F');

  const textCenterX =
    textAlign === 'left'
      ? margin + sideZoneW / 2
      : textAlign === 'right'
        ? margin + cardW - sideZoneW / 2
        : 75;

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text('Marbete QR', textCenterX, margin + 6.0, { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(30);
  doc.text(item.ubicacion, textCenterX, margin + 16.5, { align: 'center' });

  const bodyTop = margin + headerH;
  const footerTop = margin + cardH - footerH;
  const bodyH = footerTop - bodyTop;
  const bodyQrMm = Math.min(bodyH - 2, qrMm);
  const qrCenterX =
    qrAlign === 'left'
      ? margin + sideZoneW / 2
      : qrAlign === 'right'
        ? margin + cardW - sideZoneW / 2
        : 75;
  const qrX = qrCenterX - bodyQrMm / 2;
  const qrY = bodyTop + (bodyH - bodyQrMm) / 2;

  drawVectorQr(doc, buildLocatorQrUrl(item.ubicacion), qrX, qrY, bodyQrMm);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.line(margin, footerTop, margin + cardW, footerTop);

  const footerText = positionLabel
    ? `Rack ${item.rack}  ·  ${positionLabel.toUpperCase()}`
    : `Rack ${item.rack}`;

  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text(footerText, textCenterX, footerTop + 8.8, { align: 'center' });
}

function drawZebra10x15Page(
  doc: jsPDF,
  item: PrintableQrPdfItem,
  qrWidthCm: number
): void {
  const margin = 1.0;
  const cardW = 100 - margin * 2;
  const cardH = 150 - margin * 2;
  const headerH = 24.5;
  const footerH = 20;

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.55);
  doc.rect(margin, margin, cardW, cardH, 'S');

  doc.setFillColor(0, 0, 0);
  doc.rect(margin, margin, cardW, headerH, 'F');

  doc.setTextColor(255, 255, 255);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.text('Marbete QR', 50, margin + 7.5, { align: 'center' });

  doc.setFont('courier', 'bold');
  doc.setFontSize(36);
  doc.text(item.ubicacion, 50, margin + 20.5, { align: 'center' });

  const clampedCm = clampQr10x15Cm(qrWidthCm);
  const maxInnerMm = cardW - 0.6;
  const qrMm = Math.min(maxInnerMm, clampedCm * 10);
  const bodyTop = margin + headerH;
  const footerTop = margin + cardH - footerH;
  const bodyH = footerTop - bodyTop;
  const qrX = (100 - qrMm) / 2;
  const qrY = bodyTop + (bodyH - qrMm) / 2;

  drawVectorQr(doc, buildLocatorQrUrl(item.ubicacion), qrX, qrY, qrMm);

  doc.setDrawColor(0, 0, 0);
  doc.setLineWidth(0.45);
  doc.line(margin, footerTop, margin + cardW, footerTop);

  const positionLabel = getRackPositionLabel(item.rack);
  doc.setTextColor(0, 0, 0);
  doc.setFont('helvetica', 'bold');
  if (positionLabel) {
    doc.setFontSize(17);
    doc.text(`Rack ${item.rack}`, 50, footerTop + 8.5, { align: 'center' });
    doc.setFontSize(12);
    doc.text(positionLabel.toUpperCase(), 50, footerTop + 15.8, { align: 'center' });
  } else {
    doc.setFontSize(18);
    doc.text(`Rack ${item.rack}`, 50, footerTop + 12.2, { align: 'center' });
  }
}

function drawSheetCard(
  doc: jsPDF,
  item: PrintableQrPdfItem,
  qrSize: QrPdfSizePreset,
  x: number,
  y: number,
  w: number,
  h: number
): void {
  const headerH = 22;

  doc.setDrawColor(15, 23, 42);
  doc.setLineWidth(0.5);
  doc.rect(x, y, w, h, 'S');

  doc.setFillColor(15, 23, 42);
  doc.rect(x, y, w, headerH, 'F');

  doc.setTextColor(147, 197, 253);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9.5);
  doc.text(`Marbete QR · Rack ${item.rack}`, x + w / 2, y + 7.2, { align: 'center' });

  doc.setTextColor(255, 255, 255);
  doc.setFont('courier', 'bold');
  doc.setFontSize(26);
  doc.text(item.ubicacion, x + w / 2, y + 18, { align: 'center' });

  const qrMm = qrSize === 'large' ? 62 : 52;
  const qrX = x + (w - qrMm) / 2;
  const qrY = y + headerH + (h - headerH - qrMm) / 2;
  drawVectorQr(doc, buildLocatorQrUrl(item.ubicacion), qrX, qrY, qrMm);
}

export interface Zebra15x10PdfOptions {
  qrWidthCm?: number;
  qrAlign?: QrElementAlign;
  textAlign?: QrElementAlign;
}

export function exportQrLabelsPdf(
  items: PrintableQrPdfItem[],
  format: QrLabelFormat,
  qrSize: QrPdfSizePreset,
  fileNameBase: string,
  qrWidthCm: number = DEFAULT_QR_10X15_CM,
  zebra15x10Options?: Zebra15x10PdfOptions
): void {
  if (items.length === 0) return;

  if (format === 'zebra_15x10') {
    const doc = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [150, 100],
      compress: true,
    });
    const qr15x10Cm = zebra15x10Options?.qrWidthCm ?? DEFAULT_QR_15X10_CM;
    const qrAlign = zebra15x10Options?.qrAlign ?? 'center';
    const textAlign = zebra15x10Options?.textAlign ?? 'center';
    items.forEach((item, index) => {
      if (index > 0) doc.addPage([150, 100], 'landscape');
      drawZebra15x10Page(doc, item, qr15x10Cm, qrAlign, textAlign);
    });
    doc.save(`${fileNameBase}.pdf`);
    return;
  }

  if (format === 'zebra_10x15') {
    const doc = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [100, 150],
      compress: true,
    });
    items.forEach((item, index) => {
      if (index > 0) doc.addPage([100, 150], 'portrait');
      drawZebra10x15Page(doc, item, qrWidthCm);
    });
    doc.save(`${fileNameBase}.pdf`);
    return;
  }

  // Hoja Carta (215.9 × 279.4 mm), 4 etiquetas por hoja (2 × 2)
  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'letter',
    compress: true,
  });
  const cardW = 90;
  const cardH = 114;
  const marginX = 14;
  const marginY = 16;
  const gapX = 7.9;
  const gapY = 18;

  items.forEach((item, index) => {
    if (index > 0 && index % 4 === 0) {
      doc.addPage('letter', 'portrait');
    }
    const slot = index % 4;
    const col = slot % 2;
    const row = Math.floor(slot / 2);
    const x = marginX + col * (cardW + gapX);
    const y = marginY + row * (cardH + gapY);
    drawSheetCard(doc, item, qrSize, x, y, cardW, cardH);
  });

  doc.save(`${fileNameBase}.pdf`);
}
