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
