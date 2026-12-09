import type { AuditMovementEntry, Locator } from '../types/warehouse';

function escapeCsvCell(raw: string | number | null | undefined): string {
  const str = raw === null || raw === undefined ? '' : String(raw);
  // Neutralizar inyección de fórmulas en Excel/Sheets (=, +, -, @, tab, CR)
  const trimmedStart = str.trimStart();
  const safeStr =
    trimmedStart.length > 0 && /^[=+\-@\t\r]/.test(trimmedStart) ? `'${str}` : str;
  const escaped = safeStr.replace(/"/g, '""');
  return `"${escaped}"`;
}

function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: (string | number | null | undefined)[][]
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ];
  const content = `\uFEFF${lines.join('\r\n')}`;
  const blob = new Blob([content], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function todayStamp(): string {
  return new Date().toISOString().slice(0, 10);
}

export function exportRackInventoryCsv(locators: Locator[]): void {
  const headers = [
    'Ubicación',
    'Rack',
    'SKU',
    'Lote',
    'Talla',
    'Caducidad',
    'Cantidad Inicial',
    'Saldo Actual',
    'Movimientos',
    'Responsable Fijo',
    'Descripción',
  ];

  const rows = locators.map((loc) => [
    loc.ubicacion,
    loc.rack,
    loc.sku,
    loc.lote,
    loc.talla,
    loc.caducidad,
    loc.cantidadInicial,
    loc.saldoActual,
    loc.movimientosCount,
    loc.responsableFijo,
    loc.descripcion,
  ]);

  downloadCsvFile(`almacen-inventario-${todayStamp()}.csv`, headers, rows);
}

export function exportAuditMovementsCsv(entries: AuditMovementEntry[]): void {
  const headers = [
    'Fecha y Hora',
    'Ubicación',
    'SKU',
    'Lote',
    'Talla',
    'Tipo',
    'Pedido / Folio',
    'Cantidad Delta',
    'Saldo Anterior',
    'Saldo Resultante',
    'Registrado Por',
    'Responsable Fijo',
    'Observaciones',
  ];

  const rows = entries.map((entry) => [
    entry.createdAt,
    entry.ubicacion,
    entry.sku,
    entry.lote,
    entry.talla,
    entry.tipo === 'ajuste' ? 'Ajuste' : 'Descuento',
    entry.pedido,
    entry.cantidad,
    entry.saldoAnterior,
    entry.saldoResultante,
    entry.usuarioNombre,
    entry.responsableFijoSnapshot,
    entry.observaciones,
  ]);

  downloadCsvFile(`almacen-bitacora-${todayStamp()}.csv`, headers, rows);
}
