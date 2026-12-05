import { describe, it, expect, beforeEach } from 'vitest';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools';
import {
  createNip98Header,
  verifyNip98Header,
  computePayloadHash,
  MemoryReplayStore,
  normalizeNip98Url,
} from '../src/nostr/nip98';

describe('NIP-98 Security Audit & Cryptographic Hardening', () => {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  const attackerSecretKey = generateSecretKey();
  const attackerPubkey = getPublicKey(attackerSecretKey);

  const testUrl = 'https://api.nostrnewsletter.com/api/v1/newsletters/publish';
  const testMethod = 'POST';
  const testPayload = JSON.stringify({ newsletterId: 'nl_123', targetAudience: 'all' });

  let replayStore: MemoryReplayStore;

  beforeEach(() => {
    replayStore = new MemoryReplayStore();
  });

  describe('Cryptographic Signature & Identity Validation', () => {
    it('validates authentic signatures with matching pubkey', async () => {
      const authHeader = createNip98Header(testUrl, testMethod, secretKey);
      const result = await verifyNip98Header(authHeader, testUrl, testMethod, { replayStore });

      expect(result.valid).toBe(true);
      expect(result.pubkey).toBe(pubkey);
      expect(result.eventId).toBeDefined();
    });

    it('rejects tampered base64 JSON payload', async () => {
      const authHeader = createNip98Header(testUrl, testMethod, secretKey);
      const base64 = authHeader.split(' ')[1]!;
      const eventJson = atob(base64);
      const tamperedJson = eventJson.replace(pubkey, attackerPubkey);
      const tamperedHeader = `Nostr ${btoa(tamperedJson)}`;

      const result = await verifyNip98Header(tamperedHeader, testUrl, testMethod, { replayStore });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/signature/i);
    });

    it('rejects invalid Schnorr signatures', async () => {
      const authHeader = createNip98Header(testUrl, testMethod, secretKey);
      const base64 = authHeader.split(' ')[1]!;
      const event = JSON.parse(atob(base64));
      event.sig = 'f'.repeat(128); // Bogus signature
      const bogusHeader = `Nostr ${btoa(JSON.stringify(event))}`;

      const result = await verifyNip98Header(bogusHeader, testUrl, testMethod, { replayStore });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/invalid schnorr signature/i);
    });
  });

  describe('Replay Attack Prevention', () => {
    it('prevents reusing identical event signature (Replay Attack)', async () => {
      const authHeader = createNip98Header(testUrl, testMethod, secretKey);

      // First request: valid
      const firstAttempt = await verifyNip98Header(authHeader, testUrl, testMethod, { replayStore });
      expect(firstAttempt.valid).toBe(true);

      // Second request (replayed identical header): must be rejected
      const replayAttempt = await verifyNip98Header(authHeader, testUrl, testMethod, { replayStore });
      expect(replayAttempt.valid).toBe(false);
      expect(replayAttempt.error).toMatch(/replay attack detected/i);
    });

    it('permits new distinct signatures from same pubkey', async () => {
      const header1 = createNip98Header('https://api.nostrnewsletter.com/api/v1/newsletters/1', 'GET', secretKey);
      const res1 = await verifyNip98Header(header1, 'https://api.nostrnewsletter.com/api/v1/newsletters/1', 'GET', { replayStore });
      expect(res1.valid).toBe(true);

      const header2 = createNip98Header('https://api.nostrnewsletter.com/api/v1/newsletters/2', 'GET', secretKey);
      const res2 = await verifyNip98Header(header2, 'https://api.nostrnewsletter.com/api/v1/newsletters/2', 'GET', { replayStore });
      expect(res2.valid).toBe(true);
    });

    it('permits rapid consecutive requests to the exact same URL in the same second (unique nonces)', async () => {
      const sameUrl = 'https://api.nostrnewsletter.com/api/v1/newsletters?page=1&limit=5';
      const header1 = createNip98Header(sameUrl, 'GET', secretKey);
      const header2 = createNip98Header(sameUrl, 'GET', secretKey);

      expect(header1).not.toBe(header2); // Distinct events

      const res1 = await verifyNip98Header(header1, sameUrl, 'GET', { replayStore });
      expect(res1.valid).toBe(true);

      const res2 = await verifyNip98Header(header2, sameUrl, 'GET', { replayStore });
      expect(res2.valid).toBe(true);
    });
  });

  describe('Timestamp Freshness & Skew Windows', () => {
    it('rejects events with timestamps in the distant past (expired)', async () => {
      const pastTime = Math.floor(Date.now() / 1000) - 300; // 5 minutes ago
      const template = {
        kind: 27235,
        created_at: pastTime,
        tags: [
          ['u', normalizeNip98Url(testUrl)],
          ['method', testMethod],
        ],
        content: '',
      };
      const signed = finalizeEvent(template, secretKey);
      const header = `Nostr ${btoa(JSON.stringify(signed))}`;

      const result = await verifyNip98Header(header, testUrl, testMethod, { toleranceSeconds: 60, replayStore });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/expired or in future/i);
    });

    it('rejects events with timestamps in the distant future (clock skew/forgery)', async () => {
      const futureTime = Math.floor(Date.now() / 1000) + 300; // 5 minutes in future
      const template = {
        kind: 27235,
        created_at: futureTime,
        tags: [
          ['u', normalizeNip98Url(testUrl)],
          ['method', testMethod],
        ],
        content: '',
      };
      const signed = finalizeEvent(template, secretKey);
      const header = `Nostr ${btoa(JSON.stringify(signed))}`;

      const result = await verifyNip98Header(header, testUrl, testMethod, { toleranceSeconds: 60, replayStore });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/expired or in future/i);
    });
  });

  describe('Payload Body SHA-256 Hashing Verification', () => {
    it('verifies correct payload hash tag in request body', async () => {
      const payloadHash = await computePayloadHash(testPayload);
      const header = createNip98Header(testUrl, testMethod, secretKey, payloadHash);

      const result = await verifyNip98Header(header, testUrl, testMethod, {
        expectedPayloadHash: payloadHash,
        replayStore,
      });
      expect(result.valid).toBe(true);
    });

    it('rejects payload body tampering (hash mismatch)', async () => {
      const originalHash = await computePayloadHash(testPayload);
      const header = createNip98Header(testUrl, testMethod, secretKey, originalHash);

      const tamperedPayload = JSON.stringify({ newsletterId: 'nl_123', targetAudience: 'attacker_target' });
      const tamperedHash = await computePayloadHash(tamperedPayload);

      const result = await verifyNip98Header(header, testUrl, testMethod, {
        expectedPayloadHash: tamperedHash,
        replayStore,
      });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/payload sha256 hash mismatch/i);
    });
  });

  describe('Method & URL Canonicalization', () => {
    it('normalizes URLs with trailing slashes correctly', () => {
      expect(normalizeNip98Url('https://api.nostrnewsletter.com/')).toBe('https://api.nostrnewsletter.com');
      expect(normalizeNip98Url('https://api.nostrnewsletter.com/api/v1')).toBe('https://api.nostrnewsletter.com/api/v1');
      expect(normalizeNip98Url('https://api.nostrnewsletter.com/api/v1?page=1')).toBe('https://api.nostrnewsletter.com/api/v1?page=1');
    });

    it('rejects wrong HTTP verbs', async () => {
      const header = createNip98Header(testUrl, 'POST', secretKey);
      const result = await verifyNip98Header(header, testUrl, 'DELETE', { replayStore });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/http method mismatch/i);
    });

    it('tolerates dev proxy loopback port differences when pathname and query match', async () => {
      const clientUrl = 'http://localhost:3000/api/auth/login';
      const workerUrl = 'http://127.0.0.1:8787/api/auth/login';
      const header = createNip98Header(clientUrl, 'POST', secretKey);
      const result = await verifyNip98Header(header, workerUrl, 'POST', { replayStore });
      expect(result.valid).toBe(true);
    });

    it('tolerates dev proxy loopback with query params', async () => {
      const clientUrl = 'http://localhost:3000/api/newsletters?page=1&limit=5';
      const workerUrl = 'http://127.0.0.1:8787/api/newsletters?page=1&limit=5';
      const header = createNip98Header(clientUrl, 'GET', secretKey);
      const result = await verifyNip98Header(header, workerUrl, 'GET', { replayStore });
      expect(result.valid).toBe(true);
    });

    it('rejects loopback requests if pathname does not match', async () => {
      const clientUrl = 'http://localhost:3000/api/auth/login';
      const workerUrl = 'http://127.0.0.1:8787/api/billing/balance';
      const header = createNip98Header(clientUrl, 'POST', secretKey);
      const result = await verifyNip98Header(header, workerUrl, 'POST', { replayStore });
      expect(result.valid).toBe(false);
      expect(result.error).toMatch(/URL mismatch/i);
    });
  });
});

