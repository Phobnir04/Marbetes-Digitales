import supabaseConfig from '../../supabase-config.json';
import { getRuntimeEnv } from './apkEnvironment';
import { getStoredSessionToken } from '../lib/sessionStore';
import type { AppErrorLogSource } from '../types/warehouse';

export const APP_VERSION = 'v1.8';

const SUPABASE_BASE_URL = supabaseConfig.url.replace(/\/+$/, '');
const SUPABASE_ANON_KEY = supabaseConfig.anonKey;
const PENDING_ERRORS_KEY = 'marbete_pending_error_logs_v1';
const MAX_PENDING_ERRORS = 30;
const ERROR_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

interface QueuedErrorPayload {
  errorCode: string;
  pgCode: string;
  source: AppErrorLogSource;
  rpcName: string;
  locatorRef: string;
  userMessage: string;
  technicalMessage: string;
  context: Record<string, unknown>;
  runtimeEnv: 'apk' | 'browser';
  appVersion: string;
  queuedAt: string;
}

export interface ReportAppErrorInput {
  source: AppErrorLogSource;
  pgCode?: string;
  rpcName?: string;
  locatorRef?: string;
  userMessage?: string;
  technicalMessage: string;
  context?: Record<string, unknown>;
}

export interface ReportAppErrorResult {
  errorCode: string;
  displayMessage: string;
}

let errorReportingDisabled = false;
let flushInFlight: Promise<void> | null = null;
const recentFingerprints = new Map<string, number>();

export function generateErrorCode(): string {
  const bytes = new Uint8Array(4);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < 4; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let suffix = '';
  for (let i = 0; i < 4; i += 1) {
    suffix += ERROR_CODE_ALPHABET[bytes[i] % ERROR_CODE_ALPHABET.length];
  }
  return `ERR-${suffix}`;
}

export function looksLikeInternalDbError(message: string): boolean {
  const lower = message.toLowerCase();
  return (
    lower.includes('warehouse_') ||
    lower.includes('relation "') ||
    lower.includes('column "') ||
    lower.includes('violates ') ||
    lower.includes('constraint') ||
    lower.includes('pgrst') ||
    lower.includes('syntax error') ||
    lower.includes('could not find the function') ||
    lower.includes('schema cache') ||
    lower.includes('duplicate key value') ||
    lower.includes('null value in column') ||
    lower.includes('permission denied for') ||
    lower.includes('type "') ||
    lower.includes('operator does not exist')
  );
}

function sanitizeText(raw: string, maxLen: number): string {
  return raw
    .replace(/Bearer\s+[A-Za-z0-9\-._~+/]+=*/gi, 'Bearer [OCULTO]')
    .replace(/("?(?:p_token|token|password|p_password|apikey|authorization)"?\s*[:=]\s*"?)[^",\s}]+/gi, '$1[OCULTO]')
    .trim()
    .slice(0, maxLen);
}

function sanitizeContext(raw?: Record<string, unknown>): Record<string, unknown> {
  if (!raw || typeof raw !== 'object') return {};
  const blocked = /token|password|secret|apikey|auth|cookie/i;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (blocked.test(k)) continue;
    if (v === null || v === undefined) continue;
    if (typeof v === 'string') {
      out[k] = sanitizeText(v, 200);
    } else if (typeof v === 'number' || typeof v === 'boolean') {
      out[k] = v;
    }
  }
  return out;
}

function readQueuedErrors(): QueuedErrorPayload[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(PENDING_ERRORS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as QueuedErrorPayload[]).slice(-MAX_PENDING_ERRORS) : [];
  } catch {
    return [];
  }
}

function writeQueuedErrors(items: QueuedErrorPayload[]): void {
  if (typeof window === 'undefined') return;
  try {
    if (items.length === 0) {
      window.localStorage.removeItem(PENDING_ERRORS_KEY);
    } else {
      window.localStorage.setItem(
        PENDING_ERRORS_KEY,
        JSON.stringify(items.slice(-MAX_PENDING_ERRORS))
      );
    }
  } catch {
    // ignore storage errors
  }
}

async function sendSingleErrorPayload(payload: QueuedErrorPayload): Promise<'ok' | 'missing_sql' | 'retry'> {
  if (errorReportingDisabled || typeof window === 'undefined') {
    return 'missing_sql';
  }
  let token: string | null = null;
  try {
    token = await getStoredSessionToken();
  } catch {
    token = null;
  }

  const endpoint = `${SUPABASE_BASE_URL}/rest/v1/rpc/warehouse_error_logs_create`;
  const controller = new AbortController();
  const timeoutId = window.setTimeout(() => controller.abort(), 8_000);

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        'Content-Type': 'application/json',
        apikey: SUPABASE_ANON_KEY,
        Authorization: `Bearer ${SUPABASE_ANON_KEY}`,
      },
      body: JSON.stringify({
        p_token: token,
        p_error_code: payload.errorCode,
        p_pg_code: payload.pgCode,
        p_source: payload.source,
        p_rpc_name: payload.rpcName,
        p_locator_ref: payload.locatorRef,
        p_user_message: payload.userMessage,
        p_technical_message: payload.technicalMessage,
        p_context: { ...payload.context, queuedAt: payload.queuedAt },
        p_runtime_env: payload.runtimeEnv,
        p_app_version: payload.appVersion,
      }),
    });

    if (res.ok) {
      return 'ok';
    }

    if (res.status === 404) {
      errorReportingDisabled = true;
      return 'missing_sql';
    }

    const txt = await res.text().catch(() => '');
    if (txt.includes('PGRST202') || txt.includes('Could not find the function')) {
      errorReportingDisabled = true;
      return 'missing_sql';
    }

    return 'retry';
  } catch {
    return 'retry';
  } finally {
    window.clearTimeout(timeoutId);
  }
}

