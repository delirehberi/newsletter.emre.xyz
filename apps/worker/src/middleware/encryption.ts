import { encryptSecret, decryptSecret } from '@nostr-newsletter/core';

const APP_SECRET_PATTERN = /^[0-9a-fA-F]{64}$/;

// Deterministic key used only when the worker explicitly runs with ENVIRONMENT=development.
const DEVELOPMENT_FALLBACK_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';

/**
 * Returns the 64-hex-character (32-byte) master secret key from the environment.
 * Throws when APP_SECRET is missing or malformed, unless running in explicit development mode.
 */
export function getAppSecret(envSecret?: string, environment?: string): string {
  if (envSecret && APP_SECRET_PATTERN.test(envSecret)) {
    return envSecret;
  }
  if (environment === 'development') {
    return DEVELOPMENT_FALLBACK_SECRET;
  }
  throw new Error('APP_SECRET must be configured as a 64-character hex string');
}

/**
 * Encrypts a plaintext string using the worker's configured AES-256-GCM secret.
 */
export async function encryptWithAppSecret(
  plaintext: string,
  envSecret?: string,
  environment?: string
): Promise<{
  encryptedPayload: string;
  iv: string;
  authTag: string;
}> {
  const secretKeyHex = getAppSecret(envSecret, environment);
  const combined = await encryptSecret(plaintext, secretKeyHex);
  const parts = combined.split(':');
  const ivHex = parts[0] || '';
  const cipherHex = parts[1] || '';

  // Extract trailing 32 hex chars (16 bytes) as auth tag representation
  const authTag = cipherHex.slice(-32);

  return {
    encryptedPayload: combined,
    iv: ivHex,
    authTag,
  };
}

/**
 * Decrypts an encrypted payload using the worker's configured AES-256-GCM secret.
 */
export async function decryptWithAppSecret(
  encryptedPayload: string,
  envSecret?: string,
  environment?: string
): Promise<string> {
  const secretKeyHex = getAppSecret(envSecret, environment);
  return await decryptSecret(encryptedPayload, secretKeyHex);
}

/** Masked placeholder returned for webhook secrets on read/update API responses. */
export const MASKED_WEBHOOK_SECRET = 'whsec_••••••••';

/**
 * Checks whether a stored secret string is in AES-256-GCM `ivHex:cipherHex` format.
 */
export function isEncryptedSecretPayload(value: string): boolean {
  if (!value || !value.includes(':')) {
    return false;
  }
  const parts = value.split(':');
  if (parts.length !== 2) {
    return false;
  }
  const [ivHex, cipherHex] = parts;
  if (!ivHex || !cipherHex) {
    return false;
  }
  return (
    ivHex.length === 24 &&
    /^[0-9a-fA-F]{24}$/.test(ivHex) &&
    cipherHex.length >= 34 &&
    cipherHex.length % 2 === 0 &&
    /^[0-9a-fA-F]+$/.test(cipherHex)
  );
}

/**
 * Decrypts a stored webhook signing secret using AES-256-GCM.
 * Gracefully handles legacy plaintext 64-hex secrets if any exist prior to rotation.
 */
export async function decryptWebhookSecret(
  storedSecret: string,
  envSecret?: string,
  environment?: string
): Promise<string> {
  if (isEncryptedSecretPayload(storedSecret)) {
    return await decryptWithAppSecret(storedSecret, envSecret, environment);
  }
  if (/^[0-9a-fA-F]{64}$/.test(storedSecret) || storedSecret.startsWith('whsec_')) {
    return storedSecret;
  }
  throw new Error('Stored webhook secret is neither a valid encrypted payload nor a legacy secret');
}

