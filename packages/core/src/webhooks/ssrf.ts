/**
 * SSRF (Server-Side Request Forgery) Protection Utilities
 * Validates outgoing webhook destination URLs against private and internal networks.
 */

export interface SsrfValidationResult {
  allowed: boolean;
  reason?: string;
}

/**
 * Checks whether an IPv4 address belongs to private, loopback, link-local, or reserved ranges.
 */
function isPrivateIpv4(ip: string): boolean {
  const parts = ip.split('.').map((p) => parseInt(p, 10));
  if (parts.length !== 4 || parts.some((p) => isNaN(p) || p < 0 || p > 255)) {
    return true; // Malformed IPv4 treated as unsafe
  }

  const [a, b] = parts;
  if (a === undefined || b === undefined) return true;

  // 0.0.0.0/8 (Current network)
  if (a === 0) return true;

  // 10.0.0.0/8 (Private)
  if (a === 10) return true;

  // 127.0.0.0/8 (Loopback)
  if (a === 127) return true;

  // 100.64.0.0/10 (Carrier-grade NAT)
  if (a === 100 && b >= 64 && b <= 127) return true;

  // 169.254.0.0/16 (Link-local / Cloud metadata)
  if (a === 169 && b === 254) return true;

  // 172.16.0.0/12 (Private)
  if (a === 172 && b >= 16 && b <= 31) return true;

  // 192.0.0.0/24 (IETF Protocol Assignments)
  // 192.0.2.0/24 (TEST-NET-1)
  if (a === 192 && b === 0) return true;

  // 192.168.0.0/16 (Private)
  if (a === 192 && b === 168) return true;

  // 198.18.0.0/15 (Network benchmark tests)
  if (a === 198 && (b === 18 || b === 19)) return true;

  // 198.51.100.0/24 (TEST-NET-2)
  if (a === 198 && b === 51) return true;

  // 203.0.113.0/24 (TEST-NET-3)
  if (a === 203 && b === 0) return true;

  // 224.0.0.0/4 (Multicast)
  // 240.0.0.0/4 (Reserved)
  if (a >= 224) return true;

  return false;
}

const IPV6_HEXTETS = 8;
const IPV6_HEXTET_PATTERN = /^[0-9a-f]{1,4}$/;

/**
 * Expands an IPv6 literal (without brackets) to its 8 hextets. Handles `::` compression and a
 * trailing dotted IPv4 part. Returns null when the address is malformed.
 */
function parseIpv6(ip: string): number[] | null {
  let address = ip.toLowerCase().trim();
  // Zone identifiers (fe80::1%eth0) only make sense for link-local targets.
  if (address.includes('%')) return null;

  // Convert a trailing dotted IPv4 part (::ffff:1.2.3.4) into two hextets.
  const lastColon = address.lastIndexOf(':');
  const tail = address.slice(lastColon + 1);
  if (tail.includes('.')) {
    const octets = tail.split('.');
    if (octets.length !== 4 || octets.some((o) => !/^\d{1,3}$/.test(o) || Number(o) > 255)) return null;
    const [a, b, c, d] = octets.map(Number) as [number, number, number, number];
    address = `${address.slice(0, lastColon + 1)}${((a << 8) | b).toString(16)}:${((c << 8) | d).toString(16)}`;
  }

  const halves = address.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const rest = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  if ([...head, ...rest].some((h) => !IPV6_HEXTET_PATTERN.test(h))) return null;

  if (halves.length === 1) {
    if (head.length !== IPV6_HEXTETS) return null;
    return head.map((h) => parseInt(h, 16));
  }
  const missing = IPV6_HEXTETS - head.length - rest.length;
  if (missing < 1) return null;
  return [...head, ...Array<string>(missing).fill('0'), ...rest].map((h) => parseInt(h, 16));
}

/** Formats two hextets that embed an IPv4 address as dotted-quad text. */
function embeddedIpv4(high: number, low: number): string {
  return `${high >> 8}.${high & 0xff}.${low >> 8}.${low & 0xff}`;
}

/**
 * Checks whether an IPv6 address is loopback, unspecified, private, link/site-local, multicast,
 * documentation, or a transition form whose embedded IPv4 address is private. The WHATWG URL parser
 * rewrites `[::ffff:127.0.0.1]` to `[::ffff:7f00:1]`, so classification works on parsed hextets
 * rather than on the literal text. Malformed input is treated as unsafe.
 */
function isPrivateIpv6(ip: string): boolean {
  const h = parseIpv6(ip);
  if (!h) return true;
  const [h0, h1, h2, h3, h4, h5, h6, h7] = h as [number, number, number, number, number, number, number, number];
  const firstFiveZero = h0 === 0 && h1 === 0 && h2 === 0 && h3 === 0 && h4 === 0;

  // ::/128 unspecified, ::1/128 loopback, and deprecated IPv4-compatible ::a.b.c.d
  if (firstFiveZero && h5 === 0) return true;

  // ::ffff:a.b.c.d IPv4-mapped
  if (firstFiveZero && h5 === 0xffff) return isPrivateIpv4(embeddedIpv4(h6, h7));

  // 64:ff9b::/96 NAT64 well-known prefix embeds an IPv4 address in the last 32 bits
  if (h0 === 0x64 && h1 === 0xff9b && h2 === 0 && h3 === 0 && h4 === 0 && h5 === 0) {
    return isPrivateIpv4(embeddedIpv4(h6, h7));
  }
  // 64:ff9b:1::/48 local-use NAT64
  if (h0 === 0x64 && h1 === 0xff9b && h2 === 1) return true;

  // 2002::/16 6to4 embeds an IPv4 address in hextets 1-2
  if (h0 === 0x2002) return isPrivateIpv4(embeddedIpv4(h1, h2));

  // 2001::/32 Teredo (obfuscated IPv4) and 2001:db8::/32 documentation
  if (h0 === 0x2001 && (h1 === 0 || h1 === 0xdb8)) return true;

  // fc00::/7 unique local
  if ((h0 & 0xfe00) === 0xfc00) return true;
  // fe80::/10 link-local and fec0::/10 deprecated site-local
  if ((h0 & 0xffc0) === 0xfe80 || (h0 & 0xffc0) === 0xfec0) return true;
  // ff00::/8 multicast
  if ((h0 & 0xff00) === 0xff00) return true;

  return false;
}

