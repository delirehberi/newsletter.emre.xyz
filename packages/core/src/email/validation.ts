/**
 * Sender Identity Validation & Formatting
 * Enforces RFC 5322 compliance and protects against SMTP CRLF header injection.
 */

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
  username?: string | null;
  nip05?: string | null;
}

/**
 * Resolves a safe, read-only system sender address for creators using the built-in platform provider.
 * Follows the configurable domain format: no-reply@<sanitized-user>.<PLATFORM_EMAIL_DOMAIN>
 */
export function resolveBuiltinSenderAddress(params: ResolveBuiltinSenderParams): string {
  const rawDomain = (params.platformDomain || '').trim().replace(/^@+/, '');
  const domain = rawDomain.length > 0 ? rawDomain : 'newsletter.local';

  // Extract candidate prefix from nip05, username, npub, or pubkey
  let rawPrefix = '';
  if (params.nip05 && params.nip05.includes('@')) {
    const nip05Local = params.nip05.split('@')[0]?.trim();
    if (nip05Local && nip05Local !== '_') {
      rawPrefix = nip05Local;
    }
  }

  if (!rawPrefix && params.username) {
    rawPrefix = params.username.trim();
  }

  if (!rawPrefix && params.npub) {
    rawPrefix = params.npub.trim().slice(0, 12);
  }

  if (!rawPrefix && params.pubkey) {
    rawPrefix = params.pubkey.trim().slice(0, 10);
  }

  const sanitizedPrefix = rawPrefix
    .toLowerCase()
    .replace(/[^a-z0-9-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 32);

  if (sanitizedPrefix.length > 0 && sanitizedPrefix !== 'no-reply' && sanitizedPrefix !== 'noreply') {
    return `no-reply@${sanitizedPrefix}.${domain}`;
  }

  return `no-reply@${domain}`;
}

