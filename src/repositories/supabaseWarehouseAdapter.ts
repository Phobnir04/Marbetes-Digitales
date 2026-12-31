import { detectApkEnvironment } from '../utils/apkEnvironment';
import {
  clearSessionToken,
  getStoredSessionToken,
  saveSessionToken,
} from '../lib/sessionStore';
import {
  callSupabaseRpc,
  flushUsageBuffer,
  recordRealtimeUsageEvent,
  supabase,
} from '../lib/supabase';
import {
  RACK_LETTERS,
  type AdminUpdateUserInput,
  type AppErrorLogEntry,
  type AppErrorLogSource,
  type AppErrorLogStatus,
  type AssignResponsibleRangeInput,
  type AssignResponsibleRangeResult,
  type AssignSkuRangeInput,
  type AssignSkuRangeResult,
  type AuditMovementEntry,
  type CreateLocatorInput,
  type CreateLocatorRangeInput,
  type CreateLocatorRangeResult,
  type CreateMovementInput,
  type CreateUserInput,
  type DeleteLocatorRangeInput,
  type DeleteLocatorRangeResult,
  type DestinationLocatorCheck,
  type DestinationLocatorSkuSummary,
  type DestinationLocatorStatus,
  type Locator,
  type LocatorMovement,
  type LocatorRealtimeDelta,
  type LoginInput,
  type MarbeteData,
  type PickerLoginOption,
  type PickerProductSearchResult,
  type QrFabPosition,
  type RackLetter,
  type RackSummaryBucket,
  type RelocateProductInput,
  type RelocateProductResult,
  type SessionStatus,
  type SkuCatalogEntry,
  type SkuCatalogUpsertResult,
  type SkuChangeHistoryEntry,
  type SkuChangeSource,
  type SupabaseUsageMetrics,
  type UpdateLocatorInput,
  type UpdateUserInput,
  type UserProfile,
  type UserRole,
  type WarehouseActivityEvent,
  type WarehouseNotificationItem,
  type WarehouseSummaryData,
  type ZeroStockActionInput,
  type ZeroStockActionResult,
  type ZeroStockActionType,
} from '../types/warehouse';
import { getExpirationStatus, normalizeCaducidadMonthYear } from '../utils/expiration';
import { isUserResponsibleForLocator } from '../utils/responsibility';
import { getRolePermissions } from '../utils/roles';
import {
  BLUEPRINT_LIMITS,
  compareLocators,
  extractRackLetter,
  isLocatorEmpty,
  isValidCalendarDate,
  isValidRackLetter,
  normalizeSku,
  normalizeUbicacion,
  sanitizeLocatorPayload,
  SKU_REGEX,
  TOTAL_BAYS_PER_RACK,
  UBICACION_REGEX,
} from '../utils/validation';
import type { IWarehouseRepository } from './warehouseRepository';

interface RawSupabaseUser {
  uid?: string;
  id?: string;
  username?: string;
  displayName?: string;
  display_name?: string;
  role?: string;
  active?: boolean;
  createdAt?: string | null;
  created_at?: string | null;
  updatedAt?: string | null;
  updated_at?: string | null;
}

interface RawSessionLoginResponse {
  token?: string;
  user?: RawSupabaseUser;
}

let activeSessionUser: UserProfile | null = null;

function isMissingSessionRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('warehouse_sessions_') ||
    msg.includes('Could not find the function') ||
    msg.includes('PGRST202')
  );
}

export const SKU_CATALOG_SQL_MISSING_ERROR =
  'Falta ejecutar el archivo sql/sku_catalog.sql en Supabase para guardar la plantilla en la base de datos.';

function isMissingSkuCatalogRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('warehouse_sku_catalog_') ||
    msg.includes('warehouse_sku_catalog') ||
    msg.includes('Could not find the function') ||
    msg.includes('PGRST202') ||
    msg.includes('42P01')
  );
}

export const RELOCATE_HISTORY_SQL_MISSING_ERROR =
  'Falta ejecutar el archivo sql/relocate_history.sql en Supabase para ver el historial de reubicaciones.';

export const ACTIVITY_NOTIFICATIONS_SQL_MISSING_ERROR =
  'Falta ejecutar el archivo sql/activity_and_notifications.sql en Supabase para activar el detalle de cambios y las notificaciones entre usuarios.';

function isMissingActivityNotificationsRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('warehouse_activity_events_recent') ||
    msg.includes('warehouse_notifications_') ||
    msg.includes('warehouse_activity_notification_reads') ||
    msg.includes('warehouse_relocate_alerts_') ||
    msg.includes('Could not find the function') ||
    msg.includes('PGRST202') ||
    msg.includes('42P01')
  );
}

function isMissingRelocateHistoryRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('warehouse_relocate_events_list') ||
    msg.includes('Could not find the function') ||
    msg.includes('PGRST202') ||
    msg.includes('42P01')
  );
}

export const ERROR_LOGS_SQL_MISSING_ERROR =
  'Falta ejecutar el archivo sql/error_logs.sql en Supabase para habilitar el buzón de errores.';

function isMissingErrorLogsRpcError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err);
  return (
    msg.includes('warehouse_error_logs_') ||
    msg.includes('warehouse_error_logs') ||
    msg.includes('Could not find the function') ||
    msg.includes('PGRST202') ||
    msg.includes('42P01')
  );
}

function isLocatorNotFoundError(err: unknown): boolean {
  const msg = (err instanceof Error ? err.message : String(err)).toLowerCase();
  return msg.includes('no encontrado') || msg.includes('no existe');
}

function mapSupabaseUser(rawInput: unknown): UserProfile {
  const row = (Array.isArray(rawInput) ? rawInput[0] : rawInput) as RawSupabaseUser | null | undefined;
  if (!row || typeof row !== 'object') {
    throw new Error('No se recibió el perfil del usuario desde Supabase.');
  }

  const uid = String(row.uid ?? row.id ?? '').trim();
  const username = String(row.username ?? '').trim();
  const displayName = String(row.displayName ?? row.display_name ?? '').trim();
  const role = (row.role as UserRole) ?? 'picker';

  if (!uid || !username) {
    throw new Error('Perfil de usuario incompleto en Supabase.');
  }

  return {
    uid,
    username,
    displayName: displayName || username,
    role,
    active: row.active !== false,
    createdAt: row.createdAt ?? row.created_at ?? null,
    updatedAt: row.updatedAt ?? row.updated_at ?? null,
  };
}

function mapSupabaseLocator(rawInput: unknown, publicMode = false): Locator {
  const row = (rawInput ?? {}) as Record<string, unknown>;
  const id = String(row.id ?? '');
  const ubicacion = String(row.ubicacion ?? '');
  const rawRack = String(row.rack ?? '').trim().toUpperCase();
  const rack = isValidRackLetter(rawRack) ? rawRack : extractRackLetter(ubicacion);
  return {
    id,
    ubicacion,
    rack,
    sku: String(row.sku ?? ''),
    lote: String(row.lote ?? ''),
    caducidad: String(row.caducidad ?? ''),
    talla: String(row.talla ?? ''),
    cantidadInicial: Number(row.cantidadInicial ?? row.cantidad_inicial ?? 0),
    saldoActual: Number(row.saldoActual ?? row.saldo_actual ?? 0),
    responsableFijo: publicMode
      ? ''
      : String(row.responsableFijo ?? row.responsable_fijo ?? ''),
    descripcion: String(row.descripcion ?? ''),
    qrPath: String(row.qrPath ?? row.qr_path ?? `/?localizador=${ubicacion || id}`),
    movimientosCount: publicMode
      ? 0
      : Number(row.movimientosCount ?? row.movimientos_count ?? 0),
    createdBy: publicMode ? '' : String(row.createdBy ?? row.created_by ?? ''),
    updatedBy: publicMode ? '' : String(row.updatedBy ?? row.updated_by ?? ''),
    createdAt: (row.createdAt ?? row.created_at ?? null) as string | null,
    updatedAt: (row.updatedAt ?? row.updated_at ?? null) as string | null,
  };
}

function mapSupabaseMovement(rawInput: unknown, includeUid: boolean): LocatorMovement {
  const row = (rawInput ?? {}) as Record<string, unknown>;
  const uidVal = row.usuarioUid ?? row.usuario_uid;
  return {
    id: String(row.id ?? ''),
    locatorId: String(row.locatorId ?? row.locator_id ?? ''),
    tipo: (row.tipo as 'descuento' | 'ajuste') ?? 'descuento',
    cantidad: Number(row.cantidad ?? 0),
    saldoAnterior: Number(row.saldoAnterior ?? row.saldo_anterior ?? 0),
    saldoResultante: Number(row.saldoResultante ?? row.saldo_resultante ?? 0),
    pedido: String(row.pedido ?? ''),
    observaciones: String(row.observaciones ?? ''),
    ...(includeUid && uidVal ? { usuarioUid: String(uidVal) } : {}),
    usuarioNombre: String(row.usuarioNombre ?? row.usuario_nombre ?? ''),
    responsableFijoSnapshot: String(
      row.responsableFijoSnapshot ?? row.responsable_fijo_snapshot ?? ''
    ),
    createdAt: String(row.createdAt ?? row.created_at ?? new Date().toISOString()),
  };
}

function mapAuditMovementEntry(rawInput: unknown): AuditMovementEntry {
  const row = (rawInput ?? {}) as Record<string, unknown>;
  return {
    ...mapSupabaseMovement(row, true),
    ubicacion: String(row.ubicacion ?? ''),
    sku: String(row.sku ?? ''),
    lote: String(row.lote ?? ''),
    talla: String(row.talla ?? ''),
  };
}

