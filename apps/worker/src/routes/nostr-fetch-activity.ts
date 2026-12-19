import {
  DEFAULT_BOOTSTRAP_RELAYS, fetchEventsFromRelays, extractAuthorRelays, parseZapEvent,
  resolveFilterFlags, validateRelayUrl, createSynthesisFetchFilters, selectFetchedEvents,
  MAX_SYNTHESIS_EVENTS,
} from '@nostr-newsletter/core';
import type { Filter, NostrEvent } from 'nostr-tools';
import type { Bindings } from '../types';

/** Additional NIP-65 outbox relays the worker will connect to per request. */
export const MAX_DISCOVERED_RELAYS = 10;
const ACTIVITY_TIMEOUT_MS = 5_000;
const OUTBOX_TIMEOUT_MS = 4_000;
const PROFILE_TIMEOUT_MS = 3_500;
const MAX_ZAPPER_PROFILES = 15;
const PROFILE_KIND = 0;
const RELAY_LIST_KIND = 10002;
const ZAP_RECEIPT_KIND = 9735;
const HEX_PUBKEY_PATTERN = /^[0-9a-f]{64}$/;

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
  applyWindowToClientEvents?: boolean;
  env: Bindings;
}

function discoverAuthorRelays(events: NostrEvent[], options: ActivityFetchOptions, known: string[]): string[] {
  const candidates = options.pubkeys.flatMap((pubkey) => {
    const latest = selectFetchedEvents(events, [{ kinds: [RELAY_LIST_KIND], authors: [pubkey] }])[0];
    return latest ? extractAuthorRelays(pubkey, latest.tags).writeRelays : [];
  });
  return filterDiscoveredRelays(candidates, known, options.env);
}

async function fetchZapperProfiles(events: NostrEvent[], relays: string[], filters: Filter[]): Promise<NostrEvent[]> {
  const profiles = new Set(events.filter((event) => event.kind === PROFILE_KIND).map((event) => event.pubkey));
  const zappers = new Set<string>();
  for (const event of events) {
    if (event.kind !== ZAP_RECEIPT_KIND) continue;
    try {
      const sender = parseZapEvent(event).senderPubkey?.toLowerCase();
      if (sender && HEX_PUBKEY_PATTERN.test(sender) && !profiles.has(sender)) zappers.add(sender);
    } catch (error) {
      console.warn('[Worker /fetch-activity] Skipping malformed zap:', error);
    }
  }
  const missing = [...zappers].slice(0, MAX_ZAPPER_PROFILES);
  if (missing.length === 0) return events;
  const profileFilter: Filter = { kinds: [PROFILE_KIND], authors: missing, limit: MAX_ZAPPER_PROFILES };
  const batch = await fetchEventsFromRelays(relays, [profileFilter], { timeoutMs: PROFILE_TIMEOUT_MS });
  // Restrict the new batch separately: it cannot inject notes or profiles for other pubkeys.
  const verifiedProfiles = selectFetchedEvents(batch, [profileFilter]);
  return selectFetchedEvents([...events, ...verifiedProfiles], [...filters, profileFilter]);
}

/** Fetch, authenticate and bound activity before ingestion or returning it to the browser. */
export async function fetchActivityEvents(options: ActivityFetchOptions) {
  const filters = createSynthesisFetchFilters({ pubkeys: options.pubkeys, flags: options.flags, ...options.window });
  if (options.clientEvents.length > 0) {
    // Client batches may contain zapper profiles fetched by the browser in addition to activity.
    // Only apply the time window when the caller explicitly supplied since/sinceDays/until.
    const baseClientFilters = options.applyWindowToClientEvents
      ? filters
      : createSynthesisFetchFilters({ pubkeys: options.pubkeys, flags: options.flags });
    const clientFilters = [...baseClientFilters, { kinds: [PROFILE_KIND], limit: MAX_SYNTHESIS_EVENTS }];
    return { rawEvents: selectFetchedEvents(options.clientEvents, clientFilters), effectiveRelays: [] };
  }
  const effectiveRelays = [...new Set([...DEFAULT_BOOTSTRAP_RELAYS, ...options.relays])];
  const batch = await fetchEventsFromRelays(effectiveRelays, filters, { timeoutMs: ACTIVITY_TIMEOUT_MS });
  let rawEvents = selectFetchedEvents(batch, filters);
  const discoveredRelays = discoverAuthorRelays(batch, options, effectiveRelays);
  if (discoveredRelays.length > 0) {
    const outbox = await fetchEventsFromRelays(discoveredRelays, filters, { timeoutMs: OUTBOX_TIMEOUT_MS });
    rawEvents = selectFetchedEvents([...rawEvents, ...outbox], filters);
    effectiveRelays.push(...discoveredRelays);
  }
  if (options.flags.includeZaps) rawEvents = await fetchZapperProfiles(rawEvents, effectiveRelays, filters);
  return { rawEvents, effectiveRelays };
}
