import { describe, it, expect } from 'vitest';
import {
  getAppSecret,
  encryptWithAppSecret,
  decryptWithAppSecret,
} from '../src/middleware/encryption';

const VALID_SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

describe('Security: APP_SECRET encryption key handling', () => {
  it('Security: getAppSecret throws when APP_SECRET is missing outside development', () => {
    expect(() => getAppSecret(undefined)).toThrow(/APP_SECRET/);
    expect(() => getAppSecret(undefined, 'production')).toThrow(/APP_SECRET/);
  });

  it('Security: getAppSecret throws when APP_SECRET is malformed', () => {
    expect(() => getAppSecret('too-short')).toThrow(/APP_SECRET/);
    expect(() => getAppSecret('z'.repeat(64))).toThrow(/APP_SECRET/);
  });

  it('Security: encrypt and decrypt throw without a valid secret outside development', async () => {
    await expect(encryptWithAppSecret('provider-api-key', undefined)).rejects.toThrow(/APP_SECRET/);
    const { encryptedPayload } = await encryptWithAppSecret('provider-api-key', VALID_SECRET);
    await expect(decryptWithAppSecret(encryptedPayload, '')).rejects.toThrow(/APP_SECRET/);
  });

  it('returns the configured secret and round-trips with it', async () => {
    expect(getAppSecret(VALID_SECRET)).toBe(VALID_SECRET);
    const { encryptedPayload } = await encryptWithAppSecret('re_live_key', VALID_SECRET);
    await expect(decryptWithAppSecret(encryptedPayload, VALID_SECRET)).resolves.toBe('re_live_key');
  });

  it('allows the deterministic fallback only with ENVIRONMENT=development', async () => {
    const dev = getAppSecret(undefined, 'development');
    expect(dev).toMatch(/^[0-9a-f]{64}$/);
    const { encryptedPayload } = await encryptWithAppSecret('dev-key', undefined, 'development');
    await expect(decryptWithAppSecret(encryptedPayload, undefined, 'development')).resolves.toBe('dev-key');
  });
});