function mapSupabaseActivityEvent(rawInput: unknown): WarehouseActivityEvent {
  const row = (rawInput ?? {}) as Record<string, unknown>;
  const eventType = String(row.event_type ?? row.eventType ?? row.tipo ?? 'update').trim();
  const ubicacion = String(row.ubicacion ?? row.location ?? '').trim();
  const rawRack = String(row.rack ?? '').trim().toUpperCase();
  const rack =
    isValidRackLetter(rawRack)
      ? rawRack
      : ubicacion
        ? extractRackLetter(ubicacion)
        : '';
  const sku = String(row.sku ?? '').trim();
  const responsableFijo = String(
    row.responsable_fijo ?? row.responsableFijo ?? ''
  ).trim();
  const actorUid = String(
    row.actor_uid ?? row.actorUid ?? row.usuario_uid ?? row.usuarioUid ?? ''
  ).trim();
  const actorName = String(
    row.actor_name ?? row.actorName ?? row.usuario_nombre ?? row.usuarioNombre ?? ''
  ).trim();
  const affectedCount = Math.max(
    1,
    Number(row.affected_count ?? row.affectedCount ?? 1) || 1
  );
  const rawSummary = String(
    row.summary ?? row.mensaje ?? row.message ?? row.detalle ?? ''
  ).trim();

  let summary = rawSummary;
  if (!summary) {
    const target = ubicacion || (rack ? `Rack ${rack}` : 'inventario');
    if (eventType === 'descuento') {
      summary = `Descuento en ${target}${sku ? ` (${sku})` : ''}`;
    } else if (eventType === 'ajuste') {
      summary = `Ajuste de saldo en ${target}${sku ? ` (${sku})` : ''}`;
    } else if (eventType === 'create') {
      summary = `Nuevo marbete en ${target}`;
    } else if (eventType === 'delete') {
      summary = `Marbete eliminado en ${target}`;
    } else if (eventType === 'create_range') {
      summary = `Se crearon ${affectedCount} ubicaciones en ${target}`;
    } else if (eventType === 'delete_range') {
      summary = `Se eliminaron ${affectedCount} localizadores en ${target}`;
    } else if (eventType === 'assign_responsible_range') {
      summary = `Responsable asignado en ${target}`;
    } else if (eventType === 'assign_sku_range') {
      summary = `SKU ${sku || 'asignado'} por rango en ${target}`;
    } else if (eventType === 'relocate_alert') {
      summary = `Cambio de localizador sin autorización en ${target}${sku ? ` (${sku})` : ''}`;
    } else if (eventType === 'relocate') {
      summary = `Producto reubicado hacia ${target}${sku ? ` (${sku})` : ''}`;
    } else {
      summary = `Cambio en ${target}`;
    }
  }

  return {
    id:
      String(row.id ?? '').trim() ||
      `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    eventType,
    rack,
    ubicacion,
    sku,
    responsableFijo,
    actorUid,
    actorName,
    summary,
    affectedCount,
    createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
  };
}

function buildSummaryFromLocators(locators: Locator[]): WarehouseSummaryData {
  const uniqueSet = new Set<string>();
  const rackMap = new Map<
    RackLetter,
    { locations: Set<string>; skus: number; empty: number; saldo: number; inicial: number }
  >();
  for (const letter of RACK_LETTERS) {
    rackMap.set(letter, {
      locations: new Set<string>(),
      skus: 0,
      empty: 0,
      saldo: 0,
      inicial: 0,
    });
  }

  let emptyCount = 0;
  let totalSaldo = 0;
  let totalInicial = 0;
  let withStockCount = 0;
  let healthyCount = 0;
  let soonCount = 0;
  let expiredCount = 0;
  let depletedCount = 0;

  for (const loc of locators) {
    uniqueSet.add(loc.ubicacion);
    const rack = extractRackLetter(loc.ubicacion);
    const bucket = rackMap.get(rack);
    if (bucket) {
      bucket.locations.add(loc.ubicacion);
      bucket.saldo += loc.saldoActual;
      bucket.inicial += loc.cantidadInicial;
    }

    totalSaldo += loc.saldoActual;
    totalInicial += loc.cantidadInicial;
    if (loc.saldoActual > 0) withStockCount += 1;

    if (isLocatorEmpty(loc)) {
      emptyCount += 1;
      if (bucket) bucket.empty += 1;
      continue;
    }

    if (bucket) bucket.skus += 1;

    if (loc.saldoActual === 0) {
      depletedCount += 1;
      continue;
    }

    const exp = getExpirationStatus(loc.caducidad);
    if (exp.status === 'expired') expiredCount += 1;
    else if (exp.status === 'soon') soonCount += 1;
    else healthyCount += 1;
  }

  const recent = [...locators]
    .filter((l) => !isLocatorEmpty(l))
    .sort((a, b) => {
      const tA = a.updatedAt ? new Date(a.updatedAt).getTime() : 0;
      const tB = b.updatedAt ? new Date(b.updatedAt).getTime() : 0;
      return tB - tA;
    })
    .slice(0, 4);

  return {
    uniqueLocations: uniqueSet.size,
    skuCount: locators.length - emptyCount,
    emptyCount,
    totalSaldo,
    totalInicial,
    withStockCount,
    healthyCount,
    soonCount,
    expiredCount,
    depletedCount,
    byRack: RACK_LETTERS.map((letter) => {
      const b = rackMap.get(letter)!;
      return {
        rack: letter,
        locations: b.locations.size,
        skus: b.skus,
        empty: b.empty,
        saldo: b.saldo,
        inicial: b.inicial,
      };
    }),
    recent,
  };
}

async function verifySessionToken(token: string): Promise<UserProfile | null> {
  const raw = await callSupabaseRpc<unknown>('warehouse_sessions_verify', {
    p_token: token,
  });

  if (!raw || (Array.isArray(raw) && raw.length === 0)) {
    return null;
  }

  const user = mapSupabaseUser(raw);
  if (!user.active) {
    return null;
  }
  return user;
}

async function requireSessionAuth(): Promise<{ user: UserProfile; token: string }> {
  const token = await getStoredSessionToken();
  if (!token) {
    activeSessionUser = null;
    throw new Error('Sesión no iniciada o expirada.');
  }

  const verified = await verifySessionToken(token);
  if (!verified) {
    activeSessionUser = null;
    await clearSessionToken();
    throw new Error('Tu sesión expiró o fue cerrada. Inicia sesión de nuevo.');
  }

  activeSessionUser = verified;
  return { user: verified, token };
}

async function requireActiveUser(): Promise<UserProfile> {
  const { user } = await requireSessionAuth();
  return user;
}

async function requireAuthorizedAuth(
  check: (role: UserRole) => boolean,
  errorMessage: string
): Promise<{ user: UserProfile; token: string }> {
  const session = await requireSessionAuth();
  if (!check(session.user.role)) {
    throw new Error(errorMessage);
  }
  return session;
}

const PICKER_BROWSER_LOGIN_ERROR =
  'Los pickers solo pueden iniciar sesión desde la app instalada (APK). En el navegador únicamente pueden ingresar usuarios especiales.';

async function revokeTokenSafely(token: string | null | undefined): Promise<void> {
  if (!token) return;
  await callSupabaseRpc<unknown>('warehouse_sessions_revoke', {
    p_token: token,
  }).catch(() => undefined);
}

export class SupabaseWarehouseAdapter implements IWarehouseRepository {
  async getSessionStatus(): Promise<SessionStatus> {
    const token = await getStoredSessionToken();
    if (token) {
      try {
        const verified = await verifySessionToken(token);
        if (verified) {
          if (verified.role === 'picker' && !detectApkEnvironment()) {
            activeSessionUser = null;
            await clearSessionToken();
            await revokeTokenSafely(token);
            return { user: null, needsSetup: false };
          }
          activeSessionUser = verified;
          return { user: verified, needsSetup: false };
        }
        activeSessionUser = null;
        await clearSessionToken();
        return { user: null, needsSetup: false };
      } catch (err) {
        if (!isMissingSessionRpcError(err)) {
          throw err;
        }
      }
    }

    if (!activeSessionUser) {
      return { user: null, needsSetup: false };
    }

    try {
      const fresh = await requireActiveUser();
      if (fresh.role === 'picker' && !detectApkEnvironment()) {
        activeSessionUser = null;
        return { user: null, needsSetup: false };
      }
      return { user: fresh, needsSetup: false };
    } catch {
      activeSessionUser = null;
      return { user: null, needsSetup: false };
    }
  }

  async login(input: LoginInput): Promise<UserProfile> {
    const cleanUsername = input.username.trim().toLowerCase();
    const password = input.password;

    if (!cleanUsername || !password) {
      throw new Error('Ingresa tu usuario y contraseña.');
    }

    const sessionRes = await callSupabaseRpc<RawSessionLoginResponse>('warehouse_sessions_login', {
      p_username: cleanUsername,
      p_password: password,
    });

    const issuedToken =
      typeof sessionRes?.token === 'string' && sessionRes.token.length > 0
        ? sessionRes.token
        : null;

    const user = mapSupabaseUser(sessionRes?.user);
    if (!user.active) {
      await revokeTokenSafely(issuedToken);
      throw new Error('Tu cuenta está desactivada. Contacta al Supervisor.');
    }

    if (user.role === 'picker' && !detectApkEnvironment()) {
      activeSessionUser = null;
      await clearSessionToken();
      await revokeTokenSafely(issuedToken);
      throw new Error(PICKER_BROWSER_LOGIN_ERROR);
    }

    if (issuedToken) {
      await saveSessionToken(issuedToken);
    }

    activeSessionUser = user;
    return user;
  }

  async fetchPickerLoginOptions(): Promise<PickerLoginOption[]> {
    const raw = await callSupabaseRpc<unknown[]>('warehouse_users_list_pickers', {});
    const rows = Array.isArray(raw) ? raw : [];
    const mapped: PickerLoginOption[] = [];

    for (const item of rows) {
      if (!item || typeof item !== 'object') continue;
      const row = item as Record<string, unknown>;
      const username = String(row.username ?? '').trim().toLowerCase();
      if (!username) continue;
      const displayName =
        String(row.displayName ?? row.display_name ?? username).trim() || username;
      mapped.push({ username, displayName });
    }

    mapped.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
    return mapped;
  }

  async logout(): Promise<void> {
    const token = await getStoredSessionToken();
    activeSessionUser = null;
    await clearSessionToken();

    if (token) {
      await callSupabaseRpc<unknown>('warehouse_sessions_revoke', {
        p_token: token,
      }).catch(() => undefined);
    }
  }

  async fetchTeamUsers(): Promise<UserProfile[]> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canManageUsers,
      'Tu rol no tiene permisos para administrar usuarios.'
    );
    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_users_list', {
        p_token: token,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Could not find the function') || msg.includes('PGRST202')) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL actualizado de seguridad de usuarios (warehouse_users_list con p_token).'
        );
      }
      throw err;
    }

    const rows = Array.isArray(raw) ? raw : [];
    const users = rows.map((row) => mapSupabaseUser(row));
    users.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
    return users;
  }

  async createUser(input: CreateUserInput): Promise<UserProfile> {
    const { user: actor, token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canManageUsers,
      'Tu rol no tiene permisos para dar de alta usuarios.'
    );
    const perms = getRolePermissions(actor.role);
    if (!perms.assignableRoles.includes(input.role)) {
      throw new Error('Tu rol no puede asignar el perfil seleccionado.');
    }
    const cleanUsername = input.username.trim().toLowerCase();
    const cleanName = input.displayName.trim().slice(0, 80);
    const password = input.password;

    if (!/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      throw new Error('El usuario debe tener 3–32 caracteres (minúsculas, números, . _ -).');
    }
    if (cleanName.length < 2) {
      throw new Error('El nombre completo debe tener al menos 2 caracteres.');
    }
    if (password.length < 4) {
      throw new Error('La contraseña debe tener al menos 4 caracteres.');
    }

    let raw: unknown;
    try {
      raw = await callSupabaseRpc<unknown>('warehouse_users_create', {
        p_token: token,
        p_username: cleanUsername,
        p_password: password,
        p_display_name: cleanName,
        p_role: input.role,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Could not find the function') || msg.includes('PGRST202')) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL actualizado de seguridad de usuarios (warehouse_users_create con p_token).'
        );
      }
      throw err;
    }

    return mapSupabaseUser(raw);
  }

  async updateUser(targetUid: string, input: UpdateUserInput): Promise<UserProfile> {
    const { user: actor, token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canManageUsers,
      'Tu rol no tiene permisos para editar cuentas de usuario.'
    );
    const perms = getRolePermissions(actor.role);
    if (input.role && !perms.assignableRoles.includes(input.role)) {
      throw new Error('Tu rol no puede asignar el perfil seleccionado.');
    }

    let raw: unknown;
    try {
      raw = await callSupabaseRpc<unknown>('warehouse_users_update', {
        p_token: token,
        p_target_uid: targetUid,
        p_role: input.role ?? null,
        p_display_name:
          input.displayName !== undefined ? input.displayName.trim().slice(0, 80) : null,
        p_active: input.active !== undefined ? input.active : null,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Could not find the function') || msg.includes('PGRST202')) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL actualizado de seguridad de usuarios (warehouse_users_update con p_token).'
        );
      }
      throw err;
    }

    const updated = mapSupabaseUser(raw);
    if (activeSessionUser && updated.uid === activeSessionUser.uid) {
      activeSessionUser = updated;
    }
    return updated;
  }

  async adminUpdateUser(targetUid: string, input: AdminUpdateUserInput): Promise<UserProfile> {
    const { token } = await requireAuthorizedAuth(
      (r) => r === 'admin',
      'Solo el rol Admin puede modificar nombres, usuarios y contraseñas de cuentas existentes.'
    );

    const cleanUid = targetUid.trim();
    if (!cleanUid) {
      throw new Error('Identificador de usuario inválido.');
    }

    const cleanUsername =
      input.username !== undefined ? input.username.trim().toLowerCase() : null;
    if (cleanUsername !== null && !/^[a-z0-9._-]{3,32}$/.test(cleanUsername)) {
      throw new Error('El usuario debe tener 3–32 caracteres (minúsculas, números, . _ -).');
    }

    const cleanName =
      input.displayName !== undefined ? input.displayName.trim().slice(0, 80) : null;
    if (cleanName !== null && cleanName.length < 2) {
      throw new Error('El nombre completo debe tener al menos 2 caracteres.');
    }

    const rawPassword =
      input.password !== undefined && input.password.length > 0 ? input.password : null;
    if (rawPassword !== null && rawPassword.length < 4) {
      throw new Error('La nueva contraseña debe tener al menos 4 caracteres.');
    }

    if (cleanUsername === null && cleanName === null && rawPassword === null) {
      throw new Error('No hay cambios para guardar.');
    }

    let raw: unknown;
    try {
      raw = await callSupabaseRpc<unknown>('warehouse_users_admin_update', {
        p_token: token,
        p_target_uid: cleanUid,
        p_username: cleanUsername,
        p_display_name: cleanName,
        p_password: rawPassword,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('Could not find the function') ||
        msg.includes('PGRST202') ||
        msg.includes('warehouse_users_admin_update')
      ) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL para habilitar la edición administrativa de usuarios (warehouse_users_admin_update).'
        );
      }
      throw err;
    }

    const updated = mapSupabaseUser(raw);
    if (activeSessionUser && updated.uid === activeSessionUser.uid) {
      activeSessionUser = updated;
    }
    return updated;
  }

  async fetchSummary(responsibleOnly = false): Promise<WarehouseSummaryData> {
    const { user, token } = await requireSessionAuth();

    try {
      const raw = await callSupabaseRpc<Record<string, unknown>>('warehouse_summary_get', {
        p_token: token,
        p_responsible_only: responsibleOnly,
      });

      if (raw && typeof raw === 'object' && Array.isArray(raw.by_rack ?? raw.byRack)) {
        const rawByRack = (raw.by_rack ?? raw.byRack) as Record<string, unknown>[];
        const rackMap = new Map<RackLetter, RackSummaryBucket>();
        for (const letter of RACK_LETTERS) {
          rackMap.set(letter, {
            rack: letter,
            locations: 0,
            skus: 0,
            empty: 0,
            saldo: 0,
            inicial: 0,
          });
        }
        for (const item of rawByRack) {
          const letterRaw = String(item.rack ?? '').trim().toUpperCase();
          if (!isValidRackLetter(letterRaw)) continue;
          rackMap.set(letterRaw, {
            rack: letterRaw,
            locations: Number(item.locations ?? 0),
            skus: Number(item.skus ?? 0),
            empty: Number(item.empty ?? 0),
            saldo: Number(item.saldo ?? 0),
            inicial: Number(item.inicial ?? 0),
          });
        }

        const rawRecent = Array.isArray(raw.recent) ? raw.recent : [];
        return {
          uniqueLocations: Number(raw.unique_locations ?? raw.uniqueLocations ?? 0),
          skuCount: Number(raw.sku_count ?? raw.skuCount ?? 0),
          emptyCount: Number(raw.empty_count ?? raw.emptyCount ?? 0),
          totalSaldo: Number(raw.total_saldo ?? raw.totalSaldo ?? 0),
          totalInicial: Number(raw.total_inicial ?? raw.totalInicial ?? 0),
          withStockCount: Number(raw.with_stock_count ?? raw.withStockCount ?? 0),
          healthyCount: Number(raw.healthy_count ?? raw.healthyCount ?? 0),
          soonCount: Number(raw.soon_count ?? raw.soonCount ?? 0),
          expiredCount: Number(raw.expired_count ?? raw.expiredCount ?? 0),
          depletedCount: Number(raw.depleted_count ?? raw.depletedCount ?? 0),
          byRack: RACK_LETTERS.map((r) => rackMap.get(r)!),
          recent: rawRecent.map((row) => mapSupabaseLocator(row, false)),
        };
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        !msg.includes('Falta ejecutar el código SQL') &&
        !msg.includes('Could not find the function') &&
        !msg.includes('PGRST202')
      ) {
        throw err;
      }
    }

    // Fallback seguro si todavía no se ejecuta el SQL de warehouse_summary_get
    const all = await this.fetchRackALocators();
    const scoped = responsibleOnly
      ? all.filter((loc) => isUserResponsibleForLocator(user, loc))
      : all;
    return buildSummaryFromLocators(scoped);
  }

  async fetchLocatorsByRack(rack: RackLetter | 'TODOS'): Promise<Locator[]> {
    const { token } = await requireSessionAuth();
    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_locators_list', {
        p_token: token,
        ...(rack !== 'TODOS' ? { p_rack: rack } : {}),
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        rack !== 'TODOS' &&
        (msg.includes('Falta ejecutar el código SQL') ||
          msg.includes('Could not find the function') ||
          msg.includes('PGRST202'))
      ) {
        raw = await callSupabaseRpc<unknown[]>('warehouse_locators_list', {
          p_token: token,
        });
      } else {
        throw err;
      }
    }

    const rows = Array.isArray(raw) ? raw : [];
    const items = rows.map((row) => mapSupabaseLocator(row, false));
    const scoped = rack === 'TODOS' ? items : items.filter((l) => l.rack === rack);
    scoped.sort(compareLocators);
    return scoped;
  }

  async fetchRackALocators(): Promise<Locator[]> {
    return this.fetchLocatorsByRack('TODOS');
  }

  subscribeLocatorChanges(onDelta: (delta: LocatorRealtimeDelta) => void): () => void {
    let active = true;
    const channelName = `locators-delta-${Math.random().toString(36).slice(2, 9)}`;

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'warehouse_locators',
        },
        (payload) => {
          if (!active) return;
          recordRealtimeUsageEvent(640);
          if (payload.eventType === 'DELETE') {
            const oldRow = (payload.old ?? {}) as Record<string, unknown>;
            const deletedId = String(oldRow.id ?? '');
            const deletedUbicacion = oldRow.ubicacion ? String(oldRow.ubicacion) : undefined;
            if (deletedId) {
              onDelta({
                eventType: 'DELETE',
                deletedId,
                deletedUbicacion,
              });
            }
            return;
          }

          if (payload.new && typeof payload.new === 'object') {
            const rawNew = payload.new as Record<string, unknown>;
            const hasFullCols =
              'responsable_fijo' in rawNew &&
              'movimientos_count' in rawNew &&
              'created_by' in rawNew &&
              'updated_by' in rawNew;
            const mapped = mapSupabaseLocator(rawNew, false);
            if (mapped.id) {
              onDelta({
                eventType: payload.eventType === 'INSERT' ? 'INSERT' : 'UPDATE',
                locator: mapped,
                partial: !hasFullCols,
              });
            }
          }
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }

  subscribeRackALocators(
    onData: (locators: Locator[]) => void,
    onError?: (err: Error) => void
  ): () => void {
    let active = true;

    const refresh = () => {
      void this.fetchRackALocators()
        .then((items) => {
          if (active) onData(items);
        })
        .catch((err) => {
          if (active) {
            onError?.(err instanceof Error ? err : new Error(String(err)));
          }
        });
    };

    refresh();

    const channelName = `rack-a-locators-${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'warehouse_locators',
        },
        () => {
          if (!active) return;
          recordRealtimeUsageEvent(640);
          refresh();
        }
      )
      .subscribe();

    const handleWake = () => {
      if (document.visibilityState === 'visible' && active) {
        refresh();
      }
    };

    window.addEventListener('focus', handleWake);
    document.addEventListener('visibilitychange', handleWake);

    return () => {
      active = false;
      window.removeEventListener('focus', handleWake);
      document.removeEventListener('visibilitychange', handleWake);
      void supabase.removeChannel(channel);
    };
  }

  async checkUbicacionAvailable(
    ubicacion: string,
    sku?: string,
    excludeId?: string
  ): Promise<boolean> {
    const normalized = normalizeUbicacion(ubicacion);
    if (!UBICACION_REGEX.test(normalized)) return false;

    const normalizedSku = sku ? normalizeSku(sku) : '';
    const { token } = await requireSessionAuth();
    const available = await callSupabaseRpc<boolean>('warehouse_locators_check_available', {
      p_token: token,
      p_ubicacion: normalized,
      p_sku: normalizedSku || null,
      p_exclude_id: excludeId ?? null,
    });
    return Boolean(available);
  }

  async createLocator(input: CreateLocatorInput): Promise<Locator> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canCreateLocators,
      'Solo Admin o Gerente pueden crear localizadores.'
    );
    const sanitized = sanitizeLocatorPayload(input);

    const raw = await callSupabaseRpc<unknown>('warehouse_locators_create', {
      p_token: token,
      p_ubicacion: sanitized.ubicacion,
      p_sku: sanitized.sku,
      p_lote: sanitized.lote,
      p_caducidad: sanitized.caducidad,
      p_talla: sanitized.talla,
      p_cantidad_inicial: sanitized.cantidadInicial,
      p_responsable_fijo: sanitized.responsableFijo,
      p_descripcion: sanitized.descripcion ?? '',
    });

    return mapSupabaseLocator(raw, false);
  }

  async createLocatorsBulk(items: CreateLocatorInput[]): Promise<Locator[]> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canCreateLocators,
      'Solo Admin o Gerente pueden crear localizadores.'
    );
    const payload = items.map((item) => {
      const s = sanitizeLocatorPayload(item);
      return {
        ubicacion: s.ubicacion,
        sku: s.sku,
        lote: s.lote,
        caducidad: s.caducidad,
        talla: s.talla,
        cantidad_inicial: s.cantidadInicial,
        responsable_fijo: s.responsableFijo,
        descripcion: s.descripcion ?? '',
      };
    });

    const raw = await callSupabaseRpc<unknown[]>('warehouse_locators_bulk_create', {
      p_token: token,
      p_items: payload,
    });
    const rows = Array.isArray(raw) ? raw : [];
    return rows.map((row) => mapSupabaseLocator(row, false));
  }

  async createLocatorRange(
    input: CreateLocatorRangeInput
  ): Promise<CreateLocatorRangeResult> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canCreateLocators,
      'Solo Admin o Gerente pueden crear localizadores.'
    );

    if (!isValidRackLetter(input.rack)) {
      throw new Error('Selecciona una letra de rack válida (A–L).');
    }

    const startBay = Math.trunc(input.startBay);
    const endBay = Math.trunc(input.endBay);
    if (
      !Number.isInteger(startBay) ||
      !Number.isInteger(endBay) ||
      startBay < 1 ||
      endBay > TOTAL_BAYS_PER_RACK ||
      startBay > endBay
    ) {
      throw new Error(`El rango de columnas debe estar entre 01 y ${TOTAL_BAYS_PER_RACK}.`);
    }

    const responsable = (input.responsableFijo ?? '')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.RESPONSABLE_MAX);
    const descripcion = (input.descripcion ?? '')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.DESCRIPCION_MAX);

    const raw = await callSupabaseRpc<{
      created?: unknown[];
      skipped_ubicaciones?: unknown[];
      skippedUbicaciones?: unknown[];
    }>('warehouse_locators_create_range', {
      p_token: token,
      p_rack: input.rack,
      p_start_bay: startBay,
      p_end_bay: endBay,
      p_responsable_fijo: responsable,
      p_descripcion: descripcion,
    });

    const createdRows = Array.isArray(raw?.created) ? raw.created : [];
    const skippedRaw = Array.isArray(raw?.skipped_ubicaciones)
      ? raw.skipped_ubicaciones
      : Array.isArray(raw?.skippedUbicaciones)
        ? raw.skippedUbicaciones
        : [];

    return {
      created: createdRows.map((row) => mapSupabaseLocator(row, false)).sort(compareLocators),
      skippedUbicaciones: skippedRaw.map((u) => String(u)),
    };
  }

  async deleteLocatorRange(
    input: DeleteLocatorRangeInput
  ): Promise<DeleteLocatorRangeResult> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canDeleteLocators,
      'Solo Admin o Gerente pueden eliminar localizadores.'
    );

    if (!isValidRackLetter(input.rack)) {
      throw new Error('Selecciona una letra de rack válida (A–L).');
    }

    const startBay = Math.trunc(input.startBay);
    const endBay = Math.trunc(input.endBay);
    if (
      !Number.isInteger(startBay) ||
      !Number.isInteger(endBay) ||
      startBay < 1 ||
      endBay > TOTAL_BAYS_PER_RACK ||
      startBay > endBay
    ) {
      throw new Error(`El rango de columnas debe estar entre 01 y ${TOTAL_BAYS_PER_RACK}.`);
    }

    const raw = await callSupabaseRpc<Record<string, unknown>>(
      'warehouse_locators_delete_range',
      {
        p_token: token,
        p_rack: input.rack,
        p_start_bay: startBay,
        p_end_bay: endBay,
      }
    );

    const rawIds = Array.isArray(raw?.deleted_ids)
      ? raw.deleted_ids
      : Array.isArray(raw?.deletedIds)
        ? raw.deletedIds
        : [];
    const rawUbs = Array.isArray(raw?.deleted_ubicaciones)
      ? raw.deleted_ubicaciones
      : Array.isArray(raw?.deletedUbicaciones)
        ? raw.deletedUbicaciones
        : [];
    const deletedIds = rawIds.map((id) => String(id)).filter(Boolean);
    const deletedUbicaciones = rawUbs.map((u) => String(u)).filter(Boolean);
    const deletedCount = Number(
      raw?.deleted_count ?? raw?.deletedCount ?? Math.max(deletedIds.length, deletedUbicaciones.length)
    );

    return {
      deletedCount: Number.isFinite(deletedCount) ? deletedCount : deletedIds.length,
      deletedIds,
      deletedUbicaciones,
    };
  }

  async assignResponsibleRange(
    input: AssignResponsibleRangeInput
  ): Promise<AssignResponsibleRangeResult> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canCreateLocators,
      'Solo Admin o Gerente pueden asignar responsables por rango.'
    );

    if (!isValidRackLetter(input.rack)) {
      throw new Error('Selecciona una letra de rack válida (A–L).');
    }

    const startBay = Math.trunc(input.startBay);
    const endBay = Math.trunc(input.endBay);
    if (
      !Number.isInteger(startBay) ||
      !Number.isInteger(endBay) ||
      startBay < 1 ||
      endBay > TOTAL_BAYS_PER_RACK ||
      startBay > endBay
    ) {
      throw new Error(`El rango de columnas debe estar entre 01 y ${TOTAL_BAYS_PER_RACK}.`);
    }

    const responsable = input.responsableFijo
      .trim()
      .slice(0, BLUEPRINT_LIMITS.RESPONSABLE_MAX);
    if (responsable.length < BLUEPRINT_LIMITS.RESPONSABLE_MIN) {
      throw new Error(
        `El responsable debe tener al menos ${BLUEPRINT_LIMITS.RESPONSABLE_MIN} caracteres.`
      );
    }

    const raw = await callSupabaseRpc<Record<string, unknown>>(
      'warehouse_locators_assign_responsible_range',
      {
        p_token: token,
        p_rack: input.rack,
        p_start_bay: startBay,
        p_end_bay: endBay,
        p_responsable_fijo: responsable,
        p_create_missing: Boolean(input.createMissing),
      }
    );

    const updatedRows = Array.isArray(raw?.updated) ? raw.updated : [];
    const createdRows = Array.isArray(raw?.created) ? raw.created : [];
    const skippedRaw = Array.isArray(raw?.skipped_ubicaciones)
      ? raw.skipped_ubicaciones
      : Array.isArray(raw?.skippedUbicaciones)
        ? raw.skippedUbicaciones
        : [];

    const updated = updatedRows
      .map((row) => mapSupabaseLocator(row, false))
      .sort(compareLocators);
    const created = createdRows
      .map((row) => mapSupabaseLocator(row, false))
      .sort(compareLocators);

    const updatedCount = Number(raw?.updated_count ?? raw?.updatedCount ?? updated.length);
    const createdCount = Number(raw?.created_count ?? raw?.createdCount ?? created.length);

    return {
      updated,
      created,
      updatedCount: Number.isFinite(updatedCount) ? updatedCount : updated.length,
      createdCount: Number.isFinite(createdCount) ? createdCount : created.length,
      skippedUbicaciones: skippedRaw.map((u) => String(u)).filter(Boolean),
    };
  }

  async assignSkuRange(input: AssignSkuRangeInput): Promise<AssignSkuRangeResult> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canCreateLocators,
      'Solo Admin o Gerente pueden asignar SKU por rango.'
    );

    if (!isValidRackLetter(input.rack)) {
      throw new Error('Selecciona una letra de rack válida (A–L).');
    }

    const startBay = Math.trunc(input.startBay);
    const endBay = Math.trunc(input.endBay);
    if (
      !Number.isInteger(startBay) ||
      !Number.isInteger(endBay) ||
      startBay < 1 ||
      endBay > TOTAL_BAYS_PER_RACK ||
      startBay > endBay
    ) {
      throw new Error(`El rango de columnas debe estar entre 01 y ${TOTAL_BAYS_PER_RACK}.`);
    }

    const sku = normalizeSku(input.sku).slice(0, BLUEPRINT_LIMITS.SKU_MAX);
    if (sku.length < BLUEPRINT_LIMITS.SKU_MIN || !SKU_REGEX.test(sku)) {
      throw new Error('Ingresa un SKU válido (2–40 caracteres, sin espacios).');
    }

    const cantidadInicial = Math.trunc(input.cantidadInicial);
    if (
      !Number.isInteger(cantidadInicial) ||
      cantidadInicial < BLUEPRINT_LIMITS.CANTIDAD_MIN ||
      cantidadInicial > BLUEPRINT_LIMITS.CANTIDAD_MAX
    ) {
      throw new Error('La cantidad inicial debe ser un entero mayor o igual a 1.');
    }

    const lote = (input.lote ?? '').trim().slice(0, BLUEPRINT_LIMITS.LOTE_MAX);
    const caducidad = normalizeCaducidadMonthYear((input.caducidad ?? '').trim()).slice(0, 10);
    if (caducidad && !isValidCalendarDate(caducidad)) {
      throw new Error('Usa una fecha de caducidad válida (MM/AAAA).');
    }
    const talla = (input.talla ?? '').trim().slice(0, BLUEPRINT_LIMITS.TALLA_MAX);
    const responsableFijo = (input.responsableFijo ?? '')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.RESPONSABLE_MAX);
    if (
      responsableFijo.length > 0 &&
      responsableFijo.length < BLUEPRINT_LIMITS.RESPONSABLE_MIN
    ) {
      throw new Error(
        `El responsable debe tener al menos ${BLUEPRINT_LIMITS.RESPONSABLE_MIN} caracteres.`
      );
    }
    const descripcion = (input.descripcion ?? '')
      .trim()
      .slice(0, BLUEPRINT_LIMITS.DESCRIPCION_MAX);

    const raw = await callSupabaseRpc<Record<string, unknown>>(
      'warehouse_locators_assign_sku_range',
      {
        p_token: token,
        p_rack: input.rack,
        p_start_bay: startBay,
        p_end_bay: endBay,
        p_sku: sku,
        p_cantidad_inicial: cantidadInicial,
        p_lote: lote,
        p_caducidad: caducidad,
        p_talla: talla,
        p_responsable_fijo: responsableFijo,
        p_descripcion: descripcion,
        p_allow_multi_sku: Boolean(input.allowMultiSku),
      }
    );

    const updatedRows = Array.isArray(raw?.updated) ? raw.updated : [];
    const createdRows = Array.isArray(raw?.created) ? raw.created : [];
    const skippedRaw = Array.isArray(raw?.skipped_ubicaciones)
      ? raw.skipped_ubicaciones
      : Array.isArray(raw?.skippedUbicaciones)
        ? raw.skippedUbicaciones
        : [];

    const updated = updatedRows
      .map((row) => mapSupabaseLocator(row, false))
      .sort(compareLocators);
    const created = createdRows
      .map((row) => mapSupabaseLocator(row, false))
      .sort(compareLocators);

    const updatedCount = Number(raw?.updated_count ?? raw?.updatedCount ?? updated.length);
    const createdCount = Number(raw?.created_count ?? raw?.createdCount ?? created.length);

    return {
      updated,
      created,
      updatedCount: Number.isFinite(updatedCount) ? updatedCount : updated.length,
      createdCount: Number.isFinite(createdCount) ? createdCount : created.length,
      skippedUbicaciones: skippedRaw.map((u) => String(u)).filter(Boolean),
    };
  }

  async updateLocator(input: UpdateLocatorInput): Promise<Locator> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canEditLocators,
      'Tu rol no tiene permisos para editar localizadores.'
    );
    const sanitized = sanitizeLocatorPayload(input);
    const nextSaldo = Math.max(0, Math.min(1000000, Math.trunc(input.saldoActual)));

    const raw = await callSupabaseRpc<unknown>('warehouse_locators_update', {
      p_token: token,
      p_id: input.id,
      p_ubicacion: sanitized.ubicacion,
      p_sku: sanitized.sku,
      p_lote: sanitized.lote,
      p_caducidad: sanitized.caducidad,
      p_talla: sanitized.talla,
      p_cantidad_inicial: sanitized.cantidadInicial,
      p_saldo_actual: nextSaldo,
      p_responsable_fijo: sanitized.responsableFijo,
      p_descripcion: sanitized.descripcion ?? '',
    });

    return mapSupabaseLocator(raw, false);
  }

  async deleteLocator(id: string): Promise<void> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canDeleteLocators,
      'Solo Admin o Gerente pueden eliminar localizadores.'
    );
    const cleanId = id.trim();
    if (!cleanId) {
      throw new Error('Identificador de localizador inválido.');
    }

    try {
      await callSupabaseRpc<unknown>('warehouse_locators_delete', {
        p_token: token,
        p_id: cleanId,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Falta ejecutar el código SQL')) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL para habilitar la eliminación de localizadores (warehouse_locators_delete).'
        );
      }
      throw err;
    }
  }

  private async loadMarbeteFromSupabase(
    locatorRef: string,
    publicMode: boolean,
    fallbackUbicacion?: string
  ): Promise<MarbeteData> {
    let token: string | null = null;
    if (!publicMode) {
      const session = await requireSessionAuth();
      token = session.token;
    }

    const primaryRef = locatorRef.trim();
    const fallbackRef = (fallbackUbicacion ?? '').trim();

    const fetchByRef = async (ref: string) =>
      callSupabaseRpc<{
        locator?: unknown;
        movements?: unknown[];
        sibling_locators?: unknown[];
        siblingLocators?: unknown[];
      }>('warehouse_marbete_get', {
        p_token: token,
        p_locator_ref: ref,
      });

    let raw: {
      locator?: unknown;
      movements?: unknown[];
      sibling_locators?: unknown[];
      siblingLocators?: unknown[];
    };

    try {
      raw = await fetchByRef(primaryRef);
      if ((!raw || !raw.locator) && fallbackRef && fallbackRef !== primaryRef) {
        raw = await fetchByRef(fallbackRef);
      }
    } catch (err) {
      if (fallbackRef && fallbackRef !== primaryRef && isLocatorNotFoundError(err)) {
        raw = await fetchByRef(fallbackRef);
      } else {
        throw err;
      }
    }

    if (!raw || !raw.locator) {
      throw new Error('Localizador no encontrado.');
    }

    const locator = mapSupabaseLocator(raw.locator, publicMode);
    const rawMovements = !publicMode && Array.isArray(raw.movements) ? raw.movements : [];
    const movements = publicMode
      ? []
      : rawMovements
          .map((m) => mapSupabaseMovement(m, true))
          .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    const rawSiblings = Array.isArray(raw.sibling_locators)
      ? raw.sibling_locators
      : Array.isArray(raw.siblingLocators)
        ? raw.siblingLocators
        : [];
    const siblingLocators =
      rawSiblings.length > 0
        ? rawSiblings
            .map((s) => mapSupabaseLocator(s, publicMode))
            .sort(compareLocators)
        : [locator];

    return { locator, movements, siblingLocators };
  }

  async fetchPublicMarbete(locatorId: string, fallbackUbicacion?: string): Promise<MarbeteData> {
    return this.loadMarbeteFromSupabase(locatorId, true, fallbackUbicacion);
  }

  async fetchMarbete(locatorId: string, fallbackUbicacion?: string): Promise<MarbeteData> {
    return this.loadMarbeteFromSupabase(locatorId, false, fallbackUbicacion);
  }

  subscribeMarbete(
    locatorId: string,
    publicMode: boolean,
    onData: (data: MarbeteData) => void,
    onError?: (err: Error) => void,
    fallbackUbicacion?: string
  ): () => void {
    let active = true;
    let resolvedDocId: string | null = null;
    let resolvedUbicacion: string | null = fallbackUbicacion?.trim() || null;
    let siblingIds = new Set<string>();
    let lastRefreshAt = 0;
    let scheduledTimer: number | null = null;
    let retriedInitialNotFound = false;

    const refresh = () => {
      if (!active) return;
      lastRefreshAt = Date.now();
      void this.loadMarbeteFromSupabase(
        locatorId,
        publicMode,
        resolvedUbicacion ?? fallbackUbicacion
      )
        .then((data) => {
          if (!active) return;
          resolvedDocId = data.locator.id;
          resolvedUbicacion = data.locator.ubicacion;
          siblingIds = new Set(data.siblingLocators.map((s) => s.id));
          retriedInitialNotFound = true;
          onData(data);
        })
        .catch((err) => {
          if (!active) return;
          if (!resolvedDocId && !retriedInitialNotFound && isLocatorNotFoundError(err)) {
            retriedInitialNotFound = true;
            if (scheduledTimer !== null) {
              window.clearTimeout(scheduledTimer);
            }
            scheduledTimer = window.setTimeout(() => {
              scheduledTimer = null;
              refresh();
            }, 600);
            return;
          }
          onError?.(err instanceof Error ? err : new Error(String(err)));
        });
    };

    // Agrupa en una sola lectura los eventos simultáneos (UPDATE en warehouse_locators + INSERT en warehouse_movements)
    const scheduleRefresh = (delayMs = 240) => {
      if (!active) return;
      if (scheduledTimer !== null) {
        window.clearTimeout(scheduledTimer);
      }
      scheduledTimer = window.setTimeout(() => {
        scheduledTimer = null;
        refresh();
      }, delayMs);
    };

    refresh();

    const channelName = `marbete-live-${Math.random().toString(36).slice(2, 9)}`;
    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'warehouse_locators',
        },
        (payload) => {
          if (!active) return;
          recordRealtimeUsageEvent(640);
          const changedId = String(
            (payload.new as { id?: string } | null)?.id ??
              (payload.old as { id?: string } | null)?.id ??
              ''
          );
          const changedUbicacion = String(
            (payload.new as { ubicacion?: string } | null)?.ubicacion ??
              (payload.old as { ubicacion?: string } | null)?.ubicacion ??
              ''
          );
          if (
            !resolvedDocId ||
            !changedId ||
            changedId === resolvedDocId ||
            siblingIds.has(changedId) ||
            (resolvedUbicacion && changedUbicacion === resolvedUbicacion)
          ) {
            scheduleRefresh(240);
          }
        }
      )
      .subscribe();

    const handleWake = () => {
      if (document.visibilityState === 'visible' && active) {
        if (Date.now() - lastRefreshAt >= 15000) {
          scheduleRefresh(150);
        }
      }
    };

    window.addEventListener('focus', handleWake);
    document.addEventListener('visibilitychange', handleWake);

    return () => {
      active = false;
      if (scheduledTimer !== null) {
        window.clearTimeout(scheduledTimer);
        scheduledTimer = null;
      }
      window.removeEventListener('focus', handleWake);
      document.removeEventListener('visibilitychange', handleWake);
      void supabase.removeChannel(channel);
    };
  }

  async fetchGlobalMovements(_locators: Locator[]): Promise<AuditMovementEntry[]> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canViewHistory,
      'Tu rol no tiene permisos para consultar la bitácora global.'
    );
    const raw = await callSupabaseRpc<unknown[]>('warehouse_movements_global', {
      p_token: token,
      p_limit: 500,
    });
    const rows = Array.isArray(raw) ? raw : [];
    return rows.map((row) => mapAuditMovementEntry(row));
  }

  async registerMovement(
    locatorId: string,
    input: CreateMovementInput
  ): Promise<{ locator: Locator; movement: LocatorMovement }> {
    const { user: actor, token } = await requireSessionAuth();
    const pedido = (input.pedido ?? '').trim().slice(0, 40);
    const observaciones = (input.observaciones ?? '').trim().slice(0, 200);
    const qty = Math.trunc(input.cantidad);

    if (input.tipo === 'descuento') {
      if (!pedido) {
        throw new Error('Ingresa el número de pedido.');
      }
      if (!Number.isInteger(qty) || qty < 1) {
        throw new Error('La cantidad a descontar debe ser mayor o igual a 1.');
      }
    } else {
      if (!getRolePermissions(actor.role).canAdjustStock) {
        throw new Error('Tu rol no tiene permisos para aplicar ajustes de saldo.');
      }
      if (observaciones.length < 3) {
        throw new Error('Describe el motivo del ajuste en observaciones (mínimo 3 caracteres).');
      }
    }

    const res = await callSupabaseRpc<{ locator?: unknown; movement?: unknown }>(
      'warehouse_movements_register',
      {
        p_token: token,
        p_locator_id: locatorId,
        p_tipo: input.tipo,
        p_cantidad: qty,
        p_ajuste_modo: input.tipo === 'ajuste' ? input.ajusteModo : null,
        p_pedido: pedido,
        p_observaciones: observaciones,
      }
    );

    if (!res || !res.locator || !res.movement) {
      throw new Error('Supabase no devolvió el movimiento actualizado.');
    }

    return {
      locator: mapSupabaseLocator(res.locator, false),
      movement: mapSupabaseMovement(res.movement, true),
    };
  }

  async getQrFabPosition(): Promise<QrFabPosition | null> {
    const { token } = await requireSessionAuth();
    try {
      const raw = await callSupabaseRpc<{ x?: unknown; y?: unknown } | null>(
        'warehouse_users_get_qr_fab_position',
        { p_token: token }
      );
      if (!raw || typeof raw !== 'object') return null;
      const x = Number(raw.x);
      const y = Number(raw.y);
      if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
      return {
        x: Math.max(0, Math.min(1, x)),
        y: Math.max(0, Math.min(1, y)),
      };
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Could not find the function') || msg.includes('PGRST202')) {
        return null;
      }
      throw err;
    }
  }

  async saveQrFabPosition(position: QrFabPosition): Promise<void> {
    const { token } = await requireSessionAuth();
    const x = Math.max(0, Math.min(1, Number(position.x.toFixed(4))));
    const y = Math.max(0, Math.min(1, Number(position.y.toFixed(4))));
    try {
      await callSupabaseRpc<unknown>('warehouse_users_save_qr_fab_position', {
        p_token: token,
        p_x: x,
        p_y: y,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Could not find the function') || msg.includes('PGRST202')) {
        return;
      }
      throw err;
    }
  }

  async checkHasResponsibilities(): Promise<boolean> {
    const { token } = await requireSessionAuth();
    try {
      const raw = await callSupabaseRpc<boolean>('warehouse_users_has_responsibilities', {
        p_token: token,
      });
      return Boolean(raw);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (msg.includes('Could not find the function') || msg.includes('PGRST202')) {
        return false;
      }
      return false;
    }
  }

  subscribeActivityEvents(
    onEvent: (event: WarehouseActivityEvent) => void
  ): () => void {
    let active = true;
    const seenIds = new Set<string>();
    const channelName = `activity-events-${Math.random().toString(36).slice(2, 9)}`;

    const channel = supabase
      .channel(channelName)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'warehouse_activity_events',
        },
        (payload) => {
          if (!active || !payload.new || typeof payload.new !== 'object') return;
          recordRealtimeUsageEvent(512);
          const mapped = mapSupabaseActivityEvent(payload.new);
          if (seenIds.has(mapped.id)) return;
          seenIds.add(mapped.id);
          if (seenIds.size > 120) {
            const first = seenIds.values().next().value;
            if (first !== undefined) seenIds.delete(first);
          }
          onEvent(mapped);
        }
      )
      .subscribe();

    return () => {
      active = false;
      void supabase.removeChannel(channel);
    };
  }

  async checkRelocateDestination(destUbicacion: string): Promise<DestinationLocatorCheck> {
    const { token } = await requireSessionAuth();
    const normalized = normalizeUbicacion(destUbicacion);
    if (!UBICACION_REGEX.test(normalized)) {
      throw new Error('Ingresa un localizador de destino válido (ej. A-01-1).');
    }

    const raw = await callSupabaseRpc<Record<string, unknown>>(
      'warehouse_locators_destination_check',
      {
        p_token: token,
        p_ubicacion: normalized,
      }
    );

    if (!raw || typeof raw !== 'object') {
      throw new Error('Supabase no devolvió el estado del localizador de destino.');
    }

    const rawSkus = Array.isArray(raw.skus) ? raw.skus : [];
    const skus: DestinationLocatorSkuSummary[] = rawSkus
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((item) => ({
        id: String(item.id ?? ''),
        sku: String(item.sku ?? ''),
        lote: String(item.lote ?? ''),
        talla: String(item.talla ?? ''),
        saldoActual: Number(item.saldo_actual ?? item.saldoActual ?? 0),
        responsableFijo: String(item.responsable_fijo ?? item.responsableFijo ?? ''),
      }));

    const totalSaldo = Number(
      raw.total_saldo ??
        raw.totalSaldo ??
        skus.reduce((acc, s) => acc + Math.max(0, s.saldoActual), 0)
    );
    const rawStatus = String(raw.status ?? '').trim();
    const status: DestinationLocatorStatus =
      rawStatus === 'has_stock' || rawStatus === 'zero_stock' || rawStatus === 'empty'
        ? rawStatus
        : totalSaldo > 0
          ? 'has_stock'
          : skus.length > 0
            ? 'zero_stock'
            : 'empty';

    const rawRack = String(raw.rack ?? '').trim().toUpperCase();
    const rack = isValidRackLetter(rawRack) ? rawRack : extractRackLetter(normalized);

    return {
      ubicacion: normalizeUbicacion(String(raw.ubicacion ?? normalized)),
      rack,
      status,
      totalSaldo,
      skus,
    };
  }

  async relocateProduct(input: RelocateProductInput): Promise<RelocateProductResult> {
    const { user, token } = await requireSessionAuth();
    const cleanSourceId = input.sourceId.trim();
    const normalizedDest = normalizeUbicacion(input.destUbicacion);
    const mode = input.mode === 'swap' ? 'swap' : 'move';

    if (!cleanSourceId) {
      throw new Error('Identificador de producto inválido.');
    }
    if (!UBICACION_REGEX.test(normalizedDest)) {
      throw new Error('Selecciona un localizador de destino válido (ej. A-01-1).');
    }
    if (user.role === 'picker' && mode === 'swap') {
      throw new Error('Solo los usuarios especiales pueden intercambiar ubicaciones con producto.');
    }

    const raw = await callSupabaseRpc<Record<string, unknown>>(
      'warehouse_locators_relocate',
      {
        p_token: token,
        p_source_id: cleanSourceId,
        p_dest_ubicacion: normalizedDest,
        p_mode: mode,
      }
    );

    if (!raw || typeof raw !== 'object' || !raw.moved_locator) {
      const movedFallback = raw && typeof raw === 'object' ? (raw.movedLocator as unknown) : null;
      if (!movedFallback) {
        throw new Error('Supabase no devolvió el localizador actualizado tras el movimiento.');
      }
    }

    const movedRaw = (raw.moved_locator ?? raw.movedLocator) as unknown;
    const swappedRaw = Array.isArray(raw.swapped_locators)
      ? raw.swapped_locators
      : Array.isArray(raw.swappedLocators)
        ? raw.swappedLocators
        : [];

    return {
      movedLocator: mapSupabaseLocator(movedRaw, false),
      swappedLocators: swappedRaw.map((item) => mapSupabaseLocator(item, false)),
      originUbicacion: normalizeUbicacion(
        String(raw.origin_ubicacion ?? raw.originUbicacion ?? '')
      ),
      destUbicacion: normalizeUbicacion(
        String(raw.dest_ubicacion ?? raw.destUbicacion ?? normalizedDest)
      ),
      mode: String(raw.mode ?? mode) === 'swap' ? 'swap' : 'move',
      alertTriggered: Boolean(raw.alert_triggered ?? raw.alertTriggered),
    };
  }

  async fetchRelocateHistory(limit = 200): Promise<WarehouseActivityEvent[]> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canViewHistory,
      'Solo los usuarios especiales pueden consultar el historial de reubicaciones.'
    );
    const safeLimit = Math.max(1, Math.min(500, Math.trunc(limit) || 200));

    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_relocate_events_list', {
        p_token: token,
        p_limit: safeLimit,
      });
    } catch (err) {
      if (isMissingRelocateHistoryRpcError(err)) {
        throw new Error(RELOCATE_HISTORY_SQL_MISSING_ERROR);
      }
      throw err;
    }

    const rows = Array.isArray(raw) ? raw : [];
    return rows
      .map((row) => mapSupabaseActivityEvent(row))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async fetchPendingRelocateAlerts(): Promise<WarehouseActivityEvent[]> {
    const { token } = await requireSessionAuth();
    try {
      const raw = await callSupabaseRpc<unknown[]>('warehouse_relocate_alerts_pending', {
        p_token: token,
      });
      const rows = Array.isArray(raw) ? raw : [];
      return rows.map((row) => mapSupabaseActivityEvent(row));
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('Could not find the function') ||
        msg.includes('PGRST202') ||
        msg.includes('Falta ejecutar el código SQL')
      ) {
        return [];
      }
      throw err;
    }
  }

  async acknowledgeRelocateAlert(eventId: string): Promise<void> {
    const cleanId = eventId.trim();
    if (!cleanId) return;
    const { token } = await requireSessionAuth();
    try {
      await callSupabaseRpc<unknown>('warehouse_relocate_alerts_ack', {
        p_token: token,
        p_event_id: cleanId,
      });
    } catch (err) {
      if (isMissingActivityNotificationsRpcError(err)) {
        return;
      }
      throw err;
    }
  }

  async fetchRecentActivityEvents(limit = 10): Promise<WarehouseActivityEvent[]> {
    const { token } = await requireSessionAuth();
    const safeLimit = Math.max(1, Math.min(60, Math.trunc(limit) || 10));

    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_activity_events_recent', {
        p_token: token,
        p_limit: safeLimit,
      });
    } catch (err) {
      if (isMissingActivityNotificationsRpcError(err)) {
        throw new Error(ACTIVITY_NOTIFICATIONS_SQL_MISSING_ERROR);
      }
      throw err;
    }

    const rows = Array.isArray(raw) ? raw : [];
    return rows
      .map((row) => mapSupabaseActivityEvent(row))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async fetchNotifications(limit = 40): Promise<WarehouseNotificationItem[]> {
    const { token } = await requireSessionAuth();
    const safeLimit = Math.max(1, Math.min(100, Math.trunc(limit) || 40));

    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_notifications_list', {
        p_token: token,
        p_limit: safeLimit,
      });
    } catch (err) {
      if (isMissingActivityNotificationsRpcError(err)) {
        throw new Error(ACTIVITY_NOTIFICATIONS_SQL_MISSING_ERROR);
      }
      throw err;
    }

    const rows = Array.isArray(raw) ? raw : [];
    return rows.map((rowInput) => {
      const row = (rowInput ?? {}) as Record<string, unknown>;
      const base = mapSupabaseActivityEvent(rowInput);
      return {
        ...base,
        isRead: Boolean(row.is_read ?? row.isRead ?? false),
        isAcknowledged: Boolean(row.is_acknowledged ?? row.isAcknowledged ?? false),
        isPersonal: Boolean(row.is_personal ?? row.isPersonal ?? false),
      };
    });
  }

  async markNotificationsRead(eventIds?: string[]): Promise<number> {
    const { token } = await requireSessionAuth();
    const cleaned = Array.isArray(eventIds)
      ? eventIds.map((id) => id.trim()).filter(Boolean)
      : null;

    try {
      const count = await callSupabaseRpc<number>('warehouse_notifications_mark_read', {
        p_token: token,
        p_event_ids: cleaned && cleaned.length > 0 ? cleaned : null,
      });
      return Number(count ?? 0) || 0;
    } catch (err) {
      if (isMissingActivityNotificationsRpcError(err)) {
        return 0;
      }
      throw err;
    }
  }

  async searchProductsForPicker(query: string): Promise<PickerProductSearchResult[]> {
    const cleaned = query.trim().slice(0, 80);
    if (cleaned.length < 2) {
      return [];
    }

    const { token } = await requireSessionAuth();
    const raw = await callSupabaseRpc<unknown[]>('warehouse_locators_search', {
      p_token: token,
      p_query: cleaned,
    });

    const rows = Array.isArray(raw) ? raw : [];
    return rows
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((row) => {
        const ubicacion = normalizeUbicacion(String(row.ubicacion ?? ''));
        const rawRack = String(row.rack ?? '').trim().toUpperCase();
        const rack = isValidRackLetter(rawRack) ? rawRack : extractRackLetter(ubicacion);
        return {
          id: String(row.id ?? ''),
          ubicacion,
          rack,
          sku: String(row.sku ?? ''),
          lote: String(row.lote ?? ''),
          caducidad: String(row.caducidad ?? ''),
          talla: String(row.talla ?? ''),
          saldoActual: Number(row.saldo_actual ?? row.saldoActual ?? 0),
          responsableFijo: String(row.responsable_fijo ?? row.responsableFijo ?? ''),
          descripcion: String(row.descripcion ?? ''),
        };
      })
      .filter((item) => item.id && item.sku);
  }

  async executeZeroStockAction(
    locatorId: string,
    input: ZeroStockActionInput
  ): Promise<ZeroStockActionResult> {
    const { token } = await requireSessionAuth();
    const cleanId = locatorId.trim();
    if (!cleanId) {
      throw new Error('Identificador de localizador inválido.');
    }

    const action = input.action;
    const cleanMotivo = (input.motivo ?? '').trim().slice(0, 200);
    const cleanLote = (input.lote ?? '').trim().slice(0, 40);
    const cleanCaducidad = normalizeCaducidadMonthYear((input.caducidad ?? '').trim()).slice(0, 10);
    const cleanTalla = (input.talla ?? '').trim().slice(0, 20);
    const cleanDescripcion = (input.descripcion ?? '').trim().slice(0, 200);
    const cleanSku = (input.sku ?? '').trim().toUpperCase().replace(/\s+/g, '').slice(0, 40);

    let cleanCantidad = 0;
    if (action === 'restock_same_sku' || action === 'replace_sku') {
      cleanCantidad = Math.trunc(Number(input.cantidad ?? 0));
      if (!Number.isInteger(cleanCantidad) || cleanCantidad < 1) {
        throw new Error('Ingresa una cantidad válida mayor o igual a 1.');
      }
    }
    if (action === 'replace_sku' && cleanSku.length < 2) {
      throw new Error('Ingresa la nueva clave (SKU).');
    }

    let res: { locator?: unknown; movement?: unknown; action?: unknown };
    try {
      res = await callSupabaseRpc<{ locator?: unknown; movement?: unknown; action?: unknown }>(
        'warehouse_locator_zero_stock_action',
        {
          p_token: token,
          p_locator_id: cleanId,
          p_action: action,
          p_cantidad: action === 'clear_empty' ? 0 : cleanCantidad,
          p_new_sku: action === 'replace_sku' ? cleanSku : null,
          p_descripcion: action === 'replace_sku' ? cleanDescripcion : null,
          p_lote: action === 'clear_empty' ? null : cleanLote,
          p_caducidad: action === 'clear_empty' ? null : cleanCaducidad,
          p_talla: action === 'clear_empty' ? null : cleanTalla,
          p_motivo: cleanMotivo,
        }
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('Could not find the function') ||
        msg.includes('PGRST202') ||
        msg.includes('warehouse_locator_zero_stock_action')
      ) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL para resurtido, vaciado y cambio de clave (warehouse_locator_zero_stock_action).'
        );
      }
      throw err;
    }

    if (!res || !res.locator) {
      throw new Error('Supabase no devolvió el localizador actualizado.');
    }

    return {
      locator: mapSupabaseLocator(res.locator, false),
      action,
      movement: res.movement ? mapSupabaseMovement(res.movement, true) : null,
    };
  }

  async fetchSkuChangeHistory(): Promise<SkuChangeHistoryEntry[]> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canViewHistory,
      'Solo los usuarios especiales pueden consultar el historial de cambios de clave.'
    );

    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_sku_changes_list', {
        p_token: token,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (
        msg.includes('Could not find the function') ||
        msg.includes('PGRST202') ||
        msg.includes('warehouse_sku_changes_list')
      ) {
        throw new Error(
          'Falta ejecutar en Supabase el SQL para el historial de cambios de clave (warehouse_sku_changes_list).'
        );
      }
      throw err;
    }

    const rows = Array.isArray(raw) ? raw : [];
    return rows
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((row) => {
        const ubicacion = normalizeUbicacion(String(row.ubicacion ?? ''));
        const rawRack = String(row.rack ?? '').trim().toUpperCase();
        const rack = isValidRackLetter(rawRack) ? rawRack : extractRackLetter(ubicacion);
        const rawAction = String(row.action ?? row.accion ?? 'replace_sku').trim();
        const action: ZeroStockActionType =
          rawAction === 'restock_same_sku' || rawAction === 'clear_empty' || rawAction === 'replace_sku'
            ? rawAction
            : 'replace_sku';
        const rawSource = String(row.source ?? row.origen ?? 'agotado').trim();
        const source: SkuChangeSource = rawSource === 'edicion' ? 'edicion' : 'agotado';

        return {
          id: String(row.id ?? ''),
          locatorId: String(row.locator_id ?? row.locatorId ?? ''),
          ubicacion,
          rack,
          action,
          source,
          previousSku: String(row.previous_sku ?? row.previousSku ?? ''),
          newSku: String(row.new_sku ?? row.newSku ?? ''),
          previousDescripcion: String(
            row.previous_descripcion ?? row.previousDescripcion ?? ''
          ),
          newDescripcion: String(row.new_descripcion ?? row.newDescripcion ?? ''),
          previousLote: String(row.previous_lote ?? row.previousLote ?? ''),
          newLote: String(row.new_lote ?? row.newLote ?? ''),
          previousCaducidad: String(row.previous_caducidad ?? row.previousCaducidad ?? ''),
          newCaducidad: String(row.new_caducidad ?? row.newCaducidad ?? ''),
          previousTalla: String(row.previous_talla ?? row.previousTalla ?? ''),
          newTalla: String(row.new_talla ?? row.newTalla ?? ''),
          previousCantidad: Number(row.previous_cantidad ?? row.previousCantidad ?? 0),
          newCantidad: Number(row.new_cantidad ?? row.newCantidad ?? 0),
          motivo: String(row.motivo ?? ''),
          actorUid: String(row.actor_uid ?? row.actorUid ?? ''),
          actorName: String(row.actor_name ?? row.actorName ?? 'Sin identificar'),
          actorRole: String(row.actor_role ?? row.actorRole ?? ''),
          createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
        };
      })
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());
  }

  async fetchSupabaseUsageMetrics(): Promise<SupabaseUsageMetrics> {
    const { token } = await requireAuthorizedAuth(
      (r) => r === 'admin',
      'Solo el administrador puede consultar el consumo de Supabase.'
    );

    await flushUsageBuffer(false).catch(() => undefined);

    const raw = await callSupabaseRpc<Record<string, unknown>>('warehouse_usage_metrics_get', {
      p_token: token,
    });

    if (!raw || typeof raw !== 'object') {
      throw new Error('Supabase no devolvió las métricas de consumo.');
    }

    return {
      monthKey: String(raw.month_key ?? raw.monthKey ?? ''),
      dbSizeBytes: Number(raw.db_size_bytes ?? raw.dbSizeBytes ?? 0),
      dbLimitBytes: Number(raw.db_limit_bytes ?? raw.dbLimitBytes ?? 524288000),
      rpcRequests: Number(raw.rpc_requests ?? raw.rpcRequests ?? 0),
      readRequests: Number(raw.read_requests ?? raw.readRequests ?? 0),
      writeRequests: Number(raw.write_requests ?? raw.writeRequests ?? 0),
      estimatedEgressBytes: Number(raw.estimated_egress_bytes ?? raw.estimatedEgressBytes ?? 0),
      egressLimitBytes: Number(raw.egress_limit_bytes ?? raw.egressLimitBytes ?? 5368709120),
      realtimeEvents: Number(raw.realtime_events ?? raw.realtimeEvents ?? 0),
      realtimeLimitEvents: Number(raw.realtime_limit_events ?? raw.realtimeLimitEvents ?? 2000000),
      monthlyMovements: Number(raw.monthly_movements ?? raw.monthlyMovements ?? 0),
      monthlyActivityEvents: Number(
        raw.monthly_activity_events ?? raw.monthlyActivityEvents ?? 0
      ),
      monthlySessions: Number(raw.monthly_sessions ?? raw.monthlySessions ?? 0),
      totalLocators: Number(raw.total_locators ?? raw.totalLocators ?? 0),
      totalUsers: Number(raw.total_users ?? raw.totalUsers ?? 0),
      pgTableReads: Number(raw.pg_table_reads ?? raw.pgTableReads ?? 0),
      pgTableWrites: Number(raw.pg_table_writes ?? raw.pgTableWrites ?? 0),
      pgStatsResetAt: (raw.pg_stats_reset_at ?? raw.pgStatsResetAt ?? null) as string | null,
      usageUpdatedAt: (raw.usage_updated_at ?? raw.usageUpdatedAt ?? null) as string | null,
      collectedAt: String(raw.collected_at ?? raw.collectedAt ?? new Date().toISOString()),
    };
  }

  async fetchSkuCatalog(): Promise<SkuCatalogEntry[]> {
    const { token } = await requireSessionAuth();
    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_sku_catalog_list', {
        p_token: token,
      });
    } catch (err) {
      if (isMissingSkuCatalogRpcError(err)) {
        throw new Error(SKU_CATALOG_SQL_MISSING_ERROR);
      }
      throw err;
    }
    if (!Array.isArray(raw)) return [];
    const items: SkuCatalogEntry[] = [];
    for (const rowInput of raw) {
      const row = (rowInput ?? {}) as Record<string, unknown>;
      const sku = normalizeSku(String(row.sku ?? '')).replace(/\s+/g, '');
      const descripcion = String(row.descripcion ?? '').trim().slice(0, BLUEPRINT_LIMITS.DESCRIPCION_MAX);
      if (sku && descripcion) {
        items.push({ sku, descripcion });
      }
    }
    return items;
  }

  async upsertSkuCatalogBulk(
    entries: SkuCatalogEntry[],
    mode: 'merge' | 'replace'
  ): Promise<SkuCatalogUpsertResult> {
    const { token } = await requireAuthorizedAuth(
      (r) => {
        const perms = getRolePermissions(r);
        return perms.canCreateLocators || perms.canEditLocators;
      },
      'Tu rol no tiene permisos para editar la plantilla de descripciones SKU.'
    );

    const cleanEntries = entries
      .map((entry) => ({
        sku: normalizeSku(entry.sku).replace(/\s+/g, '').slice(0, BLUEPRINT_LIMITS.SKU_MAX),
        descripcion: entry.descripcion
          .replace(/[\r\n\t]+/g, ' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, BLUEPRINT_LIMITS.DESCRIPCION_MAX),
      }))
      .filter((entry) => entry.sku.length >= BLUEPRINT_LIMITS.SKU_MIN && entry.descripcion.length > 0);

    if (cleanEntries.length === 0) {
      throw new Error('No hay SKUs válidos para guardar.');
    }

    let raw: Record<string, unknown>;
    try {
      raw = await callSupabaseRpc<Record<string, unknown>>('warehouse_sku_catalog_upsert_bulk', {
        p_token: token,
        p_entries: cleanEntries,
        p_mode: mode,
      });
    } catch (err) {
      if (isMissingSkuCatalogRpcError(err)) {
        throw new Error(SKU_CATALOG_SQL_MISSING_ERROR);
      }
      throw err;
    }

    return {
      total: Number(raw?.total ?? cleanEntries.length),
      added: Number(raw?.added ?? 0),
      updated: Number(raw?.updated ?? 0),
    };
  }

  async deleteSkuCatalogEntry(sku: string): Promise<void> {
    const { token } = await requireAuthorizedAuth(
      (r) => {
        const perms = getRolePermissions(r);
        return perms.canCreateLocators || perms.canEditLocators;
      },
      'Tu rol no tiene permisos para eliminar SKUs de la plantilla.'
    );

    const cleanSku = normalizeSku(sku).replace(/\s+/g, '').slice(0, BLUEPRINT_LIMITS.SKU_MAX);
    if (!cleanSku) {
      throw new Error('SKU inválido.');
    }

    try {
      await callSupabaseRpc<unknown>('warehouse_sku_catalog_delete', {
        p_token: token,
        p_sku: cleanSku,
      });
    } catch (err) {
      if (isMissingSkuCatalogRpcError(err)) {
        throw new Error(SKU_CATALOG_SQL_MISSING_ERROR);
      }
      throw err;
    }
  }

  async clearSkuCatalog(): Promise<void> {
    const { token } = await requireAuthorizedAuth(
      (r) => {
        const perms = getRolePermissions(r);
        return perms.canCreateLocators || perms.canEditLocators;
      },
      'Tu rol no tiene permisos para vaciar la plantilla.'
    );

    try {
      await callSupabaseRpc<unknown>('warehouse_sku_catalog_clear', {
        p_token: token,
      });
    } catch (err) {
      if (isMissingSkuCatalogRpcError(err)) {
        throw new Error(SKU_CATALOG_SQL_MISSING_ERROR);
      }
      throw err;
    }
  }

  async fetchErrorLogs(
    status: AppErrorLogStatus | 'all' = 'all',
    limit = 100
  ): Promise<AppErrorLogEntry[]> {
    const { token } = await requireAuthorizedAuth(
      (r) => r === 'admin',
      'Solo el administrador puede consultar el registro de errores.'
    );
    const safeLimit = Math.max(1, Math.min(300, Math.trunc(limit) || 100));

    let raw: unknown[];
    try {
      raw = await callSupabaseRpc<unknown[]>('warehouse_error_logs_list', {
        p_token: token,
        p_status: status,
        p_limit: safeLimit,
      });
    } catch (err) {
      if (isMissingErrorLogsRpcError(err)) {
        throw new Error(ERROR_LOGS_SQL_MISSING_ERROR);
      }
      throw err;
    }

    if (!Array.isArray(raw)) return [];
    return raw
      .filter((item): item is Record<string, unknown> => Boolean(item && typeof item === 'object'))
      .map((row) => {
        const rawSource = String(row.source ?? 'rpc').trim();
        const source: AppErrorLogSource =
          rawSource === 'ui' || rawSource === 'window' || rawSource === 'action'
            ? rawSource
            : 'rpc';
        const rawStatus = String(row.status ?? 'pending').trim();
        const entryStatus: AppErrorLogStatus = rawStatus === 'resolved' ? 'resolved' : 'pending';
        const rawEnv = String(row.runtime_env ?? row.runtimeEnv ?? 'browser').trim();
        const runtimeEnv: 'apk' | 'browser' = rawEnv === 'apk' ? 'apk' : 'browser';
        const rawCtx = row.context_json ?? row.contextJson;
        const contextJson =
          rawCtx && typeof rawCtx === 'object' && !Array.isArray(rawCtx)
            ? (rawCtx as Record<string, unknown>)
            : {};

        return {
          id: String(row.id ?? ''),
          errorCode: String(row.error_code ?? row.errorCode ?? 'ERR-0000'),
          pgCode: String(row.pg_code ?? row.pgCode ?? ''),
          source,
          rpcName: String(row.rpc_name ?? row.rpcName ?? ''),
          locatorRef: String(row.locator_ref ?? row.locatorRef ?? ''),
          userMessage: String(row.user_message ?? row.userMessage ?? ''),
          technicalMessage: String(row.technical_message ?? row.technicalMessage ?? ''),
          contextJson,
          actorUid: String(row.actor_uid ?? row.actorUid ?? ''),
          actorUsername: String(row.actor_username ?? row.actorUsername ?? ''),
          actorName: String(row.actor_name ?? row.actorName ?? 'Sin sesión'),
          actorRole: String(row.actor_role ?? row.actorRole ?? ''),
          runtimeEnv,
          appVersion: String(row.app_version ?? row.appVersion ?? 'v1.9'),
          status: entryStatus,
          resolvedAt: (row.resolved_at ?? row.resolvedAt ?? null) as string | null,
          resolvedBy: String(row.resolved_by ?? row.resolvedBy ?? ''),
          createdAt: String(row.created_at ?? row.createdAt ?? new Date().toISOString()),
        };
      });
  }

  async resolveErrorLog(id: string, resolved: boolean): Promise<void> {
    const { token } = await requireAuthorizedAuth(
      (r) => r === 'admin',
      'Solo el administrador puede actualizar el estado de errores.'
    );
    try {
      await callSupabaseRpc<unknown>('warehouse_error_logs_resolve', {
        p_token: token,
        p_id: id,
        p_resolved: resolved,
      });
    } catch (err) {
      if (isMissingErrorLogsRpcError(err)) {
        throw new Error(ERROR_LOGS_SQL_MISSING_ERROR);
      }
      throw err;
    }
  }

  async clearResolvedErrorLogs(): Promise<number> {
    const { token } = await requireAuthorizedAuth(
      (r) => r === 'admin',
      'Solo el administrador puede limpiar errores resueltos.'
    );
    try {
      const raw = await callSupabaseRpc<{ deletedCount?: unknown }>(
        'warehouse_error_logs_clear_resolved',
        { p_token: token }
      );
      return Number(raw?.deletedCount ?? 0);
    } catch (err) {
      if (isMissingErrorLogsRpcError(err)) {
        throw new Error(ERROR_LOGS_SQL_MISSING_ERROR);
      }
      throw err;
    }
  }
}

export const warehouseRepository: IWarehouseRepository = new SupabaseWarehouseAdapter();
