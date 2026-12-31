import { createClient } from '@supabase/supabase-js';
import supabaseConfig from '../../supabase-config.json';
import {
  looksLikeInternalDbError,
  reportAppError,
} from '../utils/errorReporter';

const SUPABASE_BASE_URL = supabaseConfig.url.replace(/\/+$/, '');
const SUPABASE_ANON_KEY = supabaseConfig.anonKey;

export const supabase = createClient(SUPABASE_BASE_URL, SUPABASE_ANON_KEY, {
  auth: {
    persistSession: false,
    autoRefreshToken: false,
    detectSessionInUrl: false,
  },
});

const USAGE_BUFFER_KEY = 'marbete_rpc_usage_buffer_v1';
const FLUSH_THRESHOLD = 20;
const RPC_TIMEOUT_MS = 15_000;
const USAGE_FLUSH_TIMEOUT_MS = 8_000;
const MAX_USAGE_CALLS = 500;
const MAX_USAGE_EGRESS_BYTES = 52_428_800;

interface UsageBuffer {
  rpcCalls: number;
  readCalls: number;
  writeCalls: number;
  egressBytes: number;
  realtimeEvents: number;
}

const EMPTY_USAGE_BUFFER: UsageBuffer = {
  rpcCalls: 0,
  readCalls: 0,
  writeCalls: 0,
  egressBytes: 0,
  realtimeEvents: 0,
};

function clampUsageBuffer(buf: Partial<UsageBuffer>): UsageBuffer {
  return {
    rpcCalls: Math.min(MAX_USAGE_CALLS, Math.max(0, Math.trunc(Number(buf.rpcCalls) || 0))),
    readCalls: Math.min(MAX_USAGE_CALLS, Math.max(0, Math.trunc(Number(buf.readCalls) || 0))),
    writeCalls: Math.min(MAX_USAGE_CALLS, Math.max(0, Math.trunc(Number(buf.writeCalls) || 0))),
    egressBytes: Math.min(
      MAX_USAGE_EGRESS_BYTES,
      Math.max(0, Math.trunc(Number(buf.egressBytes) || 0))
    ),
    realtimeEvents: Math.min(
      MAX_USAGE_CALLS,
      Math.max(0, Math.trunc(Number(buf.realtimeEvents) || 0))
    ),
  };
}

let usageTrackingDisabled = false;
let flushInFlight: Promise<void> | null = null;
let visibilityHookAttached = false;

function readUsageBuffer(): UsageBuffer {
  if (typeof window === 'undefined') {
    return { ...EMPTY_USAGE_BUFFER };
  }
  try {
    const raw = window.localStorage.getItem(USAGE_BUFFER_KEY);
    if (!raw) {
      return { ...EMPTY_USAGE_BUFFER };
    }
    const parsed = JSON.parse(raw) as Partial<UsageBuffer>;
    return clampUsageBuffer(parsed);
  } catch {
    return { ...EMPTY_USAGE_BUFFER };
  }
}

function writeUsageBuffer(buf: UsageBuffer): void {
  if (typeof window === 'undefined') return;
  try {
    const clamped = clampUsageBuffer(buf);
    const total = clamped.rpcCalls + clamped.realtimeEvents;
    if (total === 0 && clamped.egressBytes === 0) {
      window.localStorage.removeItem(USAGE_BUFFER_KEY);
    } else {
      window.localStorage.setItem(USAGE_BUFFER_KEY, JSON.stringify(clamped));
    }
  } catch {
    // ignore storage errors
  }
}

function isReadRpc(fnName: string): boolean {
  return /(_get|_list|_list_pickers|_verify|_summary|_available|_responsibilities|_global|_public_get|_qr_fab_position|_destination_check|_alerts_pending|_search)$/.test(
    fnName
  );
}

function ensureVisibilityFlushHook(): void {
  if (visibilityHookAttached || typeof document === 'undefined') return;
  visibilityHookAttached = true;
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') {
      void flushUsageBuffer(true);
    }
  });
}

function restoreUsageBuffer(current: UsageBuffer): void {
  const latest = readUsageBuffer();
  writeUsageBuffer(
    clampUsageBuffer({
      rpcCalls: latest.rpcCalls + current.rpcCalls,
      readCalls: latest.readCalls + current.readCalls,
      writeCalls: latest.writeCalls + current.writeCalls,
      egressBytes: latest.egressBytes + current.egressBytes,
      realtimeEvents: latest.realtimeEvents + current.realtimeEvents,
    })
  );
}

