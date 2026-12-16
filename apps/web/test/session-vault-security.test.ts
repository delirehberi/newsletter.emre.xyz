import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  generateSecretKey,
  getPublicKey,
  secretKeyToNsec,
} from '@nostr-newsletter/core';
import {
  SESSION_STORAGE_KEY,
  persistSecretKey,
  persistNip07Session,
  persistBunkerSession,
  restoreSession,
  clearSession,
  type SessionStorageLike,
} from '../src/lib/session-vault.js';
import { createInMemoryWrappingKeyStore } from '../src/lib/wrapping-key-store.js';

function createMockSessionStorage(): SessionStorageLike & { dump(): Map<string, string> } {
  const store = new Map<string, string>();
  return {
    getItem(key: string): string | null {
      return store.get(key) ?? null;
    },
    setItem(key: string, value: string): void {
      store.set(key, value);
    },
    removeItem(key: string): void {
      store.delete(key);
    },
    dump(): Map<string, string> {
      return store;
    },
  };
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

describe('Security: WebCrypto Session Vault & CSP Headers (#50)', () => {
  it('generates a non-extractable AES-GCM wrapping CryptoKey', async () => {
    const keyStore = createInMemoryWrappingKeyStore();
    const key = await keyStore.getOrCreateKey();

    expect(key.type).toBe('secret');
    expect(key.extractable).toBe(false);
    expect(key.algorithm.name).toBe('AES-GCM');

    await expect(crypto.subtle.exportKey('raw', key)).rejects.toThrow();
  });

  it('never writes plaintext keyHex, nsec, or raw secret key bytes to sessionStorage', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    const secretKey = generateSecretKey();
    const keyHex = bytesToHex(secretKey);
    const keyBase64 = bytesToBase64(secretKey);
    const nsec = secretKeyToNsec(secretKey);

    await persistSecretKey('nsec', secretKey, { storage, keyStore });

    const rawRecord = storage.getItem(SESSION_STORAGE_KEY);
    expect(rawRecord).not.toBeNull();
    expect(rawRecord).not.toContain(keyHex);
    expect(rawRecord).not.toContain(keyBase64);
    expect(rawRecord).not.toContain(nsec);
    expect(rawRecord).not.toContain('keyHex');
    expect(rawRecord).not.toContain('secretKey');

    const parsed = JSON.parse(rawRecord!) as Record<string, unknown>;
    expect(parsed.v).toBe(1);
    expect(parsed.method).toBe('nsec');
    expect(parsed.pubkey).toBe(getPublicKey(secretKey).toLowerCase());
    expect(typeof parsed.iv).toBe('string');
    expect(typeof parsed.ct).toBe('string');
  });

  it('round-trips encrypted nsec and generated sessions via restoreSession', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    const secretKey = generateSecretKey();
    const expectedPubkey = getPublicKey(secretKey).toLowerCase();

    await persistSecretKey('generated', secretKey, { storage, keyStore });

    const restored = await restoreSession({ storage, keyStore });
    expect(restored).not.toBeNull();
    expect(restored?.method).toBe('generated');
    expect(restored?.pubkey).toBe(expectedPubkey);
    if (restored && (restored.method === 'nsec' || restored.method === 'generated')) {
      expect(bytesToHex(restored.secretKey)).toBe(bytesToHex(secretKey));
    }
  });

  it('round-trips NIP-07 public key session records', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);

    persistNip07Session(pubkey, { storage, keyStore });

    const restored = await restoreSession({ storage, keyStore });
    expect(restored).toEqual({
      method: 'nip07',
      pubkey: pubkey.toLowerCase(),
    });
  });

  it('round-trips encrypted NIP-46 bunker sessions without storing plaintext clientSecretKey or one-time secret', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    const userPubkey = getPublicKey(generateSecretKey()).toLowerCase();
    const bunkerPubkey = getPublicKey(generateSecretKey()).toLowerCase();
    const clientSecretKey = generateSecretKey();
    const clientKeyHex = bytesToHex(clientSecretKey);
    const clientKeyBase64 = bytesToBase64(clientSecretKey);
    const bunkerUriWithSecret = `bunker://${bunkerPubkey}?relay=wss://relay.damus.io&secret=bunker_one_time_token`;

    await persistBunkerSession(
      {
        pubkey: userPubkey,
        bunkerUri: bunkerUriWithSecret,
        clientSecretKey,
      },
      { storage, keyStore }
    );

    const rawRecord = storage.getItem(SESSION_STORAGE_KEY);
    expect(rawRecord).not.toBeNull();
    expect(rawRecord).not.toContain(clientKeyHex);
    expect(rawRecord).not.toContain(clientKeyBase64);
    expect(rawRecord).not.toContain('bunker_one_time_token');
    expect(rawRecord).not.toContain('secret=');

    const restored = await restoreSession({ storage, keyStore });
    expect(restored).not.toBeNull();
    expect(restored?.method).toBe('bunker');
    expect(restored?.pubkey).toBe(userPubkey);
    if (restored?.method === 'bunker') {
      expect(restored.bunkerUri).toBe(
        `bunker://${bunkerPubkey}?relay=${encodeURIComponent('wss://relay.damus.io')}`
      );
      expect(bytesToHex(restored.clientSecretKey)).toBe(clientKeyHex);
    }

    // Tamper with bunkerUri in sessionStorage (breaks AES-GCM AAD binding)
    const parsedRecord = JSON.parse(rawRecord!) as {
      v: number;
      method: string;
      pubkey: string;
      bunkerUri: string;
      iv: string;
      ct: string;
    };
    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({
        ...parsedRecord,
        bunkerUri: `bunker://${bunkerPubkey}?relay=wss://nos.lol`,
      })
    );

    const afterTamper = await restoreSession({ storage, keyStore });
    expect(afterTamper).toBeNull();
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(await keyStore.getKey()).toBeNull();
  });

  it('rejects and wipes tampered ciphertext, IV, pubkey, or method', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    const secretKey = generateSecretKey();

    await persistSecretKey('nsec', secretKey, { storage, keyStore });
    const originalRaw = storage.getItem(SESSION_STORAGE_KEY)!;
    const originalRecord = JSON.parse(originalRaw) as {
      v: number;
      method: string;
      pubkey: string;
      iv: string;
      ct: string;
    };

    // Tamper with ciphertext
    const ctBytes = Uint8Array.from(atob(originalRecord.ct), (c) => c.charCodeAt(0));
    ctBytes[0] ^= 0xff;
    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ ...originalRecord, ct: bytesToBase64(ctBytes) })
    );

    const afterTamperedCt = await restoreSession({ storage, keyStore });
    expect(afterTamperedCt).toBeNull();
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(await keyStore.getKey()).toBeNull();

    // Re-persist and tamper with additionalData-bound method
    await persistSecretKey('nsec', secretKey, { storage, keyStore });
    const secondRecord = JSON.parse(storage.getItem(SESSION_STORAGE_KEY)!) as {
      v: number;
      method: string;
      pubkey: string;
      iv: string;
      ct: string;
    };
    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ ...secondRecord, method: 'generated' })
    );

    const afterMethodSwap = await restoreSession({ storage, keyStore });
    expect(afterMethodSwap).toBeNull();
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(await keyStore.getKey()).toBeNull();
  });

  it('purges legacy plaintext keyHex or nsec records from sessionStorage', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    await keyStore.getOrCreateKey();

    const secretKey = generateSecretKey();
    storage.setItem(
      SESSION_STORAGE_KEY,
      JSON.stringify({ method: 'nsec', keyHex: bytesToHex(secretKey) })
    );

    const restored = await restoreSession({ storage, keyStore });
    expect(restored).toBeNull();
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(await keyStore.getKey()).toBeNull();
  });

  it('invalidates captured sessionStorage ciphertext after clearSession', async () => {
    const storage = createMockSessionStorage();
    const keyStore = createInMemoryWrappingKeyStore();
    const secretKey = generateSecretKey();

    await persistSecretKey('nsec', secretKey, { storage, keyStore });
    const capturedCiphertextBlob = storage.getItem(SESSION_STORAGE_KEY)!;

    await clearSession({ storage, keyStore });
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
    expect(await keyStore.getKey()).toBeNull();

    // Replay captured sessionStorage record after logout
    storage.setItem(SESSION_STORAGE_KEY, capturedCiphertextBlob);
    const replayed = await restoreSession({ storage, keyStore });
    expect(replayed).toBeNull();
    expect(storage.getItem(SESSION_STORAGE_KEY)).toBeNull();
  });

  it('defines a strict Content-Security-Policy in apps/web/public/_headers', () => {
    const currentDir = dirname(fileURLToPath(import.meta.url));
    const headersPath = resolve(currentDir, '../public/_headers');
    const headersContent = readFileSync(headersPath, 'utf8');

    expect(headersContent).toContain('Content-Security-Policy:');
    expect(headersContent).toContain("default-src 'self'");
    expect(headersContent).toContain("script-src 'self' https://challenges.cloudflare.com");
    expect(headersContent).toContain("object-src 'none'");
    expect(headersContent).toContain("base-uri 'self'");
    expect(headersContent).toContain("frame-ancestors 'none'");
    expect(headersContent).toContain('X-Content-Type-Options: nosniff');
  });
});

