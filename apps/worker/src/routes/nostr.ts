import { Hono } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import {
  normalizeToHexPubkey,
  extractAuthorRelays,
  processNostrAuthorEvents,
  DEFAULT_BOOTSTRAP_RELAYS,
  fetchEventsFromRelays,
  parseZapEvent,
  resolveAuthorZapReceiptSigner,
  type NostrContentType,
  NOSTR_CONTENT_KINDS,
  resolveFilterFlags,
  validateRelayUrl,
  MAX_SYNTHESIS_EVENTS,
} from '@nostr-newsletter/core';
import type { NostrEvent } from 'nostr-tools';
import type { Bindings, Variables, ApiResponse } from '../types';

export const nostrRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

nostrRouter.use('*', nip98AuthMiddleware);

/** Client-supplied relays accepted per request. */
export const MAX_RELAYS_PER_REQUEST = 10;
/** Author pubkeys accepted per activity request. */
export const MAX_PUBKEYS_PER_REQUEST = 10;
/** Additional NIP-65 outbox relays the worker will connect to per request. */
export const MAX_DISCOVERED_RELAYS = 10;
/** Client-supplied events accepted by /fetch-activity (same budget as synthesis). */
export const MAX_ACTIVITY_EVENTS = MAX_SYNTHESIS_EVENTS;
/** Longest `since`..`until` window a relay query may cover. */
export const MAX_FETCH_WINDOW_DAYS = 90;
/** Allowed clock skew for an `until` timestamp in the future. */
export const MAX_UNTIL_FUTURE_SKEW_SECONDS = 3_600;
const SECONDS_PER_DAY = 86_400;

type Parsed<T> = { ok: true; value: T } | { ok: false; error: string };

/** True only for explicit local development, where plain ws:// relays are allowed. */
function allowsInsecureRelays(env: Bindings): boolean {
  return env.ENVIRONMENT === 'development';
}

/**
 * Validates client-supplied relay URLs: an array of at most MAX_RELAYS_PER_REQUEST public wss://
 * URLs. Any invalid entry rejects the request so the caller learns which relay was refused.
 */
function parseClientRelays(input: unknown, env: Bindings): Parsed<string[]> {
  if (input === undefined || input === null) return { ok: true, value: [] };
  if (!Array.isArray(input)) return { ok: false, error: 'relays must be an array of relay URLs' };
  if (input.length > MAX_RELAYS_PER_REQUEST) {
    return { ok: false, error: `At most ${MAX_RELAYS_PER_REQUEST} relays are accepted` };
  }
  const relays = new Set<string>();
  for (const raw of input) {
    const check = validateRelayUrl(raw, { allowInsecure: allowsInsecureRelays(env) });
    if (!check.allowed || !check.url) {
      return { ok: false, error: `Relay rejected: ${check.reason ?? 'invalid relay URL'}` };
    }
    relays.add(check.url);
  }
  return { ok: true, value: Array.from(relays) };
}

/** Keeps only discovered (attacker-controllable NIP-65) relays that pass SSRF validation. */
export function filterDiscoveredRelays(candidates: string[], known: string[], env: Bindings): string[] {
  const accepted: string[] = [];
  for (const candidate of candidates) {
    if (accepted.length >= MAX_DISCOVERED_RELAYS) break;
    const check = validateRelayUrl(candidate, { allowInsecure: allowsInsecureRelays(env) });
    if (!check.allowed || !check.url) continue;
    if (known.includes(check.url) || accepted.includes(check.url)) continue;
    accepted.push(check.url);
  }
  return accepted;
}