export async function flushUsageBuffer(keepalive = false): Promise<void> {
  if (usageTrackingDisabled || typeof window === 'undefined') return;
  if (flushInFlight) return flushInFlight;

  const current = readUsageBuffer();
  if (current.rpcCalls === 0 && current.realtimeEvents === 0 && current.egressBytes === 0) {
    return;
  }

  writeUsageBuffer({ ...EMPTY_USAGE_BUFFER });

  const endpoint = `${SUPABASE_BASE_URL}/rest/v1/rpc/warehouse_usage_track_batch`;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), USAGE_FLUSH_TIMEOUT_MS);

  const run = fetch(endpoint, {
    method: 'POST',
    keepalive,
    signal: controller.signal,
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({
      p_rpc_calls: Math.min(MAX_USAGE_CALLS, current.rpcCalls),
      p_read_calls: Math.min(MAX_USAGE_CALLS, current.readCalls),
      p_write_calls: Math.min(MAX_USAGE_CALLS, current.writeCalls),
      p_egress_bytes: Math.min(MAX_USAGE_EGRESS_BYTES, current.egressBytes),
      p_realtime_events: Math.min(MAX_USAGE_CALLS, current.realtimeEvents),
    }),
  })
    .then(async (res) => {
      if (!res.ok) {
        if (res.status === 404) {
          usageTrackingDisabled = true;
          return;
        }
        const errText = await res.text().catch(() => '');
        if (errText.includes('PGRST202') || errText.includes('Could not find the function')) {
          usageTrackingDisabled = true;
          return;
        }
        restoreUsageBuffer(current);
      }
    })
    .catch(() => {
      restoreUsageBuffer(current);
    })
    .finally(() => {
      window.clearTimeout(timeoutId);
      flushInFlight = null;
    });

  flushInFlight = run;
  return run;
}

function recordRpcUsage(fnName: string, responseBytes: number): void {
  if (
    usageTrackingDisabled ||
    fnName === 'warehouse_usage_metrics_get' ||
    fnName === 'warehouse_usage_track_batch'
  ) {
    return;
  }
  ensureVisibilityFlushHook();
  const buf = readUsageBuffer();
  buf.rpcCalls += 1;
  if (isReadRpc(fnName)) {
    buf.readCalls += 1;
  } else {
    buf.writeCalls += 1;
  }
  buf.egressBytes += Math.max(256, Math.trunc(responseBytes));
  writeUsageBuffer(buf);

  if (buf.rpcCalls + buf.realtimeEvents >= FLUSH_THRESHOLD) {
    void flushUsageBuffer(false);
  }
}

export function recordRealtimeUsageEvent(estimatedBytes = 512): void {
  if (usageTrackingDisabled) return;
  ensureVisibilityFlushHook();
  const buf = readUsageBuffer();
  buf.realtimeEvents += 1;
  buf.egressBytes += Math.max(128, Math.trunc(estimatedBytes));
  writeUsageBuffer(buf);

  if (buf.rpcCalls + buf.realtimeEvents >= FLUSH_THRESHOLD) {
    void flushUsageBuffer(false);
  }
}

interface SupabaseErrorBody {
  message?: string;
  details?: string;
  hint?: string;
  code?: string;
}

