import type {
  AdminUpdateUserInput,
  AppErrorLogEntry,
  AppErrorLogStatus,
  AssignResponsibleRangeInput,
  AssignResponsibleRangeResult,
  AssignSkuRangeInput,
  AssignSkuRangeResult,
  AuditMovementEntry,
  CreateLocatorInput,
  CreateLocatorRangeInput,
  CreateLocatorRangeResult,
  CreateMovementInput,
  CreateUserInput,
  DeleteLocatorRangeInput,
  DeleteLocatorRangeResult,
  DestinationLocatorCheck,
  Locator,
  LocatorMovement,
  LocatorRealtimeDelta,
  LoginInput,
  MarbeteData,
  PickerLoginOption,
  PickerProductSearchResult,
  QrFabPosition,
  RackLetter,
  RelocateProductInput,
  RelocateProductResult,
  SessionStatus,
  SkuCatalogEntry,
  SkuCatalogUpsertResult,
  SkuChangeHistoryEntry,
  SupabaseUsageMetrics,
  UpdateLocatorInput,
  UpdateUserInput,
  UserProfile,
  WarehouseActivityEvent,
  WarehouseNotificationItem,
  WarehouseSummaryData,
  ZeroStockActionInput,
  ZeroStockActionResult,
} from '../types/warehouse';

/**
 * Contrato de persistencia desacoplado.
 * Implementación actual: 100% Supabase (usuarios, sesiones, localizadores Racks A–L, movimientos y Realtime).
 */
export interface IWarehouseRepository {
  getSessionStatus(): Promise<SessionStatus>;

  login(input: LoginInput): Promise<UserProfile>;

  fetchPickerLoginOptions(): Promise<PickerLoginOption[]>;

  logout(): Promise<void>;

  fetchTeamUsers(): Promise<UserProfile[]>;

  createUser(input: CreateUserInput): Promise<UserProfile>;

  updateUser(targetUid: string, input: UpdateUserInput): Promise<UserProfile>;

  adminUpdateUser(targetUid: string, input: AdminUpdateUserInput): Promise<UserProfile>;

  fetchSummary(responsibleOnly?: boolean): Promise<WarehouseSummaryData>;

  fetchLocatorsByRack(rack: RackLetter | 'TODOS'): Promise<Locator[]>;

  fetchRackALocators(): Promise<Locator[]>;

  subscribeLocatorChanges(onDelta: (delta: LocatorRealtimeDelta) => void): () => void;

  subscribeRackALocators(
    onData: (locators: Locator[]) => void,
    onError?: (err: Error) => void
  ): () => void;

  checkUbicacionAvailable(ubicacion: string, sku?: string, excludeId?: string): Promise<boolean>;

  createLocator(input: CreateLocatorInput): Promise<Locator>;

  createLocatorRange(input: CreateLocatorRangeInput): Promise<CreateLocatorRangeResult>;

  deleteLocatorRange(input: DeleteLocatorRangeInput): Promise<DeleteLocatorRangeResult>;

  assignResponsibleRange(
    input: AssignResponsibleRangeInput
  ): Promise<AssignResponsibleRangeResult>;

  assignSkuRange(input: AssignSkuRangeInput): Promise<AssignSkuRangeResult>;

  updateLocator(input: UpdateLocatorInput): Promise<Locator>;

  deleteLocator(id: string): Promise<void>;

  fetchPublicMarbete(locatorId: string, fallbackUbicacion?: string): Promise<MarbeteData>;

  fetchMarbete(locatorId: string, fallbackUbicacion?: string): Promise<MarbeteData>;

  subscribeMarbete(
    locatorId: string,
    publicMode: boolean,
    onData: (data: MarbeteData) => void,
    onError?: (err: Error) => void,
    fallbackUbicacion?: string
  ): () => void;

  fetchGlobalMovements(locators: Locator[]): Promise<AuditMovementEntry[]>;

  registerMovement(
    locatorId: string,
    input: CreateMovementInput
  ): Promise<{ locator: Locator; movement: LocatorMovement }>;

  getQrFabPosition(): Promise<QrFabPosition | null>;

  saveQrFabPosition(position: QrFabPosition): Promise<void>;

  checkHasResponsibilities(): Promise<boolean>;

  subscribeActivityEvents(onEvent: (event: WarehouseActivityEvent) => void): () => void;

  checkRelocateDestination(destUbicacion: string): Promise<DestinationLocatorCheck>;

  relocateProduct(input: RelocateProductInput): Promise<RelocateProductResult>;

  fetchRelocateHistory(limit?: number): Promise<WarehouseActivityEvent[]>;

  fetchPendingRelocateAlerts(): Promise<WarehouseActivityEvent[]>;

  acknowledgeRelocateAlert(eventId: string): Promise<void>;

  fetchRecentActivityEvents(limit?: number): Promise<WarehouseActivityEvent[]>;

  fetchNotifications(limit?: number): Promise<WarehouseNotificationItem[]>;

  markNotificationsRead(eventIds?: string[]): Promise<number>;

  createLocatorsBulk(items: CreateLocatorInput[]): Promise<Locator[]>;

  searchProductsForPicker(query: string): Promise<PickerProductSearchResult[]>;

  executeZeroStockAction(
    locatorId: string,
    input: ZeroStockActionInput
  ): Promise<ZeroStockActionResult>;

  fetchSkuChangeHistory(): Promise<SkuChangeHistoryEntry[]>;

  fetchSupabaseUsageMetrics(): Promise<SupabaseUsageMetrics>;

  fetchSkuCatalog(): Promise<SkuCatalogEntry[]>;

  upsertSkuCatalogBulk(
    entries: SkuCatalogEntry[],
    mode: 'merge' | 'replace'
  ): Promise<SkuCatalogUpsertResult>;

  deleteSkuCatalogEntry(sku: string): Promise<void>;

  clearSkuCatalog(): Promise<void>;

  fetchErrorLogs(
    status?: AppErrorLogStatus | 'all',
    limit?: number
  ): Promise<AppErrorLogEntry[]>;

  resolveErrorLog(id: string, resolved: boolean): Promise<void>;

  clearResolvedErrorLogs(): Promise<number>;
}
