/**
 * Webhook HMAC-SHA256 Signature Generator and Verifier
 * Uses Web Crypto API (crypto.subtle) for edge runtime compatibility.
 */

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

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

/**
 * Constant-time comparison between two Uint8Arrays to prevent timing attacks.
 */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) {
    diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  }
  return diff === 0;
}

async function computeHmacSha256(message: string, secret: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );

  const signatureBuffer = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return bytesToHex(new Uint8Array(signatureBuffer));
}

/**
 * Generates an X-Nostr-Newsletter-Signature header string.
 * Format: `t=<timestamp>,v1=<hmac_sha256_hex>`
 */
export async function generateWebhookSignature(
  rawBody: string,
  secret: string,
  timestamp?: number
): Promise<string> {
  const t = timestamp ?? Math.floor(Date.now() / 1000);
  const payloadToSign = `${t}.${rawBody}`;
  const hmacHex = await computeHmacSha256(payloadToSign, secret);
  return `t=${t},v1=${hmacHex}`;
}

/**
 * Verifies an incoming webhook signature against the raw request body and secret.
 * Replay protection tolerance window defaults to 300 seconds (5 minutes).
 */
export async function verifyWebhookSignature(
  rawBody: string,
  signatureHeader: string,
  secret: string,
  toleranceSeconds: number = 300
): Promise<boolean> {
  if (!signatureHeader || !secret || typeof rawBody !== 'string') {
    return false;
  }

  const parts = signatureHeader.split(',');
  const timestampPart = parts.find((p) => p.startsWith('t='));
  const sigPart = parts.find((p) => p.startsWith('v1='));

  if (!timestampPart || !sigPart) {
    return false;
  }

  const timestamp = parseInt(timestampPart.slice(2), 10);
  const signatureHex = sigPart.slice(3).trim();

  if (isNaN(timestamp) || !signatureHex) {
    return false;
  }

  // Check timestamp freshness against replay attacks
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - timestamp) > toleranceSeconds) {
    return false;
  }

  const payloadToSign = `${timestamp}.${rawBody}`;
  const expectedHex = await computeHmacSha256(payloadToSign, secret);

  try {
    const sigBytes = hexToBytes(signatureHex);
    const expectedBytes = hexToBytes(expectedHex);
    return timingSafeEqual(sigBytes, expectedBytes);
  } catch {
    return false;
  }
}
