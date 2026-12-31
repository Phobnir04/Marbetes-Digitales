export type AssignableRole =
  | 'picker'
  | 'supervisor'
  | 'gerente'
  | 'mesa_control_1'
  | 'mesa_control_2';

export type UserRole = AssignableRole | 'admin';

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  role: UserRole;
  active: boolean;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface SessionStatus {
  user: UserProfile | null;
  needsSetup: boolean;
}

export interface LoginInput {
  username: string;
  password: string;
}

export interface PickerLoginOption {
  username: string;
  displayName: string;
}

export interface CreateUserInput {
  username: string;
  password: string;
  displayName: string;
  role: AssignableRole;
}

export interface UpdateUserInput {
  role?: AssignableRole;
  displayName?: string;
  active?: boolean;
}

export interface AdminUpdateUserInput {
  username?: string;
  displayName?: string;
  password?: string;
}

export const RACK_LETTERS = [
  'A',
  'B',
  'C',
  'D',
  'E',
  'F',
  'G',
  'H',
  'I',
  'J',
  'K',
  'L',
] as const;

export type RackLetter = (typeof RACK_LETTERS)[number];

export interface Locator {
  id: string;
  ubicacion: string;
  rack: RackLetter;
  sku: string;
  lote: string;
  caducidad: string;
  talla: string;
  cantidadInicial: number;
  saldoActual: number;
  responsableFijo: string;
  descripcion: string;
  qrPath: string;
  movimientosCount: number;
  createdBy: string;
  updatedBy: string;
  createdAt?: string | null;
  updatedAt?: string | null;
}

export interface CreateLocatorInput {
  ubicacion: string;
  sku: string;
  lote: string;
  caducidad: string;
  talla: string;
  cantidadInicial: number;
  responsableFijo: string;
  descripcion?: string;
}

export interface CreateLocatorRangeInput {
  rack: RackLetter;
  startBay: number;
  endBay: number;
  responsableFijo?: string;
  descripcion?: string;
}

export interface CreateLocatorRangeResult {
  created: Locator[];
  skippedUbicaciones: string[];
}

export interface DeleteLocatorRangeInput {
  rack: RackLetter;
  startBay: number;
  endBay: number;
}

export interface DeleteLocatorRangeResult {
  deletedCount: number;
  deletedIds: string[];
  deletedUbicaciones: string[];
}

export interface AssignResponsibleRangeInput {
  rack: RackLetter;
  startBay: number;
  endBay: number;
  responsableFijo: string;
  createMissing?: boolean;
}

export interface AssignResponsibleRangeResult {
  updated: Locator[];
  created: Locator[];
  updatedCount: number;
  createdCount: number;
  skippedUbicaciones: string[];
}

export interface AssignSkuRangeInput {
  rack: RackLetter;
  startBay: number;
  endBay: number;
  sku: string;
  cantidadInicial: number;
  lote?: string;
  caducidad?: string;
  talla?: string;
  responsableFijo?: string;
  descripcion?: string;
  allowMultiSku?: boolean;
}

export interface AssignSkuRangeResult {
  updated: Locator[];
  created: Locator[];
  updatedCount: number;
  createdCount: number;
  skippedUbicaciones: string[];
}

export interface UpdateLocatorInput {
  id: string;
  previousUbicacion: string;
  ubicacion: string;
  sku: string;
  lote: string;
  caducidad: string;
  talla: string;
  cantidadInicial: number;
  saldoActual: number;
  responsableFijo: string;
  descripcion?: string;
}

export type MovementType = 'descuento' | 'ajuste';
export type AdjustmentMode = 'sumar' | 'restar' | 'fijar';

export interface LocatorMovement {
  id: string;
  locatorId: string;
  tipo: MovementType;
  cantidad: number;
  saldoAnterior: number;
  saldoResultante: number;
  pedido: string;
  observaciones: string;
  usuarioUid?: string;
  usuarioNombre: string;
  responsableFijoSnapshot: string;
  createdAt: string;
}

export interface CreateDiscountMovementInput {
  tipo: 'descuento';
  cantidad: number;
  pedido: string;
  observaciones?: string;
}

export interface CreateAdjustmentMovementInput {
  tipo: 'ajuste';
  ajusteModo: AdjustmentMode;
  cantidad: number;
  pedido?: string;
  observaciones: string;
}

export type CreateMovementInput =
  | CreateDiscountMovementInput
  | CreateAdjustmentMovementInput;

export interface MarbeteData {
  locator: Locator;
  movements: LocatorMovement[];
  siblingLocators: Locator[];
}

export interface AuditMovementEntry extends LocatorMovement {
  ubicacion: string;
  sku: string;
  lote: string;
  talla: string;
}

export type ActiveTab = 'resumen' | 'rack' | 'historial' | 'equipo' | 'escanear';

export interface RackSummaryBucket {
  rack: RackLetter;
  locations: number;
  skus: number;
  empty: number;
  saldo: number;
  inicial: number;
}

