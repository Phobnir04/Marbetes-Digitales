const DB_NAME = 'marbete_picking_session_db';
const DB_VERSION = 1;
const STORE_NAME = 'session_store';
const TOKEN_KEY = 'active_token';
const CHANNEL_NAME = 'marbete-picking-session';

let inMemoryToken: string | null = null;
let broadcastChannel: BroadcastChannel | null = null;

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

async function readTokenFromIndexedDb(): Promise<string | null> {
  const db = await openSessionDb();
  if (!db) return null;

  return new Promise((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(TOKEN_KEY);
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

async function writeTokenToIndexedDb(token: string | null): Promise<void> {
  const db = await openSessionDb();
  if (!db) return;

  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (token) {
        store.put(token, TOKEN_KEY);
      } else {
        store.delete(TOKEN_KEY);
      }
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

function requestTokenFromSiblingTab(): Promise<string | null> {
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
      const payload = event.data as { type?: string; token?: string } | null;
      if (payload?.type === 'SESSION_TOKEN_RESPONSE' && typeof payload.token === 'string' && payload.token) {
        if (!settled) {
          settled = true;
          window.clearTimeout(timer);
          ch.removeEventListener('message', handleMsg);
          resolve(payload.token);
        }
      }
    };

    ch.addEventListener('message', handleMsg);
    ch.postMessage({ type: 'SESSION_TOKEN_REQUEST' });
  });
}

export async function getStoredSessionToken(): Promise<string | null> {
  if (inMemoryToken) {
    return inMemoryToken;
  }

  const dbToken = await readTokenFromIndexedDb();
  if (dbToken) {
    inMemoryToken = dbToken;
    return dbToken;
  }

  const siblingToken = await requestTokenFromSiblingTab();
  if (siblingToken) {
    inMemoryToken = siblingToken;
    await writeTokenToIndexedDb(siblingToken);
    return siblingToken;
  }

  return null;
}

export async function saveSessionToken(token: string): Promise<void> {
  inMemoryToken = token;
  await writeTokenToIndexedDb(token);
  getChannel()?.postMessage({ type: 'SESSION_UPDATED', token });
}

export async function clearSessionToken(): Promise<void> {
  inMemoryToken = null;
  await writeTokenToIndexedDb(null);
  getChannel()?.postMessage({ type: 'SESSION_CLEARED' });
}

export function subscribeSessionEvents(onTokenChanged: (token: string | null) => void): () => void {
  const ch = getChannel();
  if (!ch) return () => {};

  const listener = (event: MessageEvent) => {
    const payload = event.data as { type?: string; token?: string } | null;
    if (!payload) return;

    if (payload.type === 'SESSION_TOKEN_REQUEST' && inMemoryToken) {
      ch.postMessage({ type: 'SESSION_TOKEN_RESPONSE', token: inMemoryToken });
    } else if (payload.type === 'SESSION_UPDATED' && typeof payload.token === 'string') {
      inMemoryToken = payload.token;
      onTokenChanged(payload.token);
    } else if (payload.type === 'SESSION_CLEARED') {
      inMemoryToken = null;
      onTokenChanged(null);
    }
  };

  ch.addEventListener('message', listener);
  return () => ch.removeEventListener('message', listener);
}