export async function callSupabaseRpc<T>(
  fnName: string,
  params: Record<string, unknown>
): Promise<T> {
  const endpoint = `${SUPABASE_BASE_URL}/rest/v1/rpc/${encodeURIComponent(fnName)}`;
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), RPC_TIMEOUT_MS);

  const extractLocatorRef = (): string => {
    const candidate =
      params.p_locator_id ??
      params.p_locator_ref ??
      params.p_source_id ??
      params.p_ubicacion ??
      params.p_dest_ubicacion ??
      params.p_id ??
      '';
    return typeof candidate === 'string' ? candidate.trim().slice(0, 64) : '';
  };

  let response: Response;
  let rawText: string;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(params),
    });
    rawText = await response.text();
  } catch (err) {
    const isTimeout = err instanceof Error && err.name === 'AbortError';
    const userMsg = isTimeout
      ? 'Tiempo de espera agotado al conectar con Supabase. Verifica tu red e intenta de nuevo.'
      : 'Sin conexión con Supabase. Verifica tu red e intenta de nuevo.';
    const reported = reportAppError({
      source: 'rpc',
      pgCode: isTimeout ? 'TIMEOUT' : 'NETWORK',
      rpcName: fnName,
      locatorRef: extractLocatorRef(),
      userMessage: userMsg,
      technicalMessage: err instanceof Error ? err.message : String(err),
    });
    throw new Error(reported.displayMessage);
  } finally {
    clearTimeout(timeoutId);
  }
  const payloadBytes =
    typeof TextEncoder !== 'undefined'
      ? new TextEncoder().encode(rawText).length
      : rawText.length;
  recordRpcUsage(fnName, payloadBytes);

  let parsed: unknown = null;
  if (rawText) {
    try {
      parsed = JSON.parse(rawText);
    } catch {
      const reported = reportAppError({
        source: 'rpc',
        pgCode: 'INVALID_JSON',
        rpcName: fnName,
        locatorRef: extractLocatorRef(),
        userMessage: 'Supabase devolvió una respuesta inválida.',
        technicalMessage: `Respuesta JSON inválida en ${fnName} (HTTP ${response.status})`,
        context: { status: response.status },
      });
      throw new Error(reported.displayMessage);
    }
  }

  if (!response.ok) {
    const errBody = (parsed ?? {}) as SupabaseErrorBody;
    const rawMsg = errBody.message || '';
    const errCode = errBody.code || `HTTP_${response.status}`;

    const isOptionalSetupProbe =
      (errCode === 'PGRST202' || rawMsg.includes('Could not find the function')) &&
      (fnName.startsWith('warehouse_error_logs_') ||
        fnName.startsWith('warehouse_sku_catalog_') ||
        fnName === 'warehouse_relocate_events_list' ||
        fnName === 'warehouse_activity_events_recent' ||
        fnName === 'warehouse_notifications_list' ||
        fnName === 'warehouse_notifications_mark_read' ||
        fnName === 'warehouse_users_get_qr_fab_position' ||
        fnName === 'warehouse_users_save_qr_fab_position' ||
        fnName === 'warehouse_users_has_responsibilities' ||
        fnName === 'warehouse_relocate_alerts_pending' ||
        fnName === 'warehouse_relocate_alerts_ack');

    if (
      (errCode === 'PGRST202' || rawMsg.includes('Could not find the function')) &&
      (fnName.startsWith('warehouse_locators_') ||
        fnName.startsWith('warehouse_marbete_') ||
        fnName.startsWith('warehouse_movements_') ||
        fnName.startsWith('warehouse_summary_'))
    ) {
      const reported = reportAppError({
        source: 'rpc',
        pgCode: errCode,
        rpcName: fnName,
        locatorRef: extractLocatorRef(),
        userMessage:
          'Falta actualizar la configuración de base de datos. Ya se notificó al administrador.',
        technicalMessage: rawMsg || `RPC no encontrado: ${fnName}`,
        context: { status: response.status },
      });
      throw new Error(reported.displayMessage);
    }

    const isInternal = looksLikeInternalDbError(rawMsg) || response.status >= 500;
    const isExpectedAuthOrValidation =
      !isInternal &&
      (errCode === '42501' ||
        errCode === '22023' ||
        rawMsg.toLowerCase().includes('contraseña') ||
        rawMsg.toLowerCase().includes('solo hay ') ||
        rawMsg.toLowerCase().includes('saldo insuficiente') ||
        rawMsg.toLowerCase().includes('ya está registrado') ||
        rawMsg.toLowerCase().includes('no encontrado'));

    if (!isOptionalSetupProbe && !isExpectedAuthOrValidation) {
      const reported = reportAppError({
        source: 'rpc',
        pgCode: errCode,
        rpcName: fnName,
        locatorRef: extractLocatorRef(),
        userMessage: isInternal
          ? 'No se pudo completar la operación en el servidor. Ya se guardó el reporte para revisión.'
          : rawMsg || `Error al consultar el servidor (${response.status}).`,
        technicalMessage: [rawMsg, errBody.details, errBody.hint].filter(Boolean).join(' | ') || `HTTP ${response.status}`,
        context: { status: response.status },
      });
      throw new Error(reported.displayMessage);
    }

    throw new Error(rawMsg || `Error al consultar Supabase (${response.status}).`);
  }

  return parsed as T;
}
