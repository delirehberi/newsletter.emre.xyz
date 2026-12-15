/**
 * NIP-98 HTTP Request Authentication
 * Validates kind 27235 Nostr authorization events in HTTP headers.
 */

import { verifyEvent, finalizeEvent, type EventTemplate, type NostrEvent } from 'nostr-tools';

export interface Nip98ValidationResult {
  valid: boolean;
  pubkey?: string;
  eventId?: string;
  error?: string;
}

export interface Nip98ReplayStore {
  /**
   * Checks if an event ID has already been seen.
   * If not seen, records it with a TTL equal to toleranceSeconds.
   * Returns true if the event was already seen (replay detected), false otherwise.
   */
  checkAndRecord(eventId: string, createdAt: number, ttlSeconds: number): Promise<boolean> | boolean;
}

/**
 * In-memory replay store with automatic TTL eviction for single-instance or testing runtimes.
 */
export class MemoryReplayStore implements Nip98ReplayStore {
  private seenEvents = new Map<string, number>();

  checkAndRecord(eventId: string, createdAt: number, ttlSeconds: number): boolean {
    const now = Math.floor(Date.now() / 1000);
    this.cleanup(now);

    if (this.seenEvents.has(eventId)) {
      return true; // Replay detected
    }

    // An event dated in the future stays acceptable until createdAt + tolerance, so its id
    // must be remembered at least that long (matches D1ReplayStore in the worker).
    this.seenEvents.set(eventId, Math.max(now, createdAt) + ttlSeconds);
    return false;
  }

  private cleanup(now: number): void {
    for (const [id, expiresAt] of this.seenEvents.entries()) {
      if (expiresAt <= now) {
        this.seenEvents.delete(id);
      }
    }
  }

  clear(): void {
    this.seenEvents.clear();
  }
}

const HEX_32_BYTES = /^[0-9a-f]{64}$/;
const HEX_64_BYTES = /^[0-9a-f]{128}$/;

function isStringTag(tag: unknown): tag is string[] {
  return Array.isArray(tag) && tag.every((item) => typeof item === 'string');
}

/**
 * Checks that a decoded Authorization payload has the NIP-01 event shape:
 * integer kind and created_at, string[][] tags, string content, and lowercase hex id/pubkey/sig.
 */
function isNostrEventShape(value: unknown): value is NostrEvent {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return false;
  }
  const candidate = value as Record<string, unknown>;
  return (
    Number.isInteger(candidate.kind) &&
    Number.isInteger(candidate.created_at) &&
    Array.isArray(candidate.tags) &&
    candidate.tags.every(isStringTag) &&
    typeof candidate.content === 'string' &&
    typeof candidate.id === 'string' &&
    HEX_32_BYTES.test(candidate.id) &&
    typeof candidate.pubkey === 'string' &&
    HEX_32_BYTES.test(candidate.pubkey) &&
    typeof candidate.sig === 'string' &&
    HEX_64_BYTES.test(candidate.sig)
  );
}

/**
 * Global default replay store instance.
 */
export const defaultReplayStore = new MemoryReplayStore();

/**
 * Computes the SHA-256 hash in lowercase hex format for NIP-98 payload tag.
 */
