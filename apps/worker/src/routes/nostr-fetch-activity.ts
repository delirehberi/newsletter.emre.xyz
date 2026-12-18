import {
  DEFAULT_BOOTSTRAP_RELAYS, fetchEventsFromRelays, extractAuthorRelays, parseZapEvent,
  NOSTR_CONTENT_KINDS, resolveFilterFlags, validateRelayUrl,
} from '@nostr-newsletter/core';
import type { Filter, NostrEvent } from 'nostr-tools';
import type { Bindings } from '../types';

/** Additional NIP-65 outbox relays the worker will connect to per request. */
export const MAX_DISCOVERED_RELAYS = 10;

/** Keeps only discovered (attacker-controllable NIP-65) relays that pass SSRF validation. */
export function filterDiscoveredRelays(candidates: string[], known: string[], env: Bindings): string[] {
  const accepted: string[] = [];
  for (const candidate of candidates) {
    if (accepted.length >= MAX_DISCOVERED_RELAYS) break;
    const check = validateRelayUrl(candidate, { allowInsecure: env.ENVIRONMENT === 'development' });
    if (!check.allowed || !check.url) continue;
    if (known.includes(check.url) || accepted.includes(check.url)) continue;
    accepted.push(check.url);
  }
  return accepted;
}


interface ActivityFetchOptions {
  pubkeys: string[];
  clientEvents: NostrEvent[];
  relays: string[];
  flags: ReturnType<typeof resolveFilterFlags>;
  window: { since: number; until: number };
  env: Bindings;
}

export async function fetchActivityEvents(options: ActivityFetchOptions) {
    const normalizedPubkeys = options.pubkeys;
    let rawEvents: NostrEvent[] = options.clientEvents;
    let effectiveRelays: string[] = [];

    const flags = options.flags;

    if (rawEvents.length === 0) {
      effectiveRelays = Array.from(new Set([...DEFAULT_BOOTSTRAP_RELAYS, ...options.relays]));
      console.log(`[Worker /fetch-activity] Effective relays to query:`, effectiveRelays);

      const { since, until } = options.window;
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

      const filters: Filter[] = [];

      if (kindsToQuery.length > 0) {
        const authorFilter: Filter = {
          kinds: Array.from(new Set(kindsToQuery)),
          authors: normalizedPubkeys,
          until,
        };
        if (since && since > 0) {
          authorFilter.since = since;
        }
        filters.push(authorFilter);
      }

      const profileFilter: Filter = {
        kinds: [0, 10002],
        authors: normalizedPubkeys,
      };
      filters.push(profileFilter);

      if (flags.includeZaps) {
        const zapFilter: Filter = {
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
      const discoveredRelays = filterDiscoveredRelays(discoveredCandidates, effectiveRelays, options.env);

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
  return { rawEvents, effectiveRelays };
}
