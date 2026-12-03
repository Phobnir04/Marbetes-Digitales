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
  canRegisterDiscount: boolean;
  canAdjustStock: boolean;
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
        canRegisterDiscount: true,
        canAdjustStock: true,
        canEditLocators: true,
        canDeleteLocators: true,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: true,
        assignableRoles: ASSIGNABLE_ROLES,
        capabilitiesSummary: [
          'Crear, editar, duplicar y eliminar localizadores en Rack A',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Registrar descuentos y aplicar ajustes de inventario',
          'Consultar bitácora global y exportar reportes CSV',
          'Crear y administrar usuarios de todos los roles',
        ],
      };
    case 'gerente':
      return {
        canViewRack: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canEditLocators: true,
        canDeleteLocators: true,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: true,
        assignableRoles: ASSIGNABLE_ROLES,
        capabilitiesSummary: [
          'Crear, editar, duplicar y eliminar localizadores en Rack A',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Registrar descuentos y aplicar ajustes de inventario',
          'Consultar bitácora global y exportar reportes CSV',
          'Administrar cuentas de operación y supervisión',
        ],
      };
    case 'supervisor':
      return {
        canViewRack: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canEditLocators: true,
        canDeleteLocators: true,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: true,
        assignableRoles: ['picker', 'mesa_control_1', 'mesa_control_2'],
        capabilitiesSummary: [
          'Crear, editar, duplicar y eliminar localizadores en Rack A',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Registrar descuentos y aplicar ajustes de saldo',
          'Consultar bitácora global y exportar CSV',
          'Dar de alta y gestionar Pickers y Mesa de Control',
        ],
      };
    case 'mesa_control_2':
      return {
        canViewRack: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canEditLocators: true,
        canDeleteLocators: false,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: false,
        assignableRoles: [],
        capabilitiesSummary: [
          'Crear, editar y duplicar localizadores en Rack A',
          'Generar e imprimir etiquetas QR individuales y por lote',
          'Aplicar ajustes de saldo y registrar descuentos',
          'Consultar bitácora global y exportar reportes CSV',
        ],
      };
    case 'mesa_control_1':
      return {
        canViewRack: true,
        canRegisterDiscount: true,
        canAdjustStock: true,
        canEditLocators: false,
        canDeleteLocators: false,
        canViewHistory: true,
        canExportCsv: true,
        canGenerateQr: true,
        canManageUsers: false,
        assignableRoles: [],
        capabilitiesSummary: [
          'Auditar localizadores Rack A e imprimir etiquetas QR',
          'Aplicar ajustes de saldo y registrar descuentos',
          'Consultar bitácora global y exportar reportes CSV',
        ],
      };
    case 'picker':
    default:
      return {
        canViewRack: true,
        canRegisterDiscount: true,
        canAdjustStock: false,
        canEditLocators: false,
        canDeleteLocators: false,
        canViewHistory: false,
        canExportCsv: false,
        canGenerateQr: false,
        canManageUsers: false,
        assignableRoles: [],
        capabilitiesSummary: [
          'Consultar ubicaciones y saldos en Rack A',
          'Escanear marbetes QR y registrar descuentos por pedido',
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
