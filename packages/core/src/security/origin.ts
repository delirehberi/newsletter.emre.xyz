/**
 * Origin Authorization & CORS Security Engine
 * Validates whether incoming form submissions originate from creator-authorized domains.
 */

/**
 * Normalizes a URL or origin string into standard protocol://host[:port] format.
 */
export function normalizeOrigin(input: string): string | null {
  if (!input || typeof input !== 'string') return null;
  const trimmed = input.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed.startsWith('http://') || trimmed.startsWith('https://') ? trimmed : `https://${trimmed}`);
    return `${url.protocol}//${url.host}`.toLowerCase();
  } catch {
    return null;
  }
}

/**
 * Parses allowed origins config from JSON string, comma-separated list, or array.
 */
export function parseAllowedOrigins(raw: string[] | string | null | undefined): string[] {
  if (!raw) return [];
  let candidates: string[] = [];

  if (Array.isArray(raw)) {
    candidates = raw.map((o) => (typeof o === 'string' ? o.trim() : '')).filter(Boolean);
  } else {
    const trimmed = raw.trim();
    if (!trimmed || trimmed === 'null' || trimmed === 'undefined' || trimmed === 'allowed_origins') return [];

    try {
      const parsed = JSON.parse(trimmed);
      if (Array.isArray(parsed)) {
        candidates = parsed.map((o) => String(o).trim()).filter(Boolean);
      } else if (typeof parsed === 'string') {
        candidates = [parsed.trim()];
      }
    } catch {
      candidates = trimmed.split(/[\n,]+/).map((o) => o.trim()).filter(Boolean);
    }
  }

  // Strictly filter out literal column names or non-domain strings
  return candidates.filter((item) => {
    if (!item || item === 'allowed_origins' || item === 'null' || item === 'undefined') {
      return false;
    }
    if (item === '*') return true;
    return (
      item.startsWith('http://') ||
      item.startsWith('https://') ||
      item.includes('.') ||
      item.includes('localhost')
    );
  });
}

/**
 * Checks whether an incoming request Origin matches the creator's allowed origins list.
 */
export function isOriginAllowed(
  requestOrigin: string | null | undefined,
  allowedOrigins: string[] | string | null | undefined
): boolean {
  const allowedList = parseAllowedOrigins(allowedOrigins);

  // If creator has no restrictions configured or specified wildcard "*", allow all origins
  if (allowedList.length === 0 || allowedList.includes('*')) {
    return true;
  }

  if (!requestOrigin || typeof requestOrigin !== 'string') {
    return false;
  }

  const cleanRequestOrigin = normalizeOrigin(requestOrigin);
  if (!cleanRequestOrigin) return false;

  for (const allowed of allowedList) {
    if (allowed === '*') return true;

    // Handle wildcard subdomains e.g. https://*.example.com or *.example.com
    if (allowed.includes('*')) {
      const normalizedPattern = allowed
        .trim()
        .toLowerCase()
        .replace(/^https?:\/\//, '')
        .replace(/\/.*$/, '');
      
      const requestHost = cleanRequestOrigin
        .replace(/^https?:\/\//, '')
        .replace(/:[0-9]+$/, '');

      const regexPattern = '^' + normalizedPattern.replace(/\./g, '\\.').replace(/\*/g, '[a-zA-Z0-9_-]+') + '$';
      if (new RegExp(regexPattern).test(requestHost)) {
        return true;
      }
    }

    const normalizedAllowed = normalizeOrigin(allowed);
    if (normalizedAllowed && normalizedAllowed === cleanRequestOrigin) {
      return true;
    }
  }

  return false;
}
