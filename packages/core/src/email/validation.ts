/**
 * Sender Identity Validation & Formatting
 * Enforces RFC 5322 compliance and protects against SMTP CRLF header injection.
 */

import { nip19 } from 'nostr-tools';
import { pubkeyToNpub } from '../nostr/nip19';

const EMAIL_REGEX =
  /^[a-zA-Z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?(?:\.[a-zA-Z0-9](?:[a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?)+$/;

const CRLF_INJECTION_REGEX = /[\r\n\0]|%0[ad]/i;

export interface SenderValidationResult {
  valid: boolean;
  error?: string;
  normalizedFromEmail?: string;
  normalizedFromName?: string;
  normalizedReplyTo?: string;
}

/**
 * Validates an email address against RFC 5322 specifications and injection patterns.
 */
export function isValidEmailAddress(email: string): boolean {
  if (!email || typeof email !== 'string') return false;
  const trimmed = email.trim();
  if (trimmed.length > 254) return false;
  if (CRLF_INJECTION_REGEX.test(trimmed)) return false;

  const parts = trimmed.split('@');
  if (parts.length !== 2) return false;
  const [localPart, domainPart] = parts;
  if (!localPart || !domainPart || localPart.length > 64 || domainPart.length === 0) return false;

  return EMAIL_REGEX.test(trimmed);
}

/**
 * Validates and sanitizes complete sender identity configuration.
 */
export function validateSenderIdentity(params: {
  fromEmail: string;
  fromName?: string;
  replyTo?: string | null;
}): SenderValidationResult {
  const { fromEmail, fromName, replyTo } = params;

  // 1. Validate From Email
  if (!fromEmail || typeof fromEmail !== 'string') {
    return { valid: false, error: 'From email is required' };
  }
  const cleanFromEmail = fromEmail.trim().toLowerCase();
  if (!isValidEmailAddress(cleanFromEmail)) {
    return { valid: false, error: 'Invalid From email address format' };
  }

  // 2. Validate From Name
  let cleanFromName: string | undefined = undefined;
  if (fromName !== undefined && fromName !== null) {
    if (typeof fromName !== 'string') {
      return { valid: false, error: 'From name must be a string' };
    }
    const trimmedName = fromName.trim();
    if (CRLF_INJECTION_REGEX.test(trimmedName)) {
      return { valid: false, error: 'From name contains illegal newline or control characters' };
    }
    if (trimmedName.length > 100) {
      return { valid: false, error: 'From name must not exceed 100 characters' };
    }
    cleanFromName = trimmedName.length > 0 ? trimmedName : undefined;
  }

  // 3. Validate Reply-To Email (optional)
  let cleanReplyTo: string | undefined = undefined;
  if (replyTo) {
    if (typeof replyTo !== 'string') {
      return { valid: false, error: 'Reply-to must be a string' };
    }
    const trimmedReplyTo = replyTo.trim().toLowerCase();
    if (trimmedReplyTo.length > 0) {
      if (!isValidEmailAddress(trimmedReplyTo)) {
        return { valid: false, error: 'Invalid Reply-to email address format' };
      }
      cleanReplyTo = trimmedReplyTo;
    }
  }

  return {
    valid: true,
    normalizedFromEmail: cleanFromEmail,
    normalizedFromName: cleanFromName,
    normalizedReplyTo: cleanReplyTo,
  };
}

/**
 * Strips characters that cannot appear in a display name: angle brackets (they delimit the
 * mailbox) and CR/LF (header injection). Returns an empty string when nothing usable remains.
 */
export function sanitizeDisplayName(fromName: string | undefined): string {
  return (fromName ?? '').replace(/[\r\n<>]/g, '').trim();
}

/**
 * Formats an RFC 5322 mailbox, e.g. `"Support, CEO" <support@example.com>`.
 * The display name is always emitted as a quoted-string with `\` and `"` escaped, so commas,
 * colons and quotes in the name cannot split the address list. Without a usable name, returns the bare email.
 */
export function formatSenderAddress(fromEmail: string, fromName?: string): string {
  const cleanEmail = fromEmail.trim().toLowerCase();
  const cleanName = sanitizeDisplayName(fromName);
  if (!cleanName) {
    return cleanEmail;
  }

  const escapedName = cleanName.replace(/[\\"]/g, (char) => `\\${char}`);
  return `"${escapedName}" <${cleanEmail}>`;
}

export interface ResolveBuiltinSenderParams {
  platformDomain?: string | null;
  npub?: string | null;
  pubkey?: string | null;
}

/**
 * Identity labels that must never appear on the platform domain. A display name or NIP-05 local
 * part can be any of these, so platform senders are not derived from them.
 */
export const RESERVED_PLATFORM_SENDER_LABELS = [
  'abuse',
  'admin',
  'administrator',
  'billing',
  'compliance',
  'contact',
  'help',
  'hostmaster',
  'info',
  'mail',
  'newsletter',
  'no-reply',
  'noreply',
  'postmaster',
  'privacy',
  'root',
  'sales',
  'security',
  'support',
  'webmaster',
] as const;

const RESERVED_PLATFORM_SENDER_LABEL_SET = new Set<string>(RESERVED_PLATFORM_SENDER_LABELS);

/** DNS labels are at most 63 characters. A bech32 npub is exactly 63. */
const MAX_DNS_LABEL_LENGTH = 63;

export function normalizePlatformEmailDomain(platformDomain?: string | null): string {
  const raw = (platformDomain || '').trim().toLowerCase().replace(/^@+/, '').replace(/\.+$/, '');
  return raw.length > 0 ? raw : 'newsletter.local';
}

export function isReservedPlatformSenderLabel(label: string): boolean {
  return RESERVED_PLATFORM_SENDER_LABEL_SET.has(label.trim().toLowerCase());
}

/**
 * The creator's platform-sender label: their full npub. Display names and NIP-05 local parts are
 * ignored because two creators can choose the same one, including reserved names such as `support`.
 * Returns null when the npub is missing, not a real npub, or does not match `pubkey`.
 */
export function platformSenderLabel(params: ResolveBuiltinSenderParams): string | null {
  const pubkey = params.pubkey?.trim().toLowerCase() || null;
  const npub = params.npub?.trim().toLowerCase() || null;

  if (npub) {
    try {
      const decoded = nip19.decode(npub);
      if (decoded.type === 'npub' && typeof decoded.data === 'string') {
        if (pubkey && pubkey !== decoded.data.toLowerCase()) return null;
        if (npub.length > 0 && npub.length <= MAX_DNS_LABEL_LENGTH && !isReservedPlatformSenderLabel(npub)) {
          return npub;
        }
      }
    } catch {
      // A stored placeholder npub falls through to the hex pubkey below.
    }
  }

  if (pubkey && /^[0-9a-f]{64}$/.test(pubkey)) {
    const encoded = pubkeyToNpub(pubkey).toLowerCase();
    if (encoded.length === 0 || encoded.length > MAX_DNS_LABEL_LENGTH) return null;
    if (isReservedPlatformSenderLabel(encoded)) return null;
    return encoded;
  }

  return null;
}

/**
 * Built-in platform sender for one creator: `no-reply@<full-npub>.<platform domain>`.
 * The full npub is unique per key, so two creators cannot share an address.
 */
export function resolveBuiltinSenderAddress(params: ResolveBuiltinSenderParams): string {
  const label = platformSenderLabel(params);
  if (!label) {
    throw new Error('Platform sender requires the creator npub');
  }
  return `no-reply@${label}.${normalizePlatformEmailDomain(params.platformDomain)}`;
}

export function emailUsesPlatformDomain(email: string, platformDomain?: string | null): boolean {
  const host = email.trim().toLowerCase().split('@')[1];
  if (!host) return false;
  const domain = normalizePlatformEmailDomain(platformDomain);
  return host === domain || host.endsWith(`.${domain}`);
}

/**
 * Label a sender is claiming on the platform domain: the mailbox local part on the bare domain
 * (`support@platform`) or the first subdomain (`no-reply@support.platform`).
 */
export function platformIdentityLabel(email: string, platformDomain?: string | null): string | null {
  const normalized = email.trim().toLowerCase();
  const at = normalized.lastIndexOf('@');
  if (at <= 0) return null;
  const local = normalized.slice(0, at);
  const host = normalized.slice(at + 1);
  const domain = normalizePlatformEmailDomain(platformDomain);
  if (host === domain) return local;
  if (!host.endsWith(`.${domain}`)) return null;
  const subdomain = host.slice(0, -(domain.length + 1));
  return subdomain.split('.')[0] || null;
}

export interface PlatformSenderDecision {
  allowed: boolean;
  error?: string;
  normalizedFromEmail?: string;
}

/**
 * A From address on the platform domain must be exactly this creator's npub sender.
 * Addresses on any other domain are left to the creator's own provider.
 */
export function evaluatePlatformSender(
  fromEmail: string,
  params: ResolveBuiltinSenderParams
): PlatformSenderDecision {
  const identity = validateSenderIdentity({ fromEmail });
  if (!identity.valid || !identity.normalizedFromEmail) {
    return { allowed: false, error: identity.error || 'Invalid From email address format' };
  }

  const email = identity.normalizedFromEmail;
  if (!emailUsesPlatformDomain(email, params.platformDomain)) {
    return { allowed: true, normalizedFromEmail: email };
  }

  const label = platformIdentityLabel(email, params.platformDomain);
  if (label && isReservedPlatformSenderLabel(label)) {
    return { allowed: false, error: 'That sender name is reserved on the platform domain' };
  }

  const ownerLabel = platformSenderLabel(params);
  const ownerAddress = ownerLabel
    ? `no-reply@${ownerLabel}.${normalizePlatformEmailDomain(params.platformDomain)}`
    : null;
  if (!ownerAddress || email !== ownerAddress) {
    return { allowed: false, error: 'Platform sender address does not belong to this account' };
  }

  return { allowed: true, normalizedFromEmail: ownerAddress };
}