const INTERNAL_HOST_SUFFIXES = ['.localhost', '.local', '.internal', '.lan', '.home', '.corp'];

/**
 * Validates that a URL hostname (as produced by `new URL(...).hostname`) names a publicly
 * reachable host: not an internal name, not a private/reserved IPv4 or IPv6 literal, and not an
 * obfuscated numeric address.
 *
 * Hostnames are not resolved: Workers have no DNS resolver API, and Cloudflare's edge cannot open
 * connections into private networks, so names that resolve to private addresses are not reachable.
 */
export function checkPublicHost(rawHostname: string): SsrfValidationResult {
  // A trailing dot is the fully-qualified form of the same name ("localhost." === "localhost").
  const hostname = rawHostname.toLowerCase().replace(/\.+$/, '');

  if (!hostname) {
    return { allowed: false, reason: 'URL must include a hostname.' };
  }

  if (hostname === 'localhost' || INTERNAL_HOST_SUFFIXES.some((suffix) => hostname.endsWith(suffix))) {
    return { allowed: false, reason: `Target host "${hostname}" is an internal or loopback address.` };
  }

  if (/^\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) {
    if (isPrivateIpv4(hostname)) {
      return { allowed: false, reason: `IPv4 destination "${hostname}" is a private or reserved network range.` };
    }
    return { allowed: true };
  }

  // Decimal/octal/hex representations like 2130706433 or 0x7f000001
  if (/^(0x[0-9a-f]+|\d+)$/.test(hostname)) {
    return { allowed: false, reason: 'Obfuscated IP format is not permitted.' };
  }

  if (hostname.startsWith('[') && hostname.endsWith(']')) {
    const ipv6 = hostname.slice(1, -1);
    if (isPrivateIpv6(ipv6)) {
      return { allowed: false, reason: `IPv6 destination "${ipv6}" is a private or reserved address.` };
    }
  }

  return { allowed: true };
}

/**
 * Validates a target URL to ensure it is a safe, publicly reachable HTTPS/HTTP endpoint.
 */
export function validateWebhookUrl(
  rawUrl: string,
  allowHttpInDev: boolean = false
): SsrfValidationResult {
  if (!rawUrl || typeof rawUrl !== 'string') {
    return { allowed: false, reason: 'Webhook URL is required' };
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return { allowed: false, reason: 'Invalid URL format' };
  }

  // Enforce protocol
  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'https:' && protocol !== 'http:') {
    return { allowed: false, reason: `Disallowed protocol "${protocol}". Only HTTPS and HTTP are supported.` };
  }

  if (protocol === 'http:' && !allowHttpInDev) {
    return { allowed: false, reason: 'Only secure HTTPS webhook endpoints are allowed in production.' };
  }

  // Reject userinfo (@ symbol in authority)
  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'URL must not contain embedded user credentials.' };
  }

  return checkPublicHost(parsed.hostname);
}

/** Maximum accepted relay URL length. */
export const MAX_RELAY_URL_LENGTH = 512;

export interface RelayUrlValidationResult extends SsrfValidationResult {
  /** Normalized relay URL (lowercase, no trailing slash) when allowed. */
  url?: string;
}

/**
 * Validates a Nostr relay WebSocket URL before the worker connects to it.
 * - `wss://` only; plain `ws://` is accepted only when `allowInsecure` is set (local development).
 * - No embedded credentials, and the host must pass `checkPublicHost`.
 * Bare hostnames are not upgraded to `wss://`; callers must send a full relay URL.
 */
export function validateRelayUrl(
  rawUrl: unknown,
  options: { allowInsecure?: boolean } = {}
): RelayUrlValidationResult {
  if (typeof rawUrl !== 'string' || !rawUrl.trim()) {
    return { allowed: false, reason: 'Relay URL is required' };
  }
  const trimmed = rawUrl.trim();
  if (trimmed.length > MAX_RELAY_URL_LENGTH) {
    return { allowed: false, reason: `Relay URL exceeds ${MAX_RELAY_URL_LENGTH} characters` };
  }

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return { allowed: false, reason: 'Invalid relay URL format' };
  }

  const protocol = parsed.protocol.toLowerCase();
  if (protocol !== 'wss:' && !(protocol === 'ws:' && options.allowInsecure)) {
    return { allowed: false, reason: `Relay URL must use wss:// (got "${protocol}")` };
  }

  if (parsed.username || parsed.password) {
    return { allowed: false, reason: 'Relay URL must not contain embedded user credentials.' };
  }

  const hostCheck = checkPublicHost(parsed.hostname);
  if (!hostCheck.allowed) return hostCheck;

  // Same normalization as normalizeRelayUrl so deduplication against known relays keeps working.
  let url = parsed.toString().toLowerCase();
  if (url.endsWith('/')) url = url.slice(0, -1);
  return { allowed: true, url };
}
