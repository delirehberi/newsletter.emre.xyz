/**
 * Browser-Side Nostr Event Fetcher
 *
 * Connects directly to the user's configured relays (from their NIP-65 relay list,
 * profile, or browser extension) and public bootstrap relays via native WebSockets.
 *
 * Never import from a Cloudflare Worker.
 */

import type { Filter, NostrEvent } from 'nostr-tools';
import { fetchEventsFromRelays } from './fetcher';
import { extractAuthorRelays, normalizeRelayUrl, DEFAULT_BOOTSTRAP_RELAYS } from './nip65';
import { parseZapEvent } from './parsers/zaps';
import {
  type NostrContentType,
  resolveFilterFlags,
} from './ingestion';
import { createSynthesisFetchFilters, selectFetchedEvents } from '../ai/synthesis-input';

export interface BrowserFetchOptions {
  /** Lookback window in seconds from now. Omit for all-time. */
  since?: number;
  /** Upper bound timestamp in seconds. Defaults to now. */
  until?: number;
  /** Filter by specific content categories. If omitted, all types are fetched. */
  contentTypes?: NostrContentType[];
  /** User's own relays to query (e.g. from profile, NIP-07 extension, or NIP-65). */
  relays?: string[];
  /** Extra upstream relay URLs to query. */
  extraRelays?: string[];
  /**
   * WebSocket timeout in milliseconds.
   * @default 8000
   */
  timeoutMs?: number;
  /** Callback fired as relays respond with cumulative event count. */
  onProgress?: (collected: number, relay: string) => void;
}

export interface BrowserFetchResult {
  events: NostrEvent[];
  relaysQueried: string[];
}

const DEFAULT_TIMEOUT_MS = 8_000;
const DISCOVERY_TIMEOUT_MS = 4_000;
const MAX_CONCURRENT_RELAYS = 8;
const MAX_PROFILE_RELAYS = 4;
const MAX_ZAPPER_PROFILES = 15;
const RELAY_LIST_LIMIT = 5;
const PROFILE_KIND = 0;
const CONTACT_LIST_KIND = 3;
const RELAY_LIST_KIND = 10002;
const ZAP_RECEIPT_KIND = 9735;
const HEX_PUBKEY_PATTERN = /^[0-9a-f]{64}$/;

function normalizeRelays(relays: string[]): string[] {
  const normalized: string[] = [];
  for (const relay of relays) {
    try {
      normalized.push(normalizeRelayUrl(relay));
    } catch (error) {
      console.warn('[BrowserFetcher] Skipping invalid relay URL:', relay, error);
    }
  }
  return normalized;
}

function readLegacyWriteRelays(content: string): string[] {
  try {
    const parsed: unknown = JSON.parse(content);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return [];
    return Object.entries(parsed).filter(([, info]: [string, unknown]) =>
      !info || typeof info !== 'object' || !('write' in info) || info.write !== false
    ).map(([url]) => url);
  } catch (error) {
    console.warn('[BrowserFetcher] Invalid legacy relay list:', error);
    return [];
  }
}

/** Uses only the newest authenticated relay list from the requested author (NIP-65 before legacy kind 3). */
export async function resolveOutboxRelays(pubkey: string, timeoutMs: number): Promise<string[]> {
  const nip65Filter: Filter = { kinds: [RELAY_LIST_KIND], authors: [pubkey], limit: RELAY_LIST_LIMIT };
  const contactFilter: Filter = { kinds: [CONTACT_LIST_KIND], authors: [pubkey], limit: RELAY_LIST_LIMIT };
  try {
    const batch = await fetchEventsFromRelays(DEFAULT_BOOTSTRAP_RELAYS, [nip65Filter, contactFilter], { timeoutMs });
    const latestNip65 = selectFetchedEvents(batch, [nip65Filter])[0];
    if (latestNip65) {
      const relays = normalizeRelays(extractAuthorRelays(pubkey, latestNip65.tags).writeRelays);
      if (relays.length > 0) return relays;
    }
    const latestContact = selectFetchedEvents(batch, [contactFilter])[0];
    if (latestContact) {
      const relays = normalizeRelays(readLegacyWriteRelays(latestContact.content));
      if (relays.length > 0) return relays;
    }
  } catch (error) {
    console.warn('[BrowserFetcher] Failed to resolve outbox relays:', error);
  }
  return [...DEFAULT_BOOTSTRAP_RELAYS];
}

async function fetchZapperProfiles(
  events: NostrEvent[], relays: string[], filters: Filter[], timeoutMs: number
): Promise<NostrEvent[]> {
  const existingProfiles = new Set(events.filter((event) => event.kind === PROFILE_KIND).map((event) => event.pubkey));
  const zappers = new Set<string>();
  for (const event of events) {
    if (event.kind !== ZAP_RECEIPT_KIND) continue;
    try {
      const sender = parseZapEvent(event).senderPubkey?.toLowerCase();
      if (sender && HEX_PUBKEY_PATTERN.test(sender) && !existingProfiles.has(sender)) zappers.add(sender);
    } catch (error) {
      console.warn('[BrowserFetcher] Skipping malformed zap:', error);
    }
  }
  const missing = [...zappers].slice(0, MAX_ZAPPER_PROFILES);
  if (missing.length === 0) return events;
  const profileFilter: Filter = { kinds: [PROFILE_KIND], authors: missing, limit: MAX_ZAPPER_PROFILES };
  const batch = await fetchEventsFromRelays(relays.slice(0, MAX_PROFILE_RELAYS), [profileFilter], {
    timeoutMs: Math.min(timeoutMs, DISCOVERY_TIMEOUT_MS),
  });
  const verifiedProfiles = selectFetchedEvents(batch, [profileFilter]);
  return selectFetchedEvents([...events, ...verifiedProfiles], [...filters, profileFilter]);
}

/** Fetches bounded, authenticated author activity directly over browser WebSockets. */
export async function fetchAuthorEventsInBrowser(
  pubkey: string,
  options: BrowserFetchOptions = {}
): Promise<BrowserFetchResult> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const until = options.until ?? Math.floor(Date.now() / 1000);
  const userRelays = normalizeRelays(options.relays ?? []);
  const discovered = userRelays.length === 0
    ? await resolveOutboxRelays(pubkey, Math.min(timeoutMs, DISCOVERY_TIMEOUT_MS)) : [];
  const targetRelays = [...new Set([
    ...userRelays, ...discovered, ...normalizeRelays(options.extraRelays ?? []),
    ...normalizeRelays(DEFAULT_BOOTSTRAP_RELAYS),
  ])].slice(0, MAX_CONCURRENT_RELAYS);
  const flags = resolveFilterFlags({ contentTypes: options.contentTypes });
  const filters = createSynthesisFetchFilters({ pubkeys: [pubkey], flags, since: options.since, until });
  let events: NostrEvent[] = [];
  try {
    const batch = await fetchEventsFromRelays(targetRelays, filters, { timeoutMs, onProgress: options.onProgress });
    events = selectFetchedEvents(batch, filters);
    if (flags.includeZaps) events = await fetchZapperProfiles(events, targetRelays, filters, timeoutMs);
  } catch (error) {
    console.warn('[BrowserFetcher] Error querying relays:', error);
  }
  return { events, relaysQueried: targetRelays };
}
