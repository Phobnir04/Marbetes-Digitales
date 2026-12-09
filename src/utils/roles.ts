import type { AssignableRole, UserRole } from '../types/warehouse';

export const ASSIGNABLE_ROLES: readonly AssignableRole[] = [
  'picker',
  'supervisor',
  'gerente',
  'mesa_control_1',
  'mesa_control_2',
] as const;

export const ROLE_LABELS: Record<UserRole, string> = {
  admin: 'Admin',
  supervisor: 'Supervisor',
  gerente: 'Gerente',
  mesa_control_1: 'Mesa de Control 1',
  mesa_control_2: 'Mesa de Control 2',
  picker: 'Picker',
};

export interface RolePermissions {
  canViewRack: boolean;
  canViewAllRacks: boolean;
  canRegisterDiscount: boolean;
  canAdjustStock: boolean;
  canCreateLocators: boolean;
  canEditLocators: boolean;
  canDeleteLocators: boolean;
  canViewHistory: boolean;
  canExportCsv: boolean;
  canGenerateQr: boolean;
  canManageUsers: boolean;
  assignableRoles: readonly AssignableRole[];
  capabilitiesSummary: string[];
}

export function getRolePermissions(role: UserRole): RolePermissions {
  switch (role) {
    case 'admin':
      return {
        canViewRack: true,
        canViewAllRacks: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canCreateLocators: true,
        canEditLocators: true,
        canDeleteLocators: true,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: true,
        assignableRoles: ASSIGNABLE_ROLES,
        capabilitiesSummary: [
          'Crear, asignar por rango, editar, duplicar y eliminar localizadores en Racks A–L',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Registrar descuentos y aplicar ajustes de inventario',
          'Consultar bitácora global y exportar reportes CSV',
          'Crear y administrar usuarios de todos los roles',
        ],
      };
    case 'gerente':
      return {
        canViewRack: true,
        canViewAllRacks: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canCreateLocators: true,
        canEditLocators: true,
        canDeleteLocators: true,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: true,
        assignableRoles: ASSIGNABLE_ROLES,
        capabilitiesSummary: [
          'Crear, asignar por rango, editar, duplicar y eliminar localizadores en Racks A–L',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Registrar descuentos y aplicar ajustes de inventario',
          'Consultar bitácora global y exportar reportes CSV',
          'Administrar cuentas de operación y supervisión',
        ],
      };
    case 'supervisor':
      return {
        canViewRack: true,
        canViewAllRacks: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canCreateLocators: false,
        canEditLocators: true,
        canDeleteLocators: false,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: true,
        assignableRoles: ['picker', 'mesa_control_1', 'mesa_control_2'],
        capabilitiesSummary: [
          'Consultar Racks A–L, editar datos de localizadores existentes y llenar vacíos',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Registrar descuentos y aplicar ajustes de saldo',
          'Consultar bitácora global y exportar CSV',
          'Dar de alta y gestionar Pickers y Mesa de Control',
        ],
      };
    case 'mesa_control_2':
      return {
        canViewRack: true,
        canViewAllRacks: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canCreateLocators: false,
        canEditLocators: true,
        canDeleteLocators: false,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: false,
        assignableRoles: [],
        capabilitiesSummary: [
          'Consultar Racks A–L, editar datos de localizadores existentes y llenar vacíos',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Aplicar ajustes de saldo y registrar descuentos',
          'Consultar bitácora global y exportar reportes CSV',
        ],
      };
    case 'mesa_control_1':
      return {
        canViewRack: true,
        canViewAllRacks: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canCreateLocators: false,
        canEditLocators: false,
        canDeleteLocators: false,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: false,
        assignableRoles: [],
        capabilitiesSummary: [
          'Auditar localizadores de Racks A–L e imprimir etiquetas QR',
          'Aplicar ajustes de saldo y registrar descuentos',
          'Consultar bitácora global y exportar reportes CSV',
        ],
      };
    case 'picker':
    default:
      return {
        canViewRack: false,
        canViewAllRacks: false,
        canRegisterDiscount: true,
        canAdjustStock: false,
        canCreateLocators: false,
        canEditLocators: false,
        canDeleteLocators: false,
        canViewHistory: false,
        canExportCsv: false,
        canGenerateQr: false,
        canManageUsers: false,
        assignableRoles: [],
        capabilitiesSummary: [
          'Escanear marbetes QR de cualquier ubicación para consultar saldo',
          'Registrar descuentos por número de pedido',
        ],
      };
  }
}

export function canModifyTargetUser(actorRole: UserRole, targetRole: UserRole): boolean {
  if (targetRole === 'admin') return false;
  if (actorRole === 'admin' || actorRole === 'gerente') return true;
  if (actorRole === 'supervisor') {
    return (
      targetRole === 'picker' ||
      targetRole === 'mesa_control_1' ||
      targetRole === 'mesa_control_2'
    );
  }
  return false;
}

export function hasManagementPermissions(role: UserRole): boolean {
  return role !== 'picker';
}

export function getRoleLabel(role: UserRole): string {
  return ROLE_LABELS[role] ?? 'Picker';
}
