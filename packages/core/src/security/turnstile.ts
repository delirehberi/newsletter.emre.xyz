/**
 * Cloudflare Turnstile server-side verification (Siteverify).
 */

export const TURNSTILE_SITEVERIFY_URL = 'https://challenges.cloudflare.com/turnstile/v0/siteverify';
export const TURNSTILE_SCRIPT_URL = 'https://challenges.cloudflare.com/turnstile/v0/api.js';

/** Turnstile tokens are at most 2048 characters. */
const MAX_TOKEN_LENGTH = 2048;

export interface TurnstileVerification {
  success: boolean;
  errorCodes: string[];
}

/**
 * Verifies a Turnstile response token with Siteverify. Each token is single-use and expires
 * after 300 seconds; Siteverify enforces both. Network failures and malformed tokens fail closed.
 */
export async function verifyTurnstileToken(
  secret: string,
  token: unknown,
  remoteIp?: string | null,
  fetchFn: typeof fetch = fetch
): Promise<TurnstileVerification> {
  if (typeof token !== 'string' || token.length === 0 || token.length > MAX_TOKEN_LENGTH) {
    return { success: false, errorCodes: ['missing-input-response'] };
  }

  const form = new URLSearchParams({ secret, response: token });
  if (remoteIp && remoteIp !== 'unknown') form.set('remoteip', remoteIp);

  try {
    const response = await fetchFn(TURNSTILE_SITEVERIFY_URL, {
      method: 'POST',
      body: form,
      signal: AbortSignal.timeout(5000),
    });
    if (!response.ok) {
      return { success: false, errorCodes: [`http-${response.status}`] };
    }
    const outcome = (await response.json()) as { success?: unknown; 'error-codes'?: unknown };
    const errorCodes = Array.isArray(outcome['error-codes'])
      ? outcome['error-codes'].filter((code): code is string => typeof code === 'string')
      : [];
    return { success: outcome.success === true, errorCodes };
  } catch (error) {
    return { success: false, errorCodes: [`network-error: ${(error as Error).message}`] };
  }
}
