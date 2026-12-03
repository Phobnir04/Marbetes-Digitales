import type {
  AuditMovementEntry,
  CreateLocatorInput,
  CreateMovementInput,
  CreateUserInput,
  Locator,
  LocatorMovement,
  LoginInput,
  MarbeteData,
  SessionStatus,
  UpdateLocatorInput,
  UpdateUserInput,
  UserProfile,
} from '../types/warehouse';

/**
 * Contrato de persistencia desacoplado.
 * Implementación actual: 100% Supabase (usuarios, sesiones, localizadores Rack A, movimientos y Realtime).
 */
export interface IWarehouseRepository {
  getSessionStatus(): Promise<SessionStatus>;

  login(input: LoginInput): Promise<UserProfile>;

  logout(): Promise<void>;

  fetchTeamUsers(): Promise<UserProfile[]>;

  createUser(input: CreateUserInput): Promise<UserProfile>;

  updateUser(targetUid: string, input: UpdateUserInput): Promise<UserProfile>;

  fetchRackALocators(): Promise<Locator[]>;

  subscribeRackALocators(
    onData: (locators: Locator[]) => void,
    onError?: (err: Error) => void
  ): () => void;

  checkUbicacionAvailable(ubicacion: string, excludeId?: string): Promise<boolean>;

  createLocator(input: CreateLocatorInput): Promise<Locator>;

  updateLocator(input: UpdateLocatorInput): Promise<Locator>;

  deleteLocator(id: string): Promise<void>;

  fetchPublicMarbete(locatorId: string): Promise<MarbeteData>;

  fetchMarbete(locatorId: string): Promise<MarbeteData>;

  subscribeMarbete(
    locatorId: string,
    publicMode: boolean,
    onData: (data: MarbeteData) => void,
    onError?: (err: Error) => void
  ): () => void;

  fetchGlobalMovements(locators: Locator[]): Promise<AuditMovementEntry[]>;

  registerMovement(
    locatorId: string,
    input: CreateMovementInput
  ): Promise<{ locator: Locator; movement: LocatorMovement }>;
}
