/**
 * NIP-65 Relay List Metadata & Outbox Discovery Engine
 * Handles discovery of creator read/write relays from Kind 10002 events.
 */

export interface RelayMetadata {
  url: string;
  read: boolean;
  write: boolean;
}

export interface AuthorRelaySet {
  pubkey: string;
  writeRelays: string[];
  readRelays: string[];
  allRelays: string[];
}

export const DEFAULT_BOOTSTRAP_RELAYS = [
  'wss://relay.damus.io',
  'wss://nos.lol',
  'wss://relay.nostr.band',
  'wss://purplerelay.com',
];

const EXPLICIT_SCHEME_PATTERN = /^[a-z][a-z0-9+.-]*:\/\//i;

/**
 * Normalizes a relay URL to its canonical WebSocket form. Bare hosts default to `wss://`, `https://` and
 * `http://` map to `wss://` and `ws://`, and the WHATWG URL parser lowercases the scheme and host while
 * keeping the path intact. Throws when the input is not a valid URL or uses an unsupported scheme.
 */
export function normalizeRelayUrl(url: string): string {
  const trimmed = url.trim();
  // Any explicit scheme is kept so unsupported ones (e.g. ftp://) are rejected below instead of being
  // mangled by the `wss://` prefix.
  const parsed = new URL(EXPLICIT_SCHEME_PATTERN.test(trimmed) ? trimmed : `wss://${trimmed}`);

  if (parsed.protocol === 'https:') {
    parsed.protocol = 'wss:';
  } else if (parsed.protocol === 'http:') {
    parsed.protocol = 'ws:';
  } else if (parsed.protocol !== 'wss:' && parsed.protocol !== 'ws:') {
    throw new Error(`Unsupported relay URL scheme: ${url}`);
  }

  const serialized = parsed.toString();
  return serialized.endsWith('/') ? serialized.slice(0, -1) : serialized;
}

/**
 * Parses Kind 10002 (Relay List Metadata) tags into structured relay permissions.
 */
export function parseNip65Tags(tags: string[][]): RelayMetadata[] {
  const relays: RelayMetadata[] = [];
  const seen = new Set<string>();

  for (const tag of tags) {
    if (tag[0] !== 'r' || !tag[1]) continue;

    const rawUrl = tag[1];
    let url: string;
    try {
      url = normalizeRelayUrl(rawUrl);
    } catch {
      continue;
    }

    if (seen.has(url)) continue;
    seen.add(url);

    const marker = tag[2]?.toLowerCase();
    if (marker === 'read') {
      relays.push({ url, read: true, write: false });
    } else if (marker === 'write') {
      relays.push({ url, read: false, write: true });
    } else {
      // Default: both read and write
      relays.push({ url, read: true, write: true });
    }
  }

  return relays;
}

/**
 * Extracts and categorizes read and write relays from a Kind 10002 event.
 */
export function extractAuthorRelays(pubkey: string, tags: string[][]): AuthorRelaySet {
  const parsed = parseNip65Tags(tags);
  const writeRelays: string[] = [];
  const readRelays: string[] = [];
  const allRelays: string[] = [];

  for (const r of parsed) {
    allRelays.push(r.url);
    if (r.write) writeRelays.push(r.url);
    if (r.read) readRelays.push(r.url);
  }

  // Fallback to bootstrap relays if no write relays discovered
  const effectiveWriteRelays = writeRelays.length > 0 ? writeRelays : [...DEFAULT_BOOTSTRAP_RELAYS];

  return {
    pubkey,
    writeRelays: effectiveWriteRelays,
    readRelays: readRelays.length > 0 ? readRelays : [...DEFAULT_BOOTSTRAP_RELAYS],
    allRelays: allRelays.length > 0 ? allRelays : [...DEFAULT_BOOTSTRAP_RELAYS],
  };
}
