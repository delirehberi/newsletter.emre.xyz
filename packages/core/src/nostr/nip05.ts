/**
 * NIP-05 Identifier Verification
 * Confirms that `name@domain` maps to a pubkey via https://domain/.well-known/nostr.json?name=name.
 */

import { validateWebhookUrl } from '../webhooks/ssrf';

const MAX_NOSTR_JSON_BYTES = 64 * 1024;

export interface Nip05Identifier {
  name: string;
  domain: string;
  /** Lowercased `name@domain`. */
  normalized: string;
}

export type Nip05Verification = { valid: true; identifier: Nip05Identifier } | { valid: false; error: string };

/**
 * Parses a NIP-05 identifier. A bare domain is read as `_@domain`, per NIP-05.
 * Returns null when the local part or the domain is not valid.
 */
export function parseNip05Identifier(raw: unknown): Nip05Identifier | null {
  if (typeof raw !== 'string') return null;
  const value = raw.trim().toLowerCase();
  if (value.length === 0 || value.length > 253) return null;

  const at = value.lastIndexOf('@');
  const name = at === -1 ? '_' : value.slice(0, at);
  const domain = at === -1 ? value : value.slice(at + 1);

  if (!/^[a-z0-9._-]+$/.test(name)) return null;
  if (!/^(?=.{1,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain)) return null;

  return { name, domain, normalized: `${name}@${domain}` };
}

/**
 * Verifies that a NIP-05 identifier resolves to `pubkey`.
 * Redirects are not followed (NIP-05 requires fetchers to ignore them), private and loopback
 * hosts are refused, and responses are size-limited.
 */
export async function verifyNip05(
  rawIdentifier: unknown,
  pubkey: string,
  fetchFn: typeof fetch = fetch
): Promise<Nip05Verification> {
  const identifier = parseNip05Identifier(rawIdentifier);
  if (!identifier) {
    return { valid: false, error: 'Invalid NIP-05 identifier' };
  }

  const url = `https://${identifier.domain}/.well-known/nostr.json?name=${encodeURIComponent(identifier.name)}`;
  const target = validateWebhookUrl(url);
  if (!target.allowed) {
    return { valid: false, error: `NIP-05 domain is not allowed: ${target.reason}` };
  }

  let body: string;
  try {
    const response = await fetchFn(url, {
      headers: { Accept: 'application/json' },
      redirect: 'manual',
      signal: AbortSignal.timeout(5000),
    });
    if (response.status !== 200) {
      return { valid: false, error: `NIP-05 lookup returned HTTP ${response.status}` };
    }
    body = await response.text();
  } catch (error) {
    return { valid: false, error: `NIP-05 lookup failed: ${(error as Error).message}` };
  }

  if (body.length > MAX_NOSTR_JSON_BYTES) {
    return { valid: false, error: 'NIP-05 response is too large' };
  }

  let names: unknown;
  try {
    names = (JSON.parse(body) as { names?: unknown }).names;
  } catch {
    return { valid: false, error: 'NIP-05 response is not valid JSON' };
  }

  const mapped =
    names && typeof names === 'object' ? (names as Record<string, unknown>)[identifier.name] : undefined;
  if (typeof mapped !== 'string' || mapped.toLowerCase() !== pubkey.toLowerCase()) {
    return { valid: false, error: 'NIP-05 identifier does not point to this pubkey' };
  }

  return { valid: true, identifier };
}
