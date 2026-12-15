import { getPublicKey, toResumableBunkerURI } from '@nostr-newsletter/core';
import {
  idbWrappingKeyStore,
  isNonExtractableAesGcmKey,
  type WrappingKeyStore,
} from './wrapping-key-store';

export type { WrappingKeyStore };

export const SESSION_STORAGE_KEY = 'nostr_newsletter_session';

const VAULT_VERSION = 1;
const AES_GCM_IV_BYTES = 12;
const SECRET_KEY_BYTES = 32;
const PUBKEY_HEX_REGEX = /^[0-9a-f]{64}$/i;

export type SecretKeySessionMethod = 'nsec' | 'generated';

export interface SessionStorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export interface VaultOptions {
  storage?: SessionStorageLike;
  keyStore?: WrappingKeyStore;
}

export interface EncryptedSessionRecord {
  v: number;
  method: SecretKeySessionMethod;
  pubkey: string;
  iv: string;
  ct: string;
}

export interface Nip07SessionRecord {
  v: number;
  method: 'nip07';
  pubkey: string;
}

export interface BunkerSessionRecord {
  v: number;
  method: 'bunker';
  pubkey: string;
  bunkerUri: string;
  iv: string;
  ct: string;
}

export type RestoredSession =
  | { method: 'nip07'; pubkey: string }
  | { method: SecretKeySessionMethod; pubkey: string; secretKey: Uint8Array }
  | { method: 'bunker'; pubkey: string; bunkerUri: string; clientSecretKey: Uint8Array };

function bytesToBase64(bytes: Uint8Array): string {
  let binary = '';
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  const binary = atob(encoded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

function buildAdditionalData(method: SecretKeySessionMethod, pubkey: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(`${method}:${pubkey.toLowerCase()}`);
  return toArrayBuffer(encoded);
}

function buildBunkerAdditionalData(pubkey: string, bunkerUri: string): ArrayBuffer {
  const encoded = new TextEncoder().encode(`bunker:${pubkey.toLowerCase()}:${bunkerUri}`);
  return toArrayBuffer(encoded);
}

function resolveStorage(options?: VaultOptions): SessionStorageLike {
  if (options?.storage) {
    return options.storage;
  }
  if (typeof window !== 'undefined' && window.sessionStorage) {
    return window.sessionStorage;
  }
  throw new Error('sessionStorage is not available in this environment');
}

function resolveKeyStore(options?: VaultOptions): WrappingKeyStore {
  return options?.keyStore ?? idbWrappingKeyStore;
}

export function persistNip07Session(pubkey: string, options?: VaultOptions): void {
  const normalizedPubkey = pubkey.trim().toLowerCase();
  if (!PUBKEY_HEX_REGEX.test(normalizedPubkey)) {
    throw new Error('Invalid Nostr public key format');
  }
  const storage = resolveStorage(options);
  const record: Nip07SessionRecord = {
    v: VAULT_VERSION,
    method: 'nip07',
    pubkey: normalizedPubkey,
  };
  storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
}

export async function persistSecretKey(
  method: SecretKeySessionMethod,
  secretKey: Uint8Array,
  options?: VaultOptions
): Promise<void> {
  if (!(secretKey instanceof Uint8Array) || secretKey.byteLength !== SECRET_KEY_BYTES) {
    throw new Error('Secret key must be a 32-byte Uint8Array');
  }

  const storage = resolveStorage(options);
  const keyStore = resolveKeyStore(options);
  const pubkey = getPublicKey(secretKey).toLowerCase();
  const wrappingKey = await keyStore.getOrCreateKey();

  if (!isNonExtractableAesGcmKey(wrappingKey)) {
    throw new Error('Wrapping key must be a non-extractable AES-GCM CryptoKey');
  }

  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES));
  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: buildAdditionalData(method, pubkey),
    },
    wrappingKey,
    toArrayBuffer(secretKey)
  );

  const record: EncryptedSessionRecord = {
    v: VAULT_VERSION,
    method,
    pubkey,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertextBuffer)),
  };

  storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
}

export async function persistBunkerSession(
  params: {
    pubkey: string;
    bunkerUri: string;
    clientSecretKey: Uint8Array;
  },
  options?: VaultOptions
): Promise<void> {
  const normalizedPubkey = params.pubkey.trim().toLowerCase();
  if (!PUBKEY_HEX_REGEX.test(normalizedPubkey)) {
    throw new Error('Invalid Nostr public key format');
  }
  if (!(params.clientSecretKey instanceof Uint8Array) || params.clientSecretKey.byteLength !== SECRET_KEY_BYTES) {
    throw new Error('Client secret key must be a 32-byte Uint8Array');
  }

  const resumableBunkerUri = toResumableBunkerURI(params.bunkerUri);
  const storage = resolveStorage(options);
  const keyStore = resolveKeyStore(options);
  const wrappingKey = await keyStore.getOrCreateKey();

  if (!isNonExtractableAesGcmKey(wrappingKey)) {
    throw new Error('Wrapping key must be a non-extractable AES-GCM CryptoKey');
  }

  const iv = crypto.getRandomValues(new Uint8Array(AES_GCM_IV_BYTES));
  const ciphertextBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: toArrayBuffer(iv),
      additionalData: buildBunkerAdditionalData(normalizedPubkey, resumableBunkerUri),
    },
    wrappingKey,
    toArrayBuffer(params.clientSecretKey)
  );

  const record: BunkerSessionRecord = {
    v: VAULT_VERSION,
    method: 'bunker',
    pubkey: normalizedPubkey,
    bunkerUri: resumableBunkerUri,
    iv: bytesToBase64(iv),
    ct: bytesToBase64(new Uint8Array(ciphertextBuffer)),
  };

  storage.setItem(SESSION_STORAGE_KEY, JSON.stringify(record));
}

