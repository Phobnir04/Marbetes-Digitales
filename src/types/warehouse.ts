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

export interface Locator {
  id: string;
  ubicacion: string;
  rack: 'A';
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
}

export interface AuditMovementEntry extends LocatorMovement {
  ubicacion: string;
  sku: string;
  lote: string;
  talla: string;
}

export type ActiveTab = 'resumen' | 'rack' | 'historial' | 'equipo';

export interface SnackbarMessage {
  id: string;
  type: 'success' | 'error' | 'info';
  text: string;
}