export async function computePayloadHash(payload: string | Uint8Array): Promise<string> {
  const data = typeof payload === 'string' ? new TextEncoder().encode(payload) : payload;
  const digestBuffer = await crypto.subtle.digest('SHA-256', data as BufferSource);
  return Array.from(new Uint8Array(digestBuffer))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Normalizes URL for strict comparison (lowercases host, strips trailing slash on all paths).
 */
export function normalizeNip98Url(rawUrl: string): string {
  const parsed = new URL(rawUrl);
  let pathname = parsed.pathname;
  if (pathname.length > 1 && pathname.endsWith('/')) {
    pathname = pathname.slice(0, -1);
  }
  let normalized = `${parsed.protocol}//${parsed.host.toLowerCase()}${pathname}`;
  if (normalized.endsWith('/') && pathname === '/') {
    normalized = normalized.slice(0, -1);
  }
  if (parsed.search) {
    normalized += parsed.search;
  }
  return normalized;
}

/**
 * Creates a NIP-98 Authorization HTTP header value ("Nostr <base64-event>").
 */
export function createNip98Header(
  url: string,
  method: string,
  secretKeyBytes: Uint8Array,
  payloadHash?: string
): string {
  const normalizedUrl = normalizeNip98Url(url);
  const normalizedMethod = method.toUpperCase();

  const nonce =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID()
      : Math.random().toString(36).substring(2) + Date.now().toString(36);

  const tags: string[][] = [
    ['u', normalizedUrl],
    ['method', normalizedMethod],
    ['nonce', nonce],
  ];

  if (payloadHash) {
    tags.push(['payload', payloadHash]);
  }

  const template: EventTemplate = {
    kind: 27235,
    created_at: Math.floor(Date.now() / 1000),
    tags,
    content: '',
  };

  const signedEvent = finalizeEvent(template, secretKeyBytes);
  const base64Event = btoa(JSON.stringify(signedEvent));

  return `Nostr ${base64Event}`;
}

export interface Nip98VerifyOptions {
  toleranceSeconds?: number;
  expectedPayloadHash?: string;
  replayStore?: Nip98ReplayStore | null;
  allowPathMatching?: boolean;
}

/**
 * Verifies a NIP-98 Authorization header against expected request parameters.
 * Tolerates up to toleranceSeconds (default 120s) clock skew and checks for replays.
 */
export async function verifyNip98Header(
  authHeader: string,
  expectedUrl: string,
  expectedMethod: string,
  optionsOrTolerance: number | Nip98VerifyOptions = 120,
  expectedPayloadHash?: string
): Promise<Nip98ValidationResult> {
  const options: Nip98VerifyOptions =
    typeof optionsOrTolerance === 'number'
      ? { toleranceSeconds: optionsOrTolerance, expectedPayloadHash }
      : optionsOrTolerance;

  const toleranceSeconds = options.toleranceSeconds ?? 120;
  const targetPayloadHash = options.expectedPayloadHash;
  const replayStore = options.replayStore !== undefined ? options.replayStore : defaultReplayStore;

  if (!authHeader || typeof authHeader !== 'string') {
    return { valid: false, error: 'Missing or invalid Authorization header' };
  }

  const parts = authHeader.trim().split(' ');
  if (parts.length !== 2 || (parts[0] !== 'Nostr' && parts[0] !== 'Bearer')) {
    return { valid: false, error: 'Authorization header scheme must be Nostr or Bearer' };
  }

  const base64Payload = parts[1];
  if (!base64Payload) {
    return { valid: false, error: 'Missing base64 event payload in Authorization header' };
  }

  let decoded: unknown;
  try {
    const jsonStr = atob(base64Payload);
    decoded = JSON.parse(jsonStr);
  } catch {
    return { valid: false, error: 'Failed to decode base64 JSON event payload' };
  }

  // Every later check reads event fields directly, so the shape must be proven first:
  // `null` or non-array tags would otherwise throw, and a non-numeric created_at makes the
  // freshness comparison NaN-based, which always passes.
  if (!isNostrEventShape(decoded)) {
    return { valid: false, error: 'Malformed NIP-98 event' };
  }
  const event = decoded;

  // 1. Kind check
  if (event.kind !== 27235) {
    return { valid: false, error: `Invalid event kind: expected 27235, got ${event.kind}` };
  }

  // 2. Timestamp freshness check
  const now = Math.floor(Date.now() / 1000);
  if (Math.abs(now - event.created_at) > toleranceSeconds) {
    return {
      valid: false,
      error: `Event timestamp expired or in future (now: ${now}, event: ${event.created_at}, diff: ${Math.abs(now - event.created_at)}s)`,
    };
  }

  // 3. URL match check
  const urlTag = event.tags.find((t) => t[0] === 'u')?.[1];
  if (!urlTag) {
    return { valid: false, error: 'Missing "u" (URL) tag in NIP-98 event' };
  }

  try {
    const eventUrl = normalizeNip98Url(urlTag);
    const targetUrl = normalizeNip98Url(expectedUrl);
    if (eventUrl !== targetUrl) {
      try {
        const eventParsed = new URL(eventUrl);
        const targetParsed = new URL(targetUrl);

        const isLoopbackOrLocal =
          (eventParsed.hostname === 'localhost' || eventParsed.hostname === '127.0.0.1' || eventParsed.hostname === '::1') &&
          (targetParsed.hostname === 'localhost' || targetParsed.hostname === '127.0.0.1' || targetParsed.hostname === '::1');

        const cleanEventPath = (eventParsed.pathname.length > 1 && eventParsed.pathname.endsWith('/'))
          ? eventParsed.pathname.slice(0, -1)
          : eventParsed.pathname;
        const cleanTargetPath = (targetParsed.pathname.length > 1 && targetParsed.pathname.endsWith('/'))
          ? targetParsed.pathname.slice(0, -1)
          : targetParsed.pathname;

        const pathMatches = cleanEventPath === cleanTargetPath;

        if (!((options.allowPathMatching || isLoopbackOrLocal) && pathMatches)) {
          return { valid: false, error: `URL mismatch: expected ${targetUrl}, got ${eventUrl}` };
        }
      } catch {
        return { valid: false, error: `URL mismatch: expected ${targetUrl}, got ${eventUrl}` };
      }
    }
  } catch {
    return { valid: false, error: 'Invalid URL format in "u" tag or expected URL' };
  }


  // 4. Method match check
  const methodTag = event.tags.find((t) => t[0] === 'method')?.[1];
  if (!methodTag || methodTag.toUpperCase() !== expectedMethod.toUpperCase()) {
    return {
      valid: false,
      error: `HTTP method mismatch: expected ${expectedMethod.toUpperCase()}, got ${methodTag?.toUpperCase()}`,
    };
  }

  // 5. Optional payload hash check
  if (targetPayloadHash) {
    const payloadTag = event.tags.find((t) => t[0] === 'payload')?.[1];
    if (!payloadTag || payloadTag.toLowerCase() !== targetPayloadHash.toLowerCase()) {
      return { valid: false, error: 'Payload SHA256 hash mismatch' };
    }
  }

  // 6. Cryptographic signature check
  let isValidSignature: boolean;
  try {
    isValidSignature = verifyEvent(event);
  } catch {
    return { valid: false, error: 'Invalid Schnorr signature for pubkey' };
  }
  if (!isValidSignature) {
    return { valid: false, error: 'Invalid Schnorr signature for pubkey' };
  }

  // 7. Replay prevention check
  if (replayStore) {
    const isReplay = await replayStore.checkAndRecord(event.id, event.created_at, toleranceSeconds);
    if (isReplay) {
      return {
        valid: false,
        error: `Replay attack detected: event ${event.id} was already processed`,
      };
    }
  }

  return {
    valid: true,
    pubkey: event.pubkey,
    eventId: event.id,
  };
}
