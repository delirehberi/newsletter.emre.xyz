/**
 * Browser-Side Nostr Event Fetcher
 *
 * Connects directly to the user's configured relays (from their NIP-65 relay list,
 * profile, or browser extension) and public bootstrap relays via native WebSockets.
 *
 * Never import from a Cloudflare Worker.
 */

import type { NostrEvent } from 'nostr-tools';
import { fetchEventsFromRelays } from './fetcher';
import { extractAuthorRelays, normalizeRelayUrl, DEFAULT_BOOTSTRAP_RELAYS } from './nip65';
import { parseZapEvent } from './parsers/zaps';
import {
  type NostrContentType,
  NOSTR_CONTENT_KINDS,
  resolveFilterFlags,
} from './ingestion';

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

/**
 * Resolves the NIP-65 outbox write relays for a pubkey by querying bootstrap relays.
 * Returns discovered write-relay URLs, falling back to bootstrap if none found.
 */
async function resolveOutboxRelays(
  pubkey: string,
  timeoutMs: number,
  bootstrapRelays: string[] = DEFAULT_BOOTSTRAP_RELAYS
): Promise<string[]> {
  try {
    const nip65Events = await fetchEventsFromRelays(
      bootstrapRelays,
      [{ kinds: [10002, 3], authors: [pubkey], limit: 5 }],
      { timeoutMs }
    );

    const discovered = new Set<string>();
    for (const ev of nip65Events) {
      if (ev.kind === 10002 && ev.tags) {
        const relaySet = extractAuthorRelays(pubkey, ev.tags);
        for (const r of relaySet.writeRelays) {
          discovered.add(normalizeRelayUrl(r));
        }
      } else if (ev.kind === 3 && ev.content) {
        try {
          const parsed = JSON.parse(ev.content);
          if (parsed && typeof parsed === 'object') {
            for (const [rUrl, info] of Object.entries(parsed)) {
              if (!info || (info as any).write !== false) {
                discovered.add(normalizeRelayUrl(rUrl));
              }
            }
          }
        } catch {
          // ignore unparseable kind 3 content
        }
      }
    }

    if (discovered.size > 0) {
      return Array.from(discovered);
    }
  } catch (err) {
    console.warn('[BrowserFetcher] Failed to resolve outbox relays:', err);
  }

  return [...bootstrapRelays];
}

/**
 * Fetches Nostr events for a single pubkey directly from the author's own relays
 * and bootstrap relays via native WebSockets.
 *
 * Flow:
 * 1. Gather author's own relays (passed by caller, discovered via NIP-65, or bootstrap)
 * 2. Connect concurrently to the target relays
 * 3. Deduplicate events and return
 *
 * @param pubkey   Hex pubkey of the author to fetch events for
 * @param options  Fetch configuration (time window, user relays, extra relays, timeout)
 */
