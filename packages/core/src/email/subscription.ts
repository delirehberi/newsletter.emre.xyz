/**
 * Newsletter Subscription Helpers
 * Token generation, URL construction, and verification logic for double opt-in.
 */

/**
 * Generates a cryptographically secure 64-character hex subscription token.
 */
export function generateSubscriptionToken(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Constructs a fully qualified confirmation URL.
 */
export function buildConfirmationUrl(baseUrl: string, token: string): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const url = new URL(`${cleanBase}/api/public/confirm-subscription`);
  url.searchParams.set('token', token);
  return url.toString();
}

/**
 * Validates whether a token's expiry timestamp (in seconds) has elapsed.
 */
export function isTokenExpired(expiresAt: number, nowSeconds = Math.floor(Date.now() / 1000)): boolean {
  return expiresAt <= nowSeconds;
}

/**
 * Default expiration window for double opt-in tokens in seconds (48 hours).
 */
export const DEFAULT_OPT_IN_EXPIRATION_SECONDS = 48 * 3600;
