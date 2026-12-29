import type {
  AuditMovementEntry,
  Locator,
  SkuChangeHistoryEntry,
  UserRole,
  WarehouseActivityEvent,
} from '../types/warehouse';
import { formatCaducidadDisplay } from './expiration';
import { ROLE_LABELS } from './roles';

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

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function todayStamp(): string {
  const now = new Date();
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}

function formatLocalCsvDateTime(iso: string): string {
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return `${pad2(dt.getDate())}/${pad2(dt.getMonth() + 1)}/${dt.getFullYear()} ${pad2(dt.getHours())}:${pad2(dt.getMinutes())}`;
}

function formatRoleLabel(role: string): string {
  const clean = role.trim();
  if (!clean) return '';
  return ROLE_LABELS[clean as UserRole] ?? clean;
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
    formatCaducidadDisplay(loc.caducidad),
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
    formatLocalCsvDateTime(entry.createdAt),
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

export function exportSkuChangeHistoryCsv(entries: SkuChangeHistoryEntry[]): void {
  const actionLabels: Record<SkuChangeHistoryEntry['action'], string> = {
    restock_same_sku: 'Resurtido mismo SKU',
    clear_empty: 'Vaciado',
    replace_sku: 'Cambio de SKU',
  };

  const headers = [
    'Fecha y Hora',
    'Ubicación',
    'Rack',
    'Acción',
    'Origen',
    'SKU Anterior',
    'SKU Nuevo',
    'Descripción Anterior',
    'Descripción Nueva',
    'Lote Anterior',
    'Lote Nuevo',
    'Caducidad Anterior',
    'Caducidad Nueva',
    'Talla Anterior',
    'Talla Nueva',
    'Cantidad Anterior',
    'Cantidad Nueva',
    'Motivo',
    'Registrado Por',
    'Rol',
  ];

  const rows = entries.map((entry) => [
    formatLocalCsvDateTime(entry.createdAt),
    entry.ubicacion,
    entry.rack,
    actionLabels[entry.action] ?? entry.action,
    entry.source === 'edicion' ? 'Edición' : 'Agotado (0 pzs)',
    entry.previousSku || 'Vacío',
    entry.newSku || 'Vacío',
    entry.previousDescripcion,
    entry.newDescripcion,
    entry.previousLote,
    entry.newLote,
    entry.previousCaducidad,
    entry.newCaducidad,
    entry.previousTalla,
    entry.newTalla,
    entry.previousCantidad,
    entry.newCantidad,
    entry.motivo,
    entry.actorName,
    formatRoleLabel(entry.actorRole),
  ]);

  downloadCsvFile(`almacen-cambios-clave-${todayStamp()}.csv`, headers, rows);
}

export function exportRelocateHistoryCsv(entries: WarehouseActivityEvent[]): void {
  const headers = [
    'Fecha y Hora',
    'Tipo',
    'Ubicación destino',
    'Rack',
    'SKU',
    'Detalle',
    'Responsable Fijo',
    'Realizado Por',
    'Registros afectados',
  ];

  const rows = entries.map((entry) => [
    formatLocalCsvDateTime(entry.createdAt),
    entry.eventType === 'relocate_alert' ? 'Sin autorización (Alerta)' : 'Reubicación / Intercambio',
    entry.ubicacion,
    entry.rack,
    entry.sku,
    entry.summary,
    entry.responsableFijo,
    entry.actorName,
    entry.affectedCount,
  ]);

  downloadCsvFile(`almacen-reubicaciones-${todayStamp()}.csv`, headers, rows);
}