export interface WarehouseSummaryData {
  uniqueLocations: number;
  skuCount: number;
  emptyCount: number;
  totalSaldo: number;
  totalInicial: number;
  withStockCount: number;
  healthyCount: number;
  soonCount: number;
  expiredCount: number;
  depletedCount: number;
  byRack: RackSummaryBucket[];
  recent: Locator[];
}

export interface LocatorRealtimeDelta {
  eventType: 'INSERT' | 'UPDATE' | 'DELETE';
  locator?: Locator;
  deletedId?: string;
  deletedUbicacion?: string;
  partial?: boolean;
}

export interface SnackbarMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}

export interface QrFabPosition {
  x: number;
  y: number;
}

export type QrLabelFormat = 'zebra_15x10' | 'zebra_10x15' | 'sheet_a4';

export interface WarehouseActivityEvent {
  id: string;
  eventType: string;
  rack: string;
  ubicacion: string;
  sku: string;
  responsableFijo: string;
  actorUid: string;
  actorName: string;
  summary: string;
  affectedCount: number;
  createdAt: string;
}

export interface WarehouseNotificationItem extends WarehouseActivityEvent {
  isRead: boolean;
  isAcknowledged: boolean;
  isPersonal: boolean;
}

export interface SupabaseUsageMetrics {
  monthKey: string;
  dbSizeBytes: number;
  dbLimitBytes: number;
  rpcRequests: number;
  readRequests: number;
  writeRequests: number;
  estimatedEgressBytes: number;
  egressLimitBytes: number;
  realtimeEvents: number;
  realtimeLimitEvents: number;
  monthlyMovements: number;
  monthlyActivityEvents: number;
  monthlySessions: number;
  totalLocators: number;
  totalUsers: number;
  pgTableReads: number;
  pgTableWrites: number;
  pgStatsResetAt: string | null;
  usageUpdatedAt: string | null;
  collectedAt: string;
}

export type DestinationLocatorStatus = 'empty' | 'zero_stock' | 'has_stock';

export interface DestinationLocatorSkuSummary {
  id: string;
  sku: string;
  lote: string;
  talla: string;
  saldoActual: number;
  responsableFijo: string;
}

export interface DestinationLocatorCheck {
  ubicacion: string;
  rack: RackLetter;
  status: DestinationLocatorStatus;
  totalSaldo: number;
  skus: DestinationLocatorSkuSummary[];
}

export type RelocateProductMode = 'move' | 'swap';

export interface RelocateProductInput {
  sourceId: string;
  destUbicacion: string;
  mode: RelocateProductMode;
}

export interface RelocateProductResult {
  movedLocator: Locator;
  swappedLocators: Locator[];
  originUbicacion: string;
  destUbicacion: string;
  mode: RelocateProductMode;
  alertTriggered: boolean;
}

export interface PickerProductSearchResult {
  id: string;
  ubicacion: string;
  rack: RackLetter;
  sku: string;
  lote: string;
  caducidad: string;
  talla: string;
  saldoActual: number;
  responsableFijo: string;
  descripcion: string;
}

export type ZeroStockActionType = 'restock_same_sku' | 'clear_empty' | 'replace_sku';

export interface ZeroStockActionInput {
  action: ZeroStockActionType;
  cantidad?: number;
  sku?: string;
  descripcion?: string;
  lote?: string;
  caducidad?: string;
  talla?: string;
  motivo?: string;
}

export interface ZeroStockActionResult {
  locator: Locator;
  action: ZeroStockActionType;
  movement?: LocatorMovement | null;
}

export type SkuChangeSource = 'agotado' | 'edicion';

export interface SkuChangeHistoryEntry {
  id: string;
  locatorId: string;
  ubicacion: string;
  rack: RackLetter;
  action: ZeroStockActionType;
  source: SkuChangeSource;
  previousSku: string;
  newSku: string;
  previousDescripcion: string;
  newDescripcion: string;
  previousLote: string;
  newLote: string;
  previousCaducidad: string;
  newCaducidad: string;
  previousTalla: string;
  newTalla: string;
  previousCantidad: number;
  newCantidad: number;
  motivo: string;
  actorUid: string;
  actorName: string;
  actorRole: string;
  createdAt: string;
}

export interface SkuCatalogEntry {
  sku: string;
  descripcion: string;
}

export interface SkuCatalogUpsertResult {
  total: number;
  added: number;
  updated: number;
}

export type AppErrorLogSource = 'rpc' | 'ui' | 'window' | 'action';
export type AppErrorLogStatus = 'pending' | 'resolved';

export interface AppErrorLogEntry {
  id: string;
  errorCode: string;
  pgCode: string;
  source: AppErrorLogSource;
  rpcName: string;
  locatorRef: string;
  userMessage: string;
  technicalMessage: string;
  contextJson: Record<string, unknown>;
  actorUid: string;
  actorUsername: string;
  actorName: string;
  actorRole: string;
  runtimeEnv: 'apk' | 'browser';
  appVersion: string;
  status: AppErrorLogStatus;
  resolvedAt: string | null;
  resolvedBy: string;
  createdAt: string;
}
