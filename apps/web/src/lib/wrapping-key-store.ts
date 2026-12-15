const AES_KEY_LENGTH_BITS = 256;

const IDB_DB_NAME = 'nostr_newsletter_vault';
const IDB_DB_VERSION = 1;
const IDB_STORE_NAME = 'wrapping_keys';

/** sessionStorage slot holding the id of this tab's wrapping key. */
export const TAB_KEY_ID_STORAGE_KEY = 'nostr_newsletter_vault_kid';

/** Keys left behind by tabs closed without logging out are pruned after this long unused. */
export const WRAPPING_KEY_IDLE_TTL_MS = 30 * 24 * 60 * 60 * 1000;

const KEY_ID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface WrappingKeyStore {
  getOrCreateKey(): Promise<CryptoKey>;
  getKey(): Promise<CryptoKey | null>;
  clearKey(): Promise<void>;
}

/** Origin-wide wrapping-key persistence, shared by every tab. */
export interface WrappingKeyBackend {
  /** Returns the key stored under `keyId` and marks it as used now. */
  get(keyId: string): Promise<CryptoKey | null>;
  put(keyId: string, key: CryptoKey): Promise<void>;
  delete(keyId: string): Promise<void>;
  /** Deletes every key last used before `cutoff` (epoch ms), plus any malformed entry. */
  deleteUnusedSince(cutoff: number): Promise<void>;
}

interface StoredWrappingKey {
  key: CryptoKey;
  lastUsedAt: number;
}

function isStoredWrappingKey(value: unknown): value is StoredWrappingKey {
  if (!value || typeof value !== 'object') {
    return false;
  }
  const entry = value as Partial<StoredWrappingKey>;
  return typeof entry.lastUsedAt === 'number' && isNonExtractableAesGcmKey(entry.key);
}

async function generateNonExtractableWrappingKey(): Promise<CryptoKey> {
  return await crypto.subtle.generateKey(
    { name: 'AES-GCM', length: AES_KEY_LENGTH_BITS },
    false,
    ['encrypt', 'decrypt']
  );
}

export function isNonExtractableAesGcmKey(candidate: unknown): candidate is CryptoKey {
  if (!candidate || typeof candidate !== 'object') {
    return false;
  }
  const key = candidate as CryptoKey;
  return (
    key.type === 'secret' &&
    key.extractable === false &&
    typeof key.algorithm === 'object' &&
    key.algorithm !== null &&
    key.algorithm.name === 'AES-GCM'
  );
}

/**
 * Scopes wrapping keys to one tab: the key id lives in that tab's sessionStorage, so clearing
 * one tab's session never deletes the key another tab's encrypted record depends on.
 * A duplicated tab inherits the copied sessionStorage, and with it the same key.
 */
export function createTabScopedWrappingKeyStore(
  backend: WrappingKeyBackend,
  resolveStorage: () => SessionStorageLike
): WrappingKeyStore {
  const readKeyId = (): string | null => {
    const keyId = resolveStorage().getItem(TAB_KEY_ID_STORAGE_KEY);
    return keyId && KEY_ID_REGEX.test(keyId) ? keyId : null;
  };

  const getKey = async (): Promise<CryptoKey | null> => {
    const keyId = readKeyId();
    if (!keyId) {
      return null;
    }
    const key = await backend.get(keyId);
    return isNonExtractableAesGcmKey(key) ? key : null;
  };

  return {
    getKey,

    async getOrCreateKey(): Promise<CryptoKey> {
      const existing = await getKey();
      if (existing) {
        return existing;
      }
      // Pruning is housekeeping: a failure must not block the login that triggered it.
      await backend
        .deleteUnusedSince(Date.now() - WRAPPING_KEY_IDLE_TTL_MS)
        .catch((err: unknown) => console.warn('Failed to prune idle wrapping keys:', err));
      const keyId = crypto.randomUUID();
      const key = await generateNonExtractableWrappingKey();
      await backend.put(keyId, key);
      resolveStorage().setItem(TAB_KEY_ID_STORAGE_KEY, keyId);
      return key;
    },

    async clearKey(): Promise<void> {
      const keyId = readKeyId();
      resolveStorage().removeItem(TAB_KEY_ID_STORAGE_KEY);
      if (keyId) {
        await backend.delete(keyId);
      }
    },
  };
}

function openVaultDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is not available in this environment'));
      return;
    }
    const request = indexedDB.open(IDB_DB_NAME, IDB_DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(IDB_STORE_NAME)) {
        db.createObjectStore(IDB_STORE_NAME);
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error('Failed to open IndexedDB vault'));
  });
}

/** Runs `operate` in one vault transaction and resolves with `readResult()` once it commits. */
async function withVaultStore<T>(
  mode: IDBTransactionMode,
  operate: (store: IDBObjectStore) => () => T
): Promise<T> {
  const db = await openVaultDatabase();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE_NAME, mode);
      const readResult = operate(tx.objectStore(IDB_STORE_NAME));
      tx.oncomplete = () => resolve(readResult());
      tx.onerror = () => reject(tx.error ?? new Error('IndexedDB vault transaction failed'));
      tx.onabort = () => reject(tx.error ?? new Error('IndexedDB vault transaction aborted'));
    });
  } finally {
    db.close();
  }
}

const idbWrappingKeyBackend: WrappingKeyBackend = {
  async get(keyId: string): Promise<CryptoKey | null> {
    if (typeof indexedDB === 'undefined') {
      return null;
    }
    const lastUsedAt = Date.now();
    return await withVaultStore('readwrite', (store) => {
      let found: CryptoKey | null = null;
      const req = store.get(keyId);
      req.onsuccess = () => {
        const value: unknown = req.result;
        if (!isStoredWrappingKey(value)) {
          return;
        }
        found = value.key;
        store.put({ key: value.key, lastUsedAt } satisfies StoredWrappingKey, keyId);
      };
      return () => found;
    });
  },

  async put(keyId: string, key: CryptoKey): Promise<void> {
    await withVaultStore('readwrite', (store) => {
      store.put({ key, lastUsedAt: Date.now() } satisfies StoredWrappingKey, keyId);
      return () => undefined;
    });
  },

  async delete(keyId: string): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      return;
    }
    await withVaultStore('readwrite', (store) => {
      store.delete(keyId);
      return () => undefined;
    });
  },

  async deleteUnusedSince(cutoff: number): Promise<void> {
    await withVaultStore('readwrite', (store) => {
      const req = store.openCursor();
      req.onsuccess = () => {
        const cursor = req.result;
        if (!cursor) {
          return;
        }
        const value: unknown = cursor.value;
        // Also drops the pre-tab-scoping shared key, which was stored as a bare CryptoKey.
        if (!isStoredWrappingKey(value) || value.lastUsedAt < cutoff) {
          cursor.delete();
        }
        cursor.continue();
      };
      return () => undefined;
    });
  },
};

export const idbWrappingKeyStore: WrappingKeyStore = createTabScopedWrappingKeyStore(
  idbWrappingKeyBackend,
  () => {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage;
    }
    throw new Error('sessionStorage is not available in this environment');
  }
);

export function createInMemoryWrappingKeyStore(): WrappingKeyStore {
  let activeKey: CryptoKey | null = null;
  return {
    async getKey(): Promise<CryptoKey | null> {
      return activeKey;
    },
    async getOrCreateKey(): Promise<CryptoKey> {
      if (!activeKey) {
        activeKey = await generateNonExtractableWrappingKey();
      }
      return activeKey;
    },
    async clearKey(): Promise<void> {
      activeKey = null;
    },
  };
}
