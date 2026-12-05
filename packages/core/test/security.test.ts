import { describe, it, expect } from 'vitest';
import { encryptSecret, decryptSecret } from '../src/security/aes';

describe('AES-256-GCM Security Module', () => {
  const validKeyHex = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

  it('encrypts and decrypts secret plaintext correctly', async () => {
    const originalText = 'nostr+walletconnect://wallet_pubkey?relay=wss://relay.damus.io&secret=my_secret_key';
    const encrypted = await encryptSecret(originalText, validKeyHex);

    expect(encrypted).toContain(':');
    const [ivHex, cipherHex] = encrypted.split(':');
    expect(ivHex).toHaveLength(24); // 12 bytes = 24 hex chars
    expect(cipherHex.length).toBeGreaterThan(0);

    const decrypted = await decryptSecret(encrypted, validKeyHex);
    expect(decrypted).toBe(originalText);
  });

  it('fails decryption with wrong key', async () => {
    const wrongKeyHex = 'fedcba9876543210fedcba9876543210fedcba9876543210fedcba9876543210';
    const encrypted = await encryptSecret('sensitive_api_token_re_12345', validKeyHex);

    await expect(decryptSecret(encrypted, wrongKeyHex)).rejects.toThrow();
  });

  it('rejects invalid key lengths', async () => {
    await expect(encryptSecret('data', 'short_key')).rejects.toThrow(/must be exactly 32 bytes/);
  });

  it('rejects malformed encrypted payload strings', async () => {
    await expect(decryptSecret('malformed_payload_without_colon', validKeyHex)).rejects.toThrow();
  });
});
