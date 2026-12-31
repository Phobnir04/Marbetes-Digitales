import type { WarehouseActivityEvent } from '../types/warehouse';

export type ActivityBadgeTone = 'info' | 'warning' | 'danger' | 'success' | 'neutral';

export type ActivityIconKey =
  | 'discount'
  | 'adjustment'
  | 'relocate'
  | 'swap'
  | 'relocate_alert'
  | 'create'
  | 'delete'
  | 'responsible'
  | 'sku'
  | 'edit';

export interface ActivityEventMeta {
  label: string;
  shortLabel: string;
  tone: ActivityBadgeTone;
  iconKey: ActivityIconKey;
  isDeletion: boolean;
  isAlert: boolean;
}

export function getActivityEventMeta(
  event: Pick<WarehouseActivityEvent, 'eventType' | 'summary'>
): ActivityEventMeta {
  const type = event.eventType.trim().toLowerCase();
  const summary = event.summary.toLowerCase();

  if (type === 'relocate_alert') {
    return {
      label: 'Traspaso sin autorización',
      shortLabel: 'Alerta de traspaso',
      tone: 'warning',
      iconKey: 'relocate_alert',
      isDeletion: false,
      isAlert: true,
    };
  }

  if (type === 'relocate') {
    const isSwap =
      summary.includes('intercamb') || summary.includes('↔') || summary.includes('<->');
    if (isSwap) {
      return {
        label: 'Intercambio entre localizadores',
        shortLabel: 'Intercambio',
        tone: 'info',
        iconKey: 'swap',
        isDeletion: false,
        isAlert: false,
      };
    }
    return {
      label: 'Traspaso entre localizadores',
      shortLabel: 'Traspaso',
      tone: 'info',
      iconKey: 'relocate',
      isDeletion: false,
      isAlert: false,
    };
  }

  if (type === 'descuento' || type === 'discount') {
    return {
      label: 'Descuento de piezas',
      shortLabel: 'Descuento',
      tone: 'warning',
      iconKey: 'discount',
      isDeletion: false,
      isAlert: false,
    };
  }

  if (type === 'ajuste' || type === 'adjustment') {
    return {
      label: 'Ajuste de inventario',
      shortLabel: 'Ajuste',
      tone: 'info',
      iconKey: 'adjustment',
      isDeletion: false,
      isAlert: false,
    };
  }

  if (type === 'create') {
    return {
      label: 'Alta de marbete',
      shortLabel: 'Alta',
      tone: 'success',
      iconKey: 'create',
      isDeletion: false,
      isAlert: false,
    };
  }

  if (type === 'create_range') {
    return {
      label: 'Creación por rango',
      shortLabel: 'Rango creado',
      tone: 'success',
      iconKey: 'create',
      isDeletion: false,
      isAlert: false,
    };
  }

  if (type === 'delete') {
    return {
      label: 'Eliminación de marbete',
      shortLabel: 'Eliminado',
      tone: 'danger',
      iconKey: 'delete',
      isDeletion: true,
      isAlert: false,
    };
  }

  if (type === 'delete_range') {
    return {
      label: 'Eliminación por rango',
      shortLabel: 'Rango eliminado',
      tone: 'danger',
      iconKey: 'delete',
      isDeletion: true,
      isAlert: false,
    };
  }

  if (type === 'assign_responsible_range') {
    return {
      label: 'Asignación de responsable',
      shortLabel: 'Responsable',
      tone: 'info',
      iconKey: 'responsible',
      isDeletion: false,
      isAlert: false,
    };
  }

  if (type === 'assign_sku_range') {
    return {
      label: 'Asignación de SKU',
      shortLabel: 'SKU asignado',
      tone: 'info',
      iconKey: 'sku',
      isDeletion: false,
      isAlert: false,
    };
  }

  // Fallback para eventos guardados como "update" con detalle en summary
  if (summary.includes('sin autorización') || summary.includes('sin autorizacion')) {
    return {
      label: 'Traspaso sin autorización',
      shortLabel: 'Alerta de traspaso',
      tone: 'warning',
      iconKey: 'relocate_alert',
      isDeletion: false,
      isAlert: true,
    };
  }
  if (summary.includes('intercamb') || summary.includes('↔')) {
    return {
      label: 'Intercambio entre localizadores',
      shortLabel: 'Intercambio',
      tone: 'info',
      iconKey: 'swap',
      isDeletion: false,
      isAlert: false,
    };
  }
  if (
    summary.includes('reubic') ||
    summary.includes('traspas') ||
    summary.includes('movió') ||
    summary.includes('movido')
  ) {
    return {
      label: 'Traspaso entre localizadores',
      shortLabel: 'Traspaso',
      tone: 'info',
      iconKey: 'relocate',
      isDeletion: false,
      isAlert: false,
    };
  }
  if (summary.includes('descuent') || summary.includes('descont') || summary.includes('surtid')) {
    return {
      label: 'Descuento de piezas',
      shortLabel: 'Descuento',
      tone: 'warning',
      iconKey: 'discount',
      isDeletion: false,
      isAlert: false,
    };
  }
  if (summary.includes('ajust') || summary.includes('saldo')) {
    return {
      label: 'Ajuste de inventario',
      shortLabel: 'Ajuste',
      tone: 'info',
      iconKey: 'adjustment',
      isDeletion: false,
      isAlert: false,
    };
  }
  if (summary.includes('elimin')) {
    return {
      label: 'Eliminación de marbete',
      shortLabel: 'Eliminado',
      tone: 'danger',
      iconKey: 'delete',
      isDeletion: true,
      isAlert: false,
    };
  }
  if (summary.includes('creó') || summary.includes('crearon') || summary.includes('nuevo marbete')) {
    return {
      label: 'Alta de marbete',
      shortLabel: 'Alta',
      tone: 'success',
      iconKey: 'create',
      isDeletion: false,
      isAlert: false,
    };
  }
  if (summary.includes('responsable')) {
    return {
      label: 'Asignación de responsable',
      shortLabel: 'Responsable',
      tone: 'info',
      iconKey: 'responsible',
      isDeletion: false,
      isAlert: false,
    };
  }

  return {
    label: 'Actualización de marbete',
    shortLabel: 'Actualización',
    tone: 'neutral',
    iconKey: 'edit',
    isDeletion: false,
    isAlert: false,
  };
}

export function formatRelativeActivityTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';

  const diffMs = Date.now() - date.getTime();
  const diffMin = Math.floor(diffMs / 60000);

  if (diffMin < 1) return 'Hace un momento';
  if (diffMin < 60) return `Hace ${diffMin} min`;

  const diffHours = Math.floor(diffMin / 60);
  if (diffHours < 24) return `Hace ${diffHours} h`;

  const sameYear = date.getFullYear() === new Date().getFullYear();
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    ...(sameYear ? {} : { year: '2-digit' }),
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}

export function formatAbsoluteActivityTime(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  return new Intl.DateTimeFormat('es-MX', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date);
}
