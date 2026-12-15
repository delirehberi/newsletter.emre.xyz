import { afterEach, describe, expect, it, vi } from 'vitest';
import { generateSecretKey } from '@nostr-newsletter/core';
import {
  WRAPPING_KEY_IDLE_TTL_MS,
  createTabScopedWrappingKeyStore,
  type SessionStorageLike,
  type WrappingKeyBackend,
} from '../lib/wrapping-key-store';
import { clearSession, persistSecretKey, restoreSession } from '../lib/session-vault';

/** Stands in for the origin-wide IndexedDB store that every tab shares. */
function createSharedBackend(): WrappingKeyBackend {
  const entries = new Map<string, { key: CryptoKey; lastUsedAt: number }>();
  return {
    async get(keyId) {
      const entry = entries.get(keyId);
      if (!entry) return null;
      entry.lastUsedAt = Date.now();
      return entry.key;
    },
    async put(keyId, key) {
      entries.set(keyId, { key, lastUsedAt: Date.now() });
    },
    async delete(keyId) {
      entries.delete(keyId);
    },
    async deleteUnusedSince(cutoff) {
      for (const [keyId, entry] of entries) {
        if (entry.lastUsedAt < cutoff) entries.delete(keyId);
      }
    },
  };
}

function createTabStorage(): SessionStorageLike {
  const items = new Map<string, string>();
  return {
    getItem: (key) => items.get(key) ?? null,
    setItem: (key, value) => void items.set(key, value),
    removeItem: (key) => void items.delete(key),
  };
}

function openTab(backend: WrappingKeyBackend) {
  const storage = createTabStorage();
  return { storage, keyStore: createTabScopedWrappingKeyStore(backend, () => storage) };
}

describe('Security: tab-scoped session wrapping keys', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('keeps other tabs restorable when one tab clears its session', async () => {
    const backend = createSharedBackend();
    const tabA = openTab(backend);
    const tabB = openTab(backend);
    const secretKey = generateSecretKey();

    await persistSecretKey('nsec', secretKey, tabA);
    await persistSecretKey('nsec', secretKey, tabB);
    await clearSession(tabA);

    expect(await restoreSession(tabA)).toBeNull();
    const restoredB = await restoreSession(tabB);
    expect(restoredB?.method).toBe('nsec');
  });

  it('prunes keys left idle past the TTL while keeping recently used ones', async () => {
    const backend = createSharedBackend();
    const startedAt = Date.UTC(2026, 0, 1);
    const now = vi.spyOn(Date, 'now').mockReturnValue(startedAt);

    const abandonedTab = openTab(backend);
    const activeTab = openTab(backend);
    await abandonedTab.keyStore.getOrCreateKey();
    await activeTab.keyStore.getOrCreateKey();

    now.mockReturnValue(startedAt + WRAPPING_KEY_IDLE_TTL_MS / 2);
    expect(await activeTab.keyStore.getKey()).not.toBeNull();

    now.mockReturnValue(startedAt + WRAPPING_KEY_IDLE_TTL_MS + 1);
    await openTab(backend).keyStore.getOrCreateKey();

    expect(await abandonedTab.keyStore.getKey()).toBeNull();
    expect(await activeTab.keyStore.getKey()).not.toBeNull();
  });
});