function parsePubkeys(body: { pubkey?: unknown; pubkeys?: unknown }, fallback: string): Parsed<string[]> {
  let inputs: unknown[];
  if (body.pubkeys !== undefined && body.pubkeys !== null) {
    if (!Array.isArray(body.pubkeys)) return { ok: false, error: 'pubkeys must be an array' };
    inputs = body.pubkeys.length > 0 ? body.pubkeys : [body.pubkey ?? fallback];
  } else {
    inputs = [body.pubkey ?? fallback];
  }
  if (inputs.length > MAX_PUBKEYS_PER_REQUEST) {
    return { ok: false, error: `At most ${MAX_PUBKEYS_PER_REQUEST} pubkeys are accepted` };
  }
  const normalized = new Set<string>();
  for (const input of inputs) {
    if (typeof input !== 'string') return { ok: false, error: 'Each pubkey must be a hex pubkey or npub string' };
    try {
      normalized.add(normalizeToHexPubkey(input));
    } catch (error) {
      return { ok: false, error: `Invalid pubkey: ${(error as Error).message}` };
    }
  }
  return { ok: true, value: Array.from(normalized) };
}

function isUnixSeconds(value: unknown): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= 0;
}

/**
 * Resolves the relay query window. `until` defaults to now and may not be more than
 * MAX_UNTIL_FUTURE_SKEW_SECONDS ahead; `since` comes from `since`, else `sinceDays`, else the
 * maximum window. The window may not exceed MAX_FETCH_WINDOW_DAYS.
 */
function parseTimeWindow(
  body: { since?: unknown; until?: unknown; sinceDays?: unknown },
  nowSec: number
): Parsed<{ since: number; until: number }> {
  const maxWindowSeconds = MAX_FETCH_WINDOW_DAYS * SECONDS_PER_DAY;

  if (body.until !== undefined && !isUnixSeconds(body.until)) {
    return { ok: false, error: 'until must be a non-negative integer Unix timestamp' };
  }
  const until = body.until ?? nowSec;
  if (until > nowSec + MAX_UNTIL_FUTURE_SKEW_SECONDS) {
    return { ok: false, error: 'until must not be in the future' };
  }

  let since: number;
  if (body.since !== undefined) {
    if (!isUnixSeconds(body.since)) return { ok: false, error: 'since must be a non-negative integer Unix timestamp' };
    since = body.since;
  } else if (body.sinceDays !== undefined) {
    if (
      typeof body.sinceDays !== 'number' ||
      !Number.isInteger(body.sinceDays) ||
      body.sinceDays < 1 ||
      body.sinceDays > MAX_FETCH_WINDOW_DAYS
    ) {
      return { ok: false, error: `sinceDays must be an integer between 1 and ${MAX_FETCH_WINDOW_DAYS}` };
    }
    since = nowSec - body.sinceDays * SECONDS_PER_DAY;
  } else {
    since = until - maxWindowSeconds;
  }

  if (since > until) return { ok: false, error: 'since must not be after until' };
  if (until - since > maxWindowSeconds) {
    return { ok: false, error: `The time window may not exceed ${MAX_FETCH_WINDOW_DAYS} days` };
  }
  return { ok: true, value: { since, until } };
}

function badRequest(error: string): ApiResponse {
  return { success: false, error, timestamp: Date.now() };
}

/**
 * POST /api/nostr/resolve-relays
 * Resolves NIP-65 outbox and inbox relays for any Nostr pubkey/npub.
 */
