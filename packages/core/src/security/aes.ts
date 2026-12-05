/**
 * AES-256-GCM Encryption and Decryption Utility
 * Uses Web Crypto API (crypto.subtle) for Cloudflare Workers & edge runtime compatibility.
 */

function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) {
    throw new Error('Invalid hex string length');
  }
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < hex.length; i += 2) {
    bytes[i / 2] = parseInt(hex.slice(i, i + 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

async function deriveKey(secretKeyHex: string): Promise<CryptoKey> {
  if (!secretKeyHex || secretKeyHex.length !== 64 || !/^[0-9a-fA-F]{64}$/.test(secretKeyHex)) {
    throw new Error('Encryption key must be exactly 32 bytes (64 hex characters) for AES-256-GCM');
  }
  const keyBytes = hexToBytes(secretKeyHex);

  return await crypto.subtle.importKey(
    'raw',
    keyBytes as BufferSource,
    { name: 'AES-GCM' },
    false,
    ['encrypt', 'decrypt']
  );
}

/**
 * Generates a cryptographically secure 256-bit (32-byte / 64-hex) secret key.
 */
export function generateEncryptionKey(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return bytesToHex(bytes);
}

/**
 * Encrypts a plaintext string with AES-256-GCM.
 * Output format: `iv_hex:ciphertext_and_tag_hex`
 */
export async function encryptSecret(plaintext: string, secretKeyHex: string): Promise<string> {
  if (!plaintext) {
    throw new Error('Plaintext cannot be empty');
  }

  const key = await deriveKey(secretKeyHex);
  const iv = crypto.getRandomValues(new Uint8Array(12)); // 96-bit IV standard for GCM
  const encodedPlaintext = new TextEncoder().encode(plaintext);

  const encryptedBuffer = await crypto.subtle.encrypt(
    {
      name: 'AES-GCM',
      iv: iv as BufferSource,
      tagLength: 128, // 128-bit authentication tag
    },
    key,
    encodedPlaintext
  );

  const ivHex = bytesToHex(iv);
  const cipherHex = bytesToHex(new Uint8Array(encryptedBuffer));

  return `${ivHex}:${cipherHex}`;
}

/**
 * Decrypts an `iv_hex:ciphertext_and_tag_hex` payload with AES-256-GCM.
 * Fails safely on tampering, truncation, or key mismatch.
 */
export async function decryptSecret(encryptedPayload: string, secretKeyHex: string): Promise<string> {
  if (!encryptedPayload || !encryptedPayload.includes(':')) {
    throw new Error('Invalid encrypted payload format. Expected "iv:ciphertext"');
  }

  const parts = encryptedPayload.split(':');
  if (parts.length !== 2) {
    throw new Error('Malformed ciphertext payload structure');
  }

  const [ivHex, cipherHex] = parts;
  if (!ivHex || !cipherHex || ivHex.length !== 24 || cipherHex.length % 2 !== 0) {
    throw new Error('Invalid IV or ciphertext hex encoding');
  }

  try {
    const key = await deriveKey(secretKeyHex);
    const iv = hexToBytes(ivHex);
    const cipherBytes = hexToBytes(cipherHex);

    const decryptedBuffer = await crypto.subtle.decrypt(
      {
        name: 'AES-GCM',
        iv: iv as BufferSource,
        tagLength: 128,
      },
      key,
      cipherBytes as BufferSource
    );

    return new TextDecoder().decode(decryptedBuffer);
  } catch (err) {
    throw new Error(`Decryption failed: ${(err as Error).message || 'Authentication tag mismatch or corrupted ciphertext'}`);
  }
}