export async function flushPendingErrorLogs(): Promise<void> {
  if (errorReportingDisabled || flushInFlight || typeof window === 'undefined') return;
  const queue = readQueuedErrors();
  if (queue.length === 0) return;

  const task = (async () => {
    const remaining: QueuedErrorPayload[] = [];
    for (const item of queue) {
      const outcome = await sendSingleErrorPayload(item);
      if (outcome === 'retry' || outcome === 'missing_sql') {
        remaining.push(item);
        if (outcome === 'missing_sql') {
          break;
        }
      }
    }
    if (remaining.length > 0 && remaining.length < queue.length) {
      writeQueuedErrors(remaining);
    } else if (remaining.length === 0) {
      writeQueuedErrors([]);
    }
  })().finally(() => {
    flushInFlight = null;
  });

  flushInFlight = task;
  await task;
}

export function reportAppError(input: ReportAppErrorInput): ReportAppErrorResult {
  const errorCode = generateErrorCode();
  const cleanTechnical = sanitizeText(input.technicalMessage || 'Error inesperado', 1200);
  const isInternal = looksLikeInternalDbError(cleanTechnical);
  const baseUserMsg = (input.userMessage ?? '').trim()
    ? sanitizeText(input.userMessage!, 260)
    : isInternal
      ? 'Ocurrió un error interno al procesar la operación. Intenta de nuevo en unos momentos.'
      : sanitizeText(cleanTechnical, 240);

  const displayMessage = baseUserMsg.includes('ERR-')
    ? baseUserMsg
    : `${baseUserMsg} (Código: ${errorCode})`;

  // Deduplica ráfagas idénticas en 15 s para no saturar la bandeja del administrador.
  const fingerprint = `${input.source}|${input.rpcName ?? ''}|${input.pgCode ?? ''}|${cleanTechnical.slice(0, 120)}`;
  const now = Date.now();
  const lastSeen = recentFingerprints.get(fingerprint) ?? 0;
  if (now - lastSeen > 15_000) {
    recentFingerprints.set(fingerprint, now);
    if (recentFingerprints.size > 60) {
      const firstKey = recentFingerprints.keys().next().value;
      if (firstKey !== undefined) recentFingerprints.delete(firstKey);
    }

    const payload: QueuedErrorPayload = {
      errorCode,
      pgCode: sanitizeText(input.pgCode ?? '', 40),
      source: input.source,
      rpcName: sanitizeText(input.rpcName ?? '', 80),
      locatorRef: sanitizeText(input.locatorRef ?? '', 64),
      userMessage: sanitizeText(baseUserMsg, 300),
      technicalMessage: cleanTechnical,
      context: sanitizeContext(input.context),
      runtimeEnv: getRuntimeEnv(),
      appVersion: APP_VERSION,
      queuedAt: new Date(now).toISOString(),
    };

    const queue = readQueuedErrors();
    queue.push(payload);
    writeQueuedErrors(queue);

    void sendSingleErrorPayload(payload).then((outcome) => {
      if (outcome === 'ok') {
        const latest = readQueuedErrors().filter((entry) => entry.errorCode !== errorCode);
        writeQueuedErrors(latest);
      }
    });
  }

  return { errorCode, displayMessage };
}

export function installGlobalErrorListeners(): void {
  if (typeof window === 'undefined') return;

  window.addEventListener('online', () => {
    void flushPendingErrorLogs();
  });

  window.addEventListener('error', (event) => {
    const msg = event.message || (event.error instanceof Error ? event.error.message : '');
    if (!msg) return;
    const lower = msg.toLowerCase();
    if (
      lower.includes('resizeobserver') ||
      lower.includes('websocket') ||
      lower.includes('script error.')
    ) {
      return;
    }
    reportAppError({
      source: 'window',
      pgCode: 'JS_ERROR',
      technicalMessage: msg,
      userMessage: 'Ocurrió un fallo inesperado en la pantalla.',
      context: {
        file: event.filename || '',
        line: event.lineno || 0,
      },
    });
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    const msg = reason instanceof Error ? reason.message : String(reason ?? '');
    if (!msg) return;
    const lower = msg.toLowerCase();
    if (
      lower.includes('aborterror') ||
      lower.includes('err-') ||
      lower.includes('websocket') ||
      lower.includes('resizeobserver')
    ) {
      return;
    }
    reportAppError({
      source: 'window',
      pgCode: 'PROMISE_REJECTION',
      technicalMessage: msg,
      userMessage: 'Ocurrió un error inesperado al completar una acción.',
    });
  });
}
