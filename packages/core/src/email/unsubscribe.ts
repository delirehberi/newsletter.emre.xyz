/**
 * Signed Unsubscribe Links
 * HMAC-SHA256 tokens bind an unsubscribe URL to a specific contact and campaign so that
 * recipients can unsubscribe in one click while third parties cannot unsubscribe arbitrary contacts.
 */

/**
 * Merge tag placed in compiled newsletter HTML. The email queue consumer replaces it
 * with a per-recipient signed URL at send time.
 */
export const UNSUBSCRIBE_URL_PLACEHOLDER = '{{UNSUBSCRIBE_URL}}';

/**
 * Unsubscribe URL format stored in newsletters compiled before signed links existed.
 */
const LEGACY_UNSUBSCRIBE_URL_PATTERN =
  /https:\/\/newsletter\.emre\.xyz\/unsubscribe\?id=\{\{RECIPIENT_ID\}\}/g;

const UNSUBSCRIBE_SIGNATURE_PATTERN = /^[0-9a-f]{64}$/;

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function unsubscribeMessage(contactId: string, campaignId: string | null | undefined): string {
  return `unsubscribe|${contactId}|${campaignId ?? ''}`;
}

/**
 * Signs `contactId|campaignId` with HMAC-SHA256 and returns the hex digest.
 */
export async function signUnsubscribeToken(
  contactId: string,
  campaignId: string | null | undefined,
  secret: string
): Promise<string> {
  if (!contactId) {
    throw new Error('contactId is required to sign an unsubscribe token');
  }
  if (!secret) {
    throw new Error('A signing secret is required to sign an unsubscribe token');
  }

  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const signature = await crypto.subtle.sign(
    'HMAC',
    key,
    enc.encode(unsubscribeMessage(contactId, campaignId))
  );
  return bytesToHex(new Uint8Array(signature));
}

/**
 * Verifies an unsubscribe signature in constant time.
 */
export async function verifyUnsubscribeToken(
  contactId: string,
  campaignId: string | null | undefined,
  signature: string | null | undefined,
  secret: string
): Promise<boolean> {
  if (!contactId || !signature || !secret) {
    return false;
  }
  const provided = signature.toLowerCase();
  if (!UNSUBSCRIBE_SIGNATURE_PATTERN.test(provided)) {
    return false;
  }

  const expected = await signUnsubscribeToken(contactId, campaignId, secret);
  let diff = 0;
  for (let i = 0; i < expected.length; i++) {
    diff |= expected.charCodeAt(i) ^ provided.charCodeAt(i);
  }
  return diff === 0;
}

/**
 * Builds the public one-click unsubscribe URL served by `/api/public/unsubscribe`.
 */
export function buildUnsubscribeUrl(
  baseUrl: string,
  contactId: string,
  campaignId: string | null | undefined,
  signature: string
): string {
  const cleanBase = baseUrl.trim().replace(/\/+$/, '');
  const url = new URL(`${cleanBase}/api/public/unsubscribe`);
  url.searchParams.set('id', contactId);
  if (campaignId) {
    url.searchParams.set('c', campaignId);
  }
  url.searchParams.set('sig', signature);
  return url.toString();
}

/**
 * Replaces unsubscribe merge tags (current placeholder and legacy stored URL) in HTML
 * with the given recipient URL. The URL is attribute-escaped for safe insertion.
 */
export function applyUnsubscribeUrl(html: string, unsubscribeUrl: string): string {
  const escapedUrl = unsubscribeUrl.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
  return html
    .split(UNSUBSCRIBE_URL_PLACEHOLDER)
    .join(escapedUrl)
    .replace(LEGACY_UNSUBSCRIBE_URL_PATTERN, escapedUrl);
}