export async function fetchAuthorEventsInBrowser(
  pubkey: string,
  options: BrowserFetchOptions = {}
): Promise<BrowserFetchResult> {
  const timeoutMs = options.timeoutMs ?? 8000;
  const nowSec = Math.floor(Date.now() / 1000);
  const until = options.until ?? nowSec;

  // Step 1: Collect user's own supplied relays
  const userRelays = (options.relays ?? [])
    .map(normalizeRelayUrl)
    .filter(Boolean);

  const extraRelays = (options.extraRelays ?? [])
    .map(normalizeRelayUrl)
    .filter(Boolean);

  // If caller did not provide user relays, discover their NIP-65 outbox relays
  let discoveredRelays: string[] = [];
  if (userRelays.length === 0) {
    discoveredRelays = await resolveOutboxRelays(pubkey, Math.min(timeoutMs, 4000));
  }

  // Combine relays: user relays first, then discovered outbox relays, extra relays, and bootstrap
  const combinedRelays = new Set<string>([
    ...userRelays,
    ...discoveredRelays,
    ...extraRelays,
    ...DEFAULT_BOOTSTRAP_RELAYS.map(normalizeRelayUrl),
  ]);

  // Limit to 8 concurrent relays to avoid browser socket exhaustion
  const targetRelays = Array.from(combinedRelays).slice(0, 8);

  console.log(`[BrowserFetcher] Querying ${targetRelays.length} relays for author ${pubkey}:`, targetRelays);

  // Step 2: Build filters based on content type selections
  const flags = resolveFilterFlags({
    contentTypes: options.contentTypes,
  });

  const kindsToQuery: number[] = [];
  if (flags.includeNotes) kindsToQuery.push(...NOSTR_CONTENT_KINDS.notes);
  if (flags.includeArticles) kindsToQuery.push(...NOSTR_CONTENT_KINDS.articles);
  if (flags.includeVideos) kindsToQuery.push(...NOSTR_CONTENT_KINDS.videos);
  if (flags.includeHighlights) kindsToQuery.push(...NOSTR_CONTENT_KINDS.highlights);
  if (flags.includeReading) kindsToQuery.push(...NOSTR_CONTENT_KINDS.reading);
  if (flags.includeWatching) kindsToQuery.push(...NOSTR_CONTENT_KINDS.watching);
  if (flags.includeBookmarks) kindsToQuery.push(...NOSTR_CONTENT_KINDS.bookmarks);
  if (flags.includeEvents) kindsToQuery.push(...NOSTR_CONTENT_KINDS.events);
  if (flags.includeLiveStreams) kindsToQuery.push(...NOSTR_CONTENT_KINDS.livestreams);
  if (flags.includeAudio) kindsToQuery.push(...NOSTR_CONTENT_KINDS.audio);
  if (flags.includePolls) kindsToQuery.push(...NOSTR_CONTENT_KINDS.polls);
  if (flags.includeGit) kindsToQuery.push(...NOSTR_CONTENT_KINDS.git);

  const reqFilters: Record<string, unknown>[] = [];

  if (kindsToQuery.length > 0) {
    const authorFilter: Record<string, unknown> = {
      kinds: Array.from(new Set(kindsToQuery)),
      authors: [pubkey],
      until,
    };
    if (options.since !== undefined && options.since > 0) {
      authorFilter['since'] = options.since;
    }
    reqFilters.push(authorFilter);
  }

  // Profile filter always included for creator metadata & outbox discovery
  const profileFilter: Record<string, unknown> = {
    kinds: [0, 10002],
    authors: [pubkey],
  };
  reqFilters.push(profileFilter);

  if (flags.includeZaps) {
    const zapFilter: Record<string, unknown> = {
      kinds: [9735],
      '#p': [pubkey],
      until,
    };
    if (options.since !== undefined && options.since > 0) {
      zapFilter['since'] = options.since;
    }
    reqFilters.push(zapFilter);
  }

  // Step 3: Fetch directly from target relays concurrently
  const eventMap = new Map<string, NostrEvent>();

  try {
    const batch = await fetchEventsFromRelays(targetRelays, reqFilters, {
      timeoutMs,
      onProgress: options.onProgress,
    });
    for (const ev of batch) {
      if (ev?.id && !eventMap.has(ev.id)) {
        eventMap.set(ev.id, ev);
      }
    }

    // Step 4: Discover zapper pubkeys and fetch their Kind 0 profiles if missing (only when zaps are included)
    if (flags.includeZaps) {
      const zapperPubkeys = new Set<string>();
      for (const ev of eventMap.values()) {
        if (ev.kind === 9735) {
          try {
            const parsedZap = parseZapEvent(ev);
            if (parsedZap.senderPubkey) {
              zapperPubkeys.add(parsedZap.senderPubkey);
            }
          } catch {
            // ignore malformed zap
          }
        }
      }

      if (zapperPubkeys.size > 0) {
        const existingProfiles = new Set(
          Array.from(eventMap.values())
            .filter((ev) => ev.kind === 0)
            .map((ev) => ev.pubkey)
        );
        const missing = Array.from(zapperPubkeys).filter((pk) => !existingProfiles.has(pk));
        if (missing.length > 0) {
          const zapperProfiles = await fetchEventsFromRelays(
            targetRelays.slice(0, 4),
            [{ kinds: [0], authors: missing.slice(0, 15) }],
            { timeoutMs: Math.min(timeoutMs, 4000) }
          );
          for (const ev of zapperProfiles) {
            if (ev?.id && !eventMap.has(ev.id)) {
              eventMap.set(ev.id, ev);
            }
          }
        }
      }
    }
  } catch (err) {
    console.warn('[BrowserFetcher] Error querying relays:', err);
  }

  return {
    events: Array.from(eventMap.values()),
    relaysQueried: targetRelays,
  };
}
