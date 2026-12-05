import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { createNip98Header, verifyNip98Header, pubkeyToNpub } from '@nostr-newsletter/core';
import { encryptWithAppSecret, decryptWithAppSecret, getAppSecret } from '../src/middleware/encryption';

describe('Worker Security & NIP-98 Middleware', () => {
  const secretKey = generateSecretKey();
  const hexPubkey = getPublicKey(secretKey);

  it('validates a freshly signed NIP-98 Authorization header', async () => {
    const url = 'https://api.nostr-newsletter.internal/api/auth/login';
    const method = 'POST';
    const authHeader = createNip98Header(url, method, secretKey);

    const validation = await verifyNip98Header(authHeader, url, method, { replayStore: null });
    expect(validation.valid).toBe(true);
    expect(validation.pubkey).toBe(hexPubkey);
  });

  it('rejects an expired or invalid NIP-98 Authorization header', async () => {
    const validation = await verifyNip98Header('Bearer invalid-base64', 'https://api.nostr-newsletter.internal/api/auth/login', 'POST');
    expect(validation.valid).toBe(false);
    expect(validation.error).toBeDefined();
  });

  it('correctly maps hex pubkey to npub format', () => {
    const npub = pubkeyToNpub(hexPubkey);
    expect(npub.startsWith('npub1')).toBe(true);
  });

  it('encrypts and decrypts secrets with AES-256-GCM using app secret', async () => {
    const rawSecret = 'nsec1deadbeef0123456789abcdef0123456789abcdef0123456789abcdef';
    const appSecret = getAppSecret('0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef');

    const encrypted = await encryptWithAppSecret(rawSecret, appSecret);
    expect(encrypted.encryptedPayload).toContain(':');
    expect(encrypted.iv).toHaveLength(24); // 12 bytes = 24 hex chars
    expect(encrypted.authTag).toHaveLength(32); // 16 bytes = 32 hex chars

    const decrypted = await decryptWithAppSecret(encrypted.encryptedPayload, appSecret);
    expect(decrypted).toBe(rawSecret);
  });
});
