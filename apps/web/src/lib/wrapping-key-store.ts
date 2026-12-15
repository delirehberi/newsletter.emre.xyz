const AES_KEY_LENGTH_BITS = 256;

const IDB_DB_NAME = 'nostr_newsletter_vault';
const IDB_DB_VERSION = 1;
const IDB_STORE_NAME = 'wrapping_keys';
const IDB_KEY_ID = 'session_wrapping_key_v1';

export interface WrappingKeyStore {
  getOrCreateKey(): Promise<CryptoKey>;
  getKey(): Promise<CryptoKey | null>;
  clearKey(): Promise<void>;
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

export const idbWrappingKeyStore: WrappingKeyStore = {
  async getKey(): Promise<CryptoKey | null> {
    if (typeof indexedDB === 'undefined') {
      return null;
    }
    const db = await openVaultDatabase();
    try {
      return await new Promise<CryptoKey | null>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE_NAME, 'readonly');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.get(IDB_KEY_ID);
        req.onsuccess = () => {
          const result: unknown = req.result;
          resolve(isNonExtractableAesGcmKey(result) ? result : null);
        };
        req.onerror = () => reject(req.error ?? new Error('Failed to read wrapping key from IndexedDB'));
      });
    } finally {
      db.close();
    }
  },

  async getOrCreateKey(): Promise<CryptoKey> {
    const existing = await this.getKey();
    if (existing) {
      return existing;
    }
    const key = await generateNonExtractableWrappingKey();
    const db = await openVaultDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.put(key, IDB_KEY_ID);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error ?? new Error('Failed to store wrapping key in IndexedDB'));
      });
      return key;
    } finally {
      db.close();
    }
  },

  async clearKey(): Promise<void> {
    if (typeof indexedDB === 'undefined') {
      return;
    }
    const db = await openVaultDatabase();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(IDB_STORE_NAME, 'readwrite');
        const store = tx.objectStore(IDB_STORE_NAME);
        const req = store.delete(IDB_KEY_ID);
        req.onsuccess = () => resolve();
        req.onerror = () => reject(req.error ?? new Error('Failed to clear wrapping key from IndexedDB'));
      });
    } finally {
      db.close();
    }
  },
};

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