nostrRouter.post('/resolve-relays', async (c) => {
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    pubkey?: string;
    relays?: unknown;
  };
  if (!body.pubkey) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Missing required field: pubkey or npub',
        timestamp: Date.now(),
      },
      400
    );
  }

  const clientRelays = parseClientRelays(body.relays, c.env);
  if (!clientRelays.ok) {
    return c.json<ApiResponse>(badRequest(clientRelays.error), 400);
  }

  try {
    const hexPubkey = normalizeToHexPubkey(body.pubkey);
    const queryRelays = Array.from(new Set([...DEFAULT_BOOTSTRAP_RELAYS, ...clientRelays.value]));

    let relaySet = {
      pubkey: hexPubkey,
      writeRelays: queryRelays,
      readRelays: queryRelays,
      allRelays: queryRelays,
    };

    const nip65Events = await fetchEventsFromRelays(
      queryRelays,
      [{ kinds: [10002], authors: [hexPubkey], limit: 1 }],
      { timeoutMs: 3500 }
    );

    if (nip65Events.length > 0 && nip65Events[0]) {
      relaySet = extractAuthorRelays(hexPubkey, nip65Events[0].tags);
    }

    return c.json<ApiResponse>({
      success: true,
      data: relaySet,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error(`[Worker /resolve-relays] requestId=${c.get('requestId')} failed:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Relay discovery failed',
        timestamp: Date.now(),
      },
      400
    );
  }
});

/**
 * POST /api/nostr/fetch-activity
 * Ingests and processes creator activity from Nostr relays or client event payload.
 */
nostrRouter.post('/fetch-activity', async (c) => {
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    pubkey?: unknown;
    pubkeys?: unknown;
    relays?: unknown;
    sinceDays?: unknown;
    since?: unknown;
    until?: unknown;
    contentTypes?: NostrContentType[];
    includeNotes?: boolean;
    includeArticles?: boolean;
    includeVideos?: boolean;
    includeZaps?: boolean;
    events?: unknown;
  };

  const user = c.get('user')!;

  const pubkeys = parsePubkeys(body, user.pubkey);
  if (!pubkeys.ok) return c.json<ApiResponse>(badRequest(pubkeys.error), 400);

  const clientRelays = parseClientRelays(body.relays, c.env);
  if (!clientRelays.ok) return c.json<ApiResponse>(badRequest(clientRelays.error), 400);

  if (body.events !== undefined && body.events !== null && !Array.isArray(body.events)) {
    return c.json<ApiResponse>(badRequest('events must be an array of Nostr events'), 400);
  }
  const clientEvents = (body.events ?? []) as NostrEvent[];
  if (clientEvents.length > MAX_ACTIVITY_EVENTS) {
    return c.json<ApiResponse>(badRequest(`At most ${MAX_ACTIVITY_EVENTS} events are accepted`), 400);
  }

  const nowSec = Math.floor(Date.now() / 1000);
  const window = parseTimeWindow(body, nowSec);
  if (!window.ok) return c.json<ApiResponse>(badRequest(window.error), 400);

  console.log(
    `[Worker /fetch-activity] user=${user.pubkey} pubkeys=${pubkeys.value.length} relays=${clientRelays.value.length} events=${clientEvents.length}`
  );

  try {
    const normalizedPubkeys = pubkeys.value;
    let rawEvents: NostrEvent[] = clientEvents;
    let effectiveRelays: string[] = [];

    const flags = resolveFilterFlags(body);

    if (rawEvents.length === 0) {
      effectiveRelays = Array.from(new Set([...DEFAULT_BOOTSTRAP_RELAYS, ...clientRelays.value]));
      console.log(`[Worker /fetch-activity] Effective relays to query:`, effectiveRelays);

      const { since, until } = window.value;
      console.log(`[Worker /fetch-activity] Time range: since=${since} (${new Date(since * 1000).toISOString()}), until=${until} (${new Date(until * 1000).toISOString()})`);

      // Construct targeted multi-filter query for single REQ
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

      const filters: any[] = [];

      if (kindsToQuery.length > 0) {
        const authorFilter: any = {
          kinds: Array.from(new Set(kindsToQuery)),
          authors: normalizedPubkeys,
          until,
        };
        if (since && since > 0) {
          authorFilter.since = since;
        }
        filters.push(authorFilter);
      }

      const profileFilter: any = {
        kinds: [0, 10002],
        authors: normalizedPubkeys,
      };
      filters.push(profileFilter);

      if (flags.includeZaps) {
        const zapFilter: any = {
          kinds: [9735],
          '#p': normalizedPubkeys,
          until,
        };
        if (since && since > 0) {
          zapFilter.since = since;
        }
        filters.push(zapFilter);
      }

      console.log(`[Worker /fetch-activity] Sending filters:`, JSON.stringify(filters));

      // Fetch from bootstrap and custom relays
      rawEvents = await fetchEventsFromRelays(effectiveRelays, filters, { timeoutMs: 5000 });
      console.log(`[Worker /fetch-activity] Raw events fetched: ${rawEvents.length}`);

      // Check if NIP-65 discovered new write relays not yet queried. Anyone can publish a kind 10002
      // list naming arbitrary hosts, so candidates go through SSRF validation and a hard cap.
      const discoveredCandidates: string[] = [];
      for (const ev of rawEvents) {
        if (ev.kind === 10002 && normalizedPubkeys.includes(ev.pubkey)) {
          const authorRelays = extractAuthorRelays(ev.pubkey, ev.tags);
          discoveredCandidates.push(...authorRelays.writeRelays);
        }
      }
      const discoveredRelays = filterDiscoveredRelays(discoveredCandidates, effectiveRelays, c.env);

      // If additional author outbox relays were discovered, query them in parallel
      if (discoveredRelays.length > 0) {
        console.log(`[Worker /fetch-activity] Discovered additional outbox relays:`, discoveredRelays);
        const outboxEvents = await fetchEventsFromRelays(discoveredRelays, filters, {
          timeoutMs: 4000,
        });
        const eventMap = new Map<string, NostrEvent>();
        for (const ev of [...rawEvents, ...outboxEvents]) {
          if (ev && ev.id && !eventMap.has(ev.id)) {
            eventMap.set(ev.id, ev);
          }
        }
        rawEvents = Array.from(eventMap.values());
        effectiveRelays.push(...discoveredRelays);
      }

      // Discover zapper pubkeys and fetch their Kind 0 profiles if missing
      const zapperPubkeys = new Set<string>();
      for (const ev of rawEvents) {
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
          rawEvents.filter((ev) => ev.kind === 0).map((ev) => ev.pubkey)
        );
        const missing = Array.from(zapperPubkeys).filter((pk) => !existingProfiles.has(pk));
        if (missing.length > 0) {
          console.log(`[Worker /fetch-activity] Fetching profiles for ${missing.length} zappers`);
          const zapperProfiles = await fetchEventsFromRelays(
            effectiveRelays,
            [{ kinds: [0], authors: missing.slice(0, 15) }],
            { timeoutMs: 3500 }
          );
          const eventMap = new Map<string, NostrEvent>();
          for (const ev of [...rawEvents, ...zapperProfiles]) {
            if (ev && ev.id && !eventMap.has(ev.id)) {
              eventMap.set(ev.id, ev);
            }
          }
          rawEvents = Array.from(eventMap.values());
        }
      }
    }

    const activities = await Promise.all(
      normalizedPubkeys.map(async (pubkey: string) => {
        const zapReceiptSignerPubkey = await resolveAuthorZapReceiptSigner(pubkey, rawEvents);
        return processNostrAuthorEvents(pubkey, rawEvents, { ...flags, zapReceiptSignerPubkey });
      })
    );

    const primaryActivity = activities[0];
    console.log(`[Worker /fetch-activity] Processed activity stats:`, JSON.stringify(primaryActivity?.stats));

    return c.json<ApiResponse>({
      success: true,
      data: {
        activities,
        author: primaryActivity?.pubkey || normalizedPubkeys[0],
        relays: effectiveRelays,
        totalEvents: rawEvents.length,
        totalRawEvents: rawEvents.length,
        events: rawEvents,
        stats: primaryActivity?.stats || {
          totalNotes: 0,
          totalArticles: 0,
          totalVideos: 0,
          totalZapsReceived: 0,
          totalSatsReceived: 0,
        },
      },
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error(`[Worker /fetch-activity] requestId=${c.get('requestId')} failed:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Activity ingestion failed',
        timestamp: Date.now(),
      },
      500
    );
  }
});