export async function clearSession(options?: VaultOptions): Promise<void> {
  try {
    const storage = resolveStorage(options);
    storage.removeItem(SESSION_STORAGE_KEY);
  } catch (err) {
    console.warn('Failed to remove session record from storage:', err);
  }

  try {
    const keyStore = resolveKeyStore(options);
    await keyStore.clearKey();
  } catch (err) {
    console.warn('Failed to clear wrapping key from key store:', err);
  }
}

export async function restoreSession(options?: VaultOptions): Promise<RestoredSession | null> {
  const storage = resolveStorage(options);
  const keyStore = resolveKeyStore(options);

  const raw = storage.getItem(SESSION_STORAGE_KEY);
  if (!raw) {
    return null;
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    await clearSession(options);
    return null;
  }

  if (!parsed || typeof parsed !== 'object') {
    await clearSession(options);
    return null;
  }

  const candidate = parsed as Record<string, unknown>;

  // Immediately reject and purge any legacy plaintext session records
  if (
    'keyHex' in candidate ||
    'nsec' in candidate ||
    'secretKey' in candidate ||
    'clientSecretKey' in candidate ||
    'secret' in candidate
  ) {
    await clearSession(options);
    return null;
  }

  if (candidate.method === 'nip07') {
    if (typeof candidate.pubkey === 'string' && PUBKEY_HEX_REGEX.test(candidate.pubkey)) {
      return {
        method: 'nip07',
        pubkey: candidate.pubkey.toLowerCase(),
      };
    }
    await clearSession(options);
    return null;
  }

  if (
    candidate.method === 'bunker' &&
    candidate.v === VAULT_VERSION &&
    typeof candidate.pubkey === 'string' &&
    PUBKEY_HEX_REGEX.test(candidate.pubkey) &&
    typeof candidate.bunkerUri === 'string' &&
    typeof candidate.iv === 'string' &&
    typeof candidate.ct === 'string'
  ) {
    try {
      const resumableBunkerUri = toResumableBunkerURI(candidate.bunkerUri);
      if (resumableBunkerUri !== candidate.bunkerUri) {
        await clearSession(options);
        return null;
      }

      const wrappingKey = await keyStore.getKey();
      if (!wrappingKey || !isNonExtractableAesGcmKey(wrappingKey)) {
        await clearSession(options);
        return null;
      }

      const ivBytes = base64ToBytes(candidate.iv);
      const ctBytes = base64ToBytes(candidate.ct);
      if (ivBytes.byteLength !== AES_GCM_IV_BYTES || ctBytes.byteLength === 0) {
        await clearSession(options);
        return null;
      }

      const expectedPubkey = candidate.pubkey.toLowerCase();
      const decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(ivBytes),
          additionalData: buildBunkerAdditionalData(expectedPubkey, resumableBunkerUri),
        },
        wrappingKey,
        toArrayBuffer(ctBytes)
      );

      const clientSecretKey = new Uint8Array(decryptedBuffer);
      if (clientSecretKey.byteLength !== SECRET_KEY_BYTES) {
        clientSecretKey.fill(0);
        await clearSession(options);
        return null;
      }

      return {
        method: 'bunker',
        pubkey: expectedPubkey,
        bunkerUri: resumableBunkerUri,
        clientSecretKey,
      };
    } catch {
      await clearSession(options);
      return null;
    }
  }

  if (
    (candidate.method === 'nsec' || candidate.method === 'generated') &&
    candidate.v === VAULT_VERSION &&
    typeof candidate.pubkey === 'string' &&
    PUBKEY_HEX_REGEX.test(candidate.pubkey) &&
    typeof candidate.iv === 'string' &&
    typeof candidate.ct === 'string'
  ) {
    try {
      const wrappingKey = await keyStore.getKey();
      if (!wrappingKey || !isNonExtractableAesGcmKey(wrappingKey)) {
        await clearSession(options);
        return null;
      }

      const ivBytes = base64ToBytes(candidate.iv);
      const ctBytes = base64ToBytes(candidate.ct);
      if (ivBytes.byteLength !== AES_GCM_IV_BYTES || ctBytes.byteLength === 0) {
        await clearSession(options);
        return null;
      }

      const expectedPubkey = candidate.pubkey.toLowerCase();
      const decryptedBuffer = await crypto.subtle.decrypt(
        {
          name: 'AES-GCM',
          iv: toArrayBuffer(ivBytes),
          additionalData: buildAdditionalData(candidate.method, expectedPubkey),
        },
        wrappingKey,
        toArrayBuffer(ctBytes)
      );

      const secretKey = new Uint8Array(decryptedBuffer);
      if (secretKey.byteLength !== SECRET_KEY_BYTES) {
        secretKey.fill(0);
        await clearSession(options);
        return null;
      }

      const derivedPubkey = getPublicKey(secretKey).toLowerCase();
      if (derivedPubkey !== expectedPubkey) {
        secretKey.fill(0);
        await clearSession(options);
        return null;
      }

      return {
        method: candidate.method,
        pubkey: derivedPubkey,
        secretKey,
      };
    } catch {
      await clearSession(options);
      return null;
    }
  }

  await clearSession(options);
  return null;
}
