import {
  clearSessionToken,
  getStoredSessionToken,
  saveSessionToken,
} from '../lib/sessionStore';
import { callSupabaseRpc, supabase } from '../lib/supabase';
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
  UserRole,
} from '../types/warehouse';
import { getRolePermissions } from '../utils/roles';
import {
  compareUbicaciones,
  normalizeUbicacion,
  sanitizeLocatorPayload,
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
  return {
    id,
    ubicacion: String(row.ubicacion ?? ''),
    rack: 'A',
    sku: String(row.sku ?? ''),
    lote: String(row.lote ?? ''),
    caducidad: String(row.caducidad ?? ''),
    talla: String(row.talla ?? ''),
    cantidadInicial: Number(row.cantidadInicial ?? row.cantidad_inicial ?? 0),
    saldoActual: Number(row.saldoActual ?? row.saldo_actual ?? 0),
    responsableFijo: String(row.responsableFijo ?? row.responsable_fijo ?? ''),
    descripcion: String(row.descripcion ?? ''),
    qrPath: String(row.qrPath ?? row.qr_path ?? `/?localizador=${id}`),
    movimientosCount: Number(row.movimientosCount ?? row.movimientos_count ?? 0),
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
  const token = await getStoredSessionToken();
  if (token) {
    try {
      const verified = await verifySessionToken(token);
      if (!verified) {
        activeSessionUser = null;
        await clearSessionToken();
        throw new Error('Tu sesión expiró o fue cerrada. Inicia sesión de nuevo.');
      }
      activeSessionUser = verified;
      return verified;
    } catch (err) {
      if (!isMissingSessionRpcError(err)) {
        throw err;
      }
    }
  }

  if (!activeSessionUser) {
    throw new Error('Sesión no iniciada o expirada.');
  }

  const raw = await callSupabaseRpc<unknown>('warehouse_users_get', {
    p_uid: activeSessionUser.uid,
  });

  if (!raw || (Array.isArray(raw) && raw.length === 0)) {
    activeSessionUser = null;
    throw new Error('Tu sesión ya no es válida. Inicia sesión de nuevo.');
  }

  const fresh = mapSupabaseUser(raw);
  if (!fresh.active) {
    activeSessionUser = null;
    throw new Error('Tu cuenta está desactivada. Contacta al Supervisor.');
  }

  activeSessionUser = fresh;
  return fresh;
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

export class SupabaseWarehouseAdapter implements IWarehouseRepository {
  async getSessionStatus(): Promise<SessionStatus> {
    const token = await getStoredSessionToken();
    if (token) {
      try {
        const verified = await verifySessionToken(token);
        if (verified) {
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

    const user = mapSupabaseUser(sessionRes?.user);
    if (!user.active) {
      throw new Error('Tu cuenta está desactivada. Contacta al Supervisor.');
    }

    if (typeof sessionRes?.token === 'string' && sessionRes.token.length > 0) {
      await saveSessionToken(sessionRes.token);
    }

    activeSessionUser = user;
    return user;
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
    const { user: actor } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canManageUsers,
      'Tu rol no tiene permisos para administrar usuarios.'
    );
    const raw = await callSupabaseRpc<unknown[]>('warehouse_users_list', {
      p_actor_uid: actor.uid,
    });

    const rows = Array.isArray(raw) ? raw : [];
    const users = rows.map((row) => mapSupabaseUser(row));
    users.sort((a, b) => a.displayName.localeCompare(b.displayName, 'es'));
    return users;
  }

  async createUser(input: CreateUserInput): Promise<UserProfile> {
    const { user: actor } = await requireAuthorizedAuth(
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

    const raw = await callSupabaseRpc<unknown>('warehouse_users_create', {
      p_actor_uid: actor.uid,
      p_username: cleanUsername,
      p_password: password,
      p_display_name: cleanName,
      p_role: input.role,
    });

    return mapSupabaseUser(raw);
  }

  async updateUser(targetUid: string, input: UpdateUserInput): Promise<UserProfile> {
    const { user: actor } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canManageUsers,
      'Tu rol no tiene permisos para editar cuentas de usuario.'
    );
    const perms = getRolePermissions(actor.role);
    if (input.role && !perms.assignableRoles.includes(input.role)) {
      throw new Error('Tu rol no puede asignar el perfil seleccionado.');
    }

    const raw = await callSupabaseRpc<unknown>('warehouse_users_update', {
      p_actor_uid: actor.uid,
      p_target_uid: targetUid,
      p_role: input.role ?? null,
      p_display_name:
        input.displayName !== undefined ? input.displayName.trim().slice(0, 80) : null,
      p_active: input.active !== undefined ? input.active : null,
    });

    const updated = mapSupabaseUser(raw);
    if (activeSessionUser && updated.uid === activeSessionUser.uid) {
      activeSessionUser = updated;
    }
    return updated;
  }

  async fetchRackALocators(): Promise<Locator[]> {
    const { token } = await requireSessionAuth();
    const raw = await callSupabaseRpc<unknown[]>('warehouse_locators_list', {
      p_token: token,
    });
    const rows = Array.isArray(raw) ? raw : [];
    const items = rows.map((row) => mapSupabaseLocator(row, false));
    items.sort((a, b) => compareUbicaciones(a.ubicacion, b.ubicacion));
    return items;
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
          if (active) refresh();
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

  async checkUbicacionAvailable(ubicacion: string, excludeId?: string): Promise<boolean> {
    const normalized = normalizeUbicacion(ubicacion);
    if (!UBICACION_REGEX.test(normalized)) return false;

    const available = await callSupabaseRpc<boolean>('warehouse_locators_check_available', {
      p_ubicacion: normalized,
      p_exclude_id: excludeId ?? null,
    });
    return Boolean(available);
  }

  async createLocator(input: CreateLocatorInput): Promise<Locator> {
    const { token } = await requireAuthorizedAuth(
      (r) => getRolePermissions(r).canEditLocators,
      'Tu rol no tiene permisos para crear localizadores.'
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
      'Solo Admin, Gerente o Supervisor pueden eliminar localizadores.'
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
    publicMode: boolean
  ): Promise<MarbeteData> {
    let token: string | null = null;
    if (!publicMode) {
      const session = await requireSessionAuth();
      token = session.token;
    }

    const raw = await callSupabaseRpc<{ locator?: unknown; movements?: unknown[] }>(
      'warehouse_marbete_get',
      {
        p_token: token,
        p_locator_ref: locatorRef.trim(),
      }
    );

    if (!raw || !raw.locator) {
      throw new Error('Localizador no encontrado.');
    }

    const locator = mapSupabaseLocator(raw.locator, publicMode);
    const rawMovements = Array.isArray(raw.movements) ? raw.movements : [];
    const movements = rawMovements
      .map((m) => mapSupabaseMovement(m, !publicMode))
      .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

    return { locator, movements };
  }

  async fetchPublicMarbete(locatorId: string): Promise<MarbeteData> {
    return this.loadMarbeteFromSupabase(locatorId, true);
  }

  async fetchMarbete(locatorId: string): Promise<MarbeteData> {
    return this.loadMarbeteFromSupabase(locatorId, false);
  }

  subscribeMarbete(
    locatorId: string,
    publicMode: boolean,
    onData: (data: MarbeteData) => void,
    onError?: (err: Error) => void
  ): () => void {
    let active = true;
    let resolvedDocId: string | null = null;

    const refresh = () => {
      void this.loadMarbeteFromSupabase(locatorId, publicMode)
        .then((data) => {
          if (!active) return;
          resolvedDocId = data.locator.id;
          onData(data);
        })
        .catch((err) => {
          if (active) {
            onError?.(err instanceof Error ? err : new Error(String(err)));
          }
        });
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
          const changedId = String(
            (payload.new as { id?: string } | null)?.id ??
              (payload.old as { id?: string } | null)?.id ??
              ''
          );
          if (!resolvedDocId || !changedId || changedId === resolvedDocId) {
            refresh();
          }
        }
      )
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'warehouse_movements',
        },
        (payload) => {
          if (!active) return;
          const changedLocId = String(
            (payload.new as { locator_id?: string } | null)?.locator_id ?? ''
          );
          if (!resolvedDocId || !changedLocId || changedLocId === resolvedDocId) {
            refresh();
          }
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
}

export const warehouseRepository: IWarehouseRepository = new SupabaseWarehouseAdapter();
