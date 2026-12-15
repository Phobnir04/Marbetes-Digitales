import { getRuntimeEnv, type RuntimeEnv } from '../utils/apkEnvironment';

const DB_NAME = 'marbete_picking_session_db';
const DB_VERSION = 1;
const STORE_NAME = 'session_store';
const LEGACY_TOKEN_KEY = 'active_token';
const CHANNEL_NAME = 'marbete-picking-session';

const inMemoryTokens: Record<RuntimeEnv, string | null> = {
  apk: null,
  browser: null,
};

let broadcastChannel: BroadcastChannel | null = null;

function getTokenKey(env: RuntimeEnv): string {
  return env === 'apk' ? 'apk_active_token' : 'browser_active_token';
}

function getChannel(): BroadcastChannel | null {
  if (typeof window === 'undefined' || typeof BroadcastChannel === 'undefined') {
    return null;
  }
  if (!broadcastChannel) {
    broadcastChannel = new BroadcastChannel(CHANNEL_NAME);
  }
  return broadcastChannel;
}

function openSessionDb(): Promise<IDBDatabase | null> {
  if (typeof window === 'undefined' || typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readTokenFromIndexedDb(tokenKey: string): Promise<string | null> {
  const db = await openSessionDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(tokenKey);
      req.onsuccess = () => {
        const val = typeof req.result === 'string' && req.result.length > 0 ? req.result : null;
        resolve(val);
      };
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onabort = () => db.close();
    } catch {
      db.close();
      resolve(null);
    }
  });
}

async function writeTokenToIndexedDb(tokenKey: string, token: string | null): Promise<void> {
  const db = await openSessionDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (token) {
        store.put(token, tokenKey);
      } else {
        store.delete(tokenKey);
      }
      // Limpia la llave compartida heredada para evitar fugas entre APK TWA y Chrome
      store.delete(LEGACY_TOKEN_KEY);

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    } catch {
      db.close();
      resolve();
    }
  });
}

function requestTokenFromSiblingTab(env: RuntimeEnv): Promise<string | null> {
  const ch = getChannel();
  if (!ch) return Promise.resolve(null);

  return new Promise((resolve) => {
    let settled = false;
    const timer = window.setTimeout(() => {
      if (!settled) {
        settled = true;
        ch.removeEventListener('message', handleMsg);
        resolve(null);
      }
    }, 120);

    const handleMsg = (event: MessageEvent) => {
      const payload = event.data as {
        type?: string;
        token?: string;
        env?: RuntimeEnv;
      } | null;
      if (
        payload?.type === 'SESSION_TOKEN_RESPONSE' &&
        payload.env === env &&
        typeof payload.token === 'string' &&
        payload.token
      ) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          ch.removeEventListener('message', handleMsg);
          resolve(payload.token);
        }
      }
    };

    ch.addEventListener('message', handleMsg);
    ch.postMessage({ type: 'SESSION_TOKEN_REQUEST', env });
  });
}

export async function getStoredSessionToken(): Promise<string | null> {
  const env = getRuntimeEnv();
  if (inMemoryTokens[env]) {
    return inMemoryTokens[env];
  }

  const tokenKey = getTokenKey(env);
  const dbToken = await readTokenFromIndexedDb(tokenKey);
  if (dbToken) {
    inMemoryTokens[env] = dbToken;
    return dbToken;
  }

  const siblingToken = await requestTokenFromSiblingTab(env);
  if (siblingToken) {
    inMemoryTokens[env] = siblingToken;
    await writeTokenToIndexedDb(tokenKey, siblingToken);
    return siblingToken;
  }

  return null;
}

export async function saveSessionToken(token: string): Promise<void> {
  const env = getRuntimeEnv();
  inMemoryTokens[env] = token;
  await writeTokenToIndexedDb(getTokenKey(env), token);
  getChannel()?.postMessage({ type: 'SESSION_UPDATED', env, token });
}

export async function clearSessionToken(): Promise<void> {
  const env = getRuntimeEnv();
  inMemoryTokens[env] = null;
  await writeTokenToIndexedDb(getTokenKey(env), null);
  getChannel()?.postMessage({ type: 'SESSION_CLEARED', env });
}

export function subscribeSessionEvents(onTokenChanged: (token: string | null) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};

  const listener = (event: MessageEvent) => {
    const env = getRuntimeEnv();
    const payload = event.data as {
      type?: string;
      token?: string;
      env?: RuntimeEnv;
    } | null;
    if (!payload || payload.env !== env) return;

    const currentToken = inMemoryTokens[env];
    if (payload.type === 'SESSION_TOKEN_REQUEST' && currentToken) {
      ch.postMessage({ type: 'SESSION_TOKEN_RESPONSE', env, token: currentToken });
    } else if (payload.type === 'SESSION_UPDATED' && typeof payload.token === 'string') {
      inMemoryTokens[env] = payload.token;
      onTokenChanged(payload.token);
    } else if (payload.type === 'SESSION_CLEARED') {
      inMemoryTokens[env] = null;
      onTokenChanged(null);
    }
  };

  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}
