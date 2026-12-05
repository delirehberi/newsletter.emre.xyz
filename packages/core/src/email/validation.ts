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
 * Formats an RFC 2822 sender string, e.g. "Alice <alice@example.com>" or "alice@example.com".
 */
export function formatSenderAddress(fromEmail: string, fromName?: string): string {
  const cleanEmail = fromEmail.trim().toLowerCase();
  if (!fromName || !fromName.trim()) {
    return cleanEmail;
  }

  const cleanName = fromName.trim().replace(/[\r\n"]/g, '');
  return `${cleanName} <${cleanEmail}>`;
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

