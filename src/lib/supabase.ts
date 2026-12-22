import { createClient } from '@supabase/supabase-js';
import supabaseConfig from '../../supabase-config.json';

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

interface UsageBuffer {
  rpcCalls: number;
  readCalls: number;
  writeCalls: number;
  egressBytes: number;
  realtimeEvents: number;
}

let usageTrackingDisabled = false;
let flushInFlight: Promise<void> | null = null;
let visibilityHookAttached = false;

function readUsageBuffer(): UsageBuffer {
  if (typeof window === 'undefined') {
    return { rpcCalls: 0, readCalls: 0, writeCalls: 0, egressBytes: 0, realtimeEvents: 0 };
  }
  try {
    const raw = window.localStorage.getItem(USAGE_BUFFER_KEY);
    if (!raw) {
      return { rpcCalls: 0, readCalls: 0, writeCalls: 0, egressBytes: 0, realtimeEvents: 0 };
    }
    const parsed = JSON.parse(raw) as Partial<UsageBuffer>;
    return {
      rpcCalls: Math.max(0, Math.trunc(Number(parsed.rpcCalls) || 0)),
      readCalls: Math.max(0, Math.trunc(Number(parsed.readCalls) || 0)),
      writeCalls: Math.max(0, Math.trunc(Number(parsed.writeCalls) || 0)),
      egressBytes: Math.max(0, Math.trunc(Number(parsed.egressBytes) || 0)),
      realtimeEvents: Math.max(0, Math.trunc(Number(parsed.realtimeEvents) || 0)),
    };
  } catch {
    return { rpcCalls: 0, readCalls: 0, writeCalls: 0, egressBytes: 0, realtimeEvents: 0 };
  }
}

function writeUsageBuffer(buf: UsageBuffer): void {
  if (typeof window === 'undefined') return;
  try {
    const total = buf.rpcCalls + buf.realtimeEvents;
    if (total === 0 && buf.egressBytes === 0) {
      window.localStorage.removeItem(USAGE_BUFFER_KEY);
    } else {
      window.localStorage.setItem(USAGE_BUFFER_KEY, JSON.stringify(buf));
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

export async function flushUsageBuffer(keepalive = false): Promise<void> {
  if (usageTrackingDisabled || typeof window === 'undefined') return;
  if (flushInFlight) return flushInFlight;

  const current = readUsageBuffer();
  if (current.rpcCalls === 0 && current.realtimeEvents === 0 && current.egressBytes === 0) {
    return;
  }

  writeUsageBuffer({
    rpcCalls: 0,
    readCalls: 0,
    writeCalls: 0,
    egressBytes: 0,
    realtimeEvents: 0,
  });

  const endpoint = `${SUPABASE_BASE_URL}/rest/v1/rpc/warehouse_usage_track_batch`;
  const run = fetch(endpoint, {
    method: 'POST',
    keepalive,
    headers: {
      'Content-Type': 'application/json',
      apikey: SUPABASE_ANON_KEY,
      Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
    },
    body: JSON.stringify({
      p_rpc_calls: Math.min(500, current.rpcCalls),
      p_read_calls: Math.min(500, current.readCalls),
      p_write_calls: Math.min(500, current.writeCalls),
      p_egress_bytes: Math.min(52428800, current.egressBytes),
      p_realtime_events: Math.min(500, current.realtimeEvents),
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
        // restore buffer for transient error
        const latest = readUsageBuffer();
        writeUsageBuffer({
          rpcCalls: latest.rpcCalls + current.rpcCalls,
          readCalls: latest.readCalls + current.readCalls,
          writeCalls: latest.writeCalls + current.writeCalls,
          egressBytes: latest.egressBytes + current.egressBytes,
          realtimeEvents: latest.realtimeEvents + current.realtimeEvents,
        });
      }
    })
    .catch(() => {
      const latest = readUsageBuffer();
      writeUsageBuffer({
        rpcCalls: latest.rpcCalls + current.rpcCalls,
        readCalls: latest.readCalls + current.readCalls,
        writeCalls: latest.writeCalls + current.writeCalls,
        egressBytes: latest.egressBytes + current.egressBytes,
        realtimeEvents: latest.realtimeEvents + current.realtimeEvents,
      });
    })
    .finally(() => {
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

  let response: Response;
  try {
    response = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify(params),
    });
  } catch {
    throw new Error('Sin conexión con Supabase. Verifica tu red e intenta de nuevo.');
  }

  const rawText = await response.text();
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
      throw new Error('Supabase devolvió una respuesta inválida.');
    }
  }

  if (!response.ok) {
    const errBody = (parsed ?? {}) as SupabaseErrorBody;
    const rawMsg = errBody.message || '';
    if (
      (errBody.code === 'PGRST202' || rawMsg.includes('Could not find the function')) &&
      (fnName.startsWith('warehouse_locators_') ||
        fnName.startsWith('warehouse_marbete_') ||
        fnName.startsWith('warehouse_movements_') ||
        fnName.startsWith('warehouse_summary_'))
    ) {
      throw new Error(
        'Falta ejecutar el código SQL actualizado de Racks A–L y movimientos en Supabase SQL Editor.'
      );
    }

    throw new Error(rawMsg || `Error al consultar Supabase (${response.status}).`);
  }

  return parsed as T;
}
