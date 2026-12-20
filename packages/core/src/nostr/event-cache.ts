/**
 * Relay event cache
 * Runtime-agnostic read-through cache for creator activity events. Storage sits behind
 * `RelayEventCacheStore`; every event is re-authenticated and re-bounded by `selectFetchedEvents`
 * both before it enters the store and after it leaves, so a poisoned store cannot bypass the guard.
 */

import type { Filter, NostrEvent } from 'nostr-tools';
import { selectFetchedEvents } from '../ai/synthesis-input';
import { MAX_SYNTHESIS_EVENTS } from '../ai/schemas';
import { dropSupersededReplaceableEvents, isNewerVersion, isReplaceableKind, replaceableKey } from './ingestion';

/** How long a synced author is served from the cache without asking upstream relays. */
export const RELAY_CACHE_TTL_SECONDS = 300;
/** Rows kept per author (and per zap recipient); older rows are pruned on write. */
export const MAX_CACHED_EVENTS_PER_AUTHOR = 2_000;

const ZAP_RECEIPT_KIND = 9735;

export interface RelayEventQuery {
  /** Events signed by any of these pubkeys. */
  authors: string[];
  /** Zap receipts (kind 9735) addressed to any of these pubkeys; they are signed by the LNURL server. */
  zapRecipients: string[];
  kinds: number[];
  limit: number;
}

/** What a past upstream fetch covered for one author and filter scope. */
export interface RelaySyncState {
  syncedAt: number;
  /** Lower bound of the fetched time window; 0 when it was unbounded. */
  coveredSince: number;
}

export interface RelayEventCacheStore {
  /** Returns matching events, newest first. Results are untrusted and re-checked by the caller. */
  query(query: RelayEventQuery): Promise<NostrEvent[]>;
  /** Stores verified events. Implementations keep only the newest version of replaceable keys. */
  put(events: NostrEvent[], cachedAt: number): Promise<void>;
  getSyncState(pubkey: string, scope: string): Promise<RelaySyncState | null>;
  markSynced(pubkeys: string[], scope: string, state: RelaySyncState): Promise<void>;
}

/** Identifies which event kinds a fetch covered, so a narrower earlier fetch never looks fresh. */
export function cacheScope(filters: Filter[]): string {
  const kinds = new Set<number>();
  for (const filter of filters) for (const kind of filter.kinds ?? []) kinds.add(kind);
  return [...kinds].sort((a, b) => a - b).join(',');
}

/** Oldest `since` among the windowed filters, or 0 when no filter is windowed. */
export function windowSince(filters: Filter[]): number {
  const sinces = filters.flatMap((filter) => (filter.since !== undefined ? [filter.since] : []));
  return sinces.length > 0 ? Math.min(...sinces) : 0;
}

function queryFor(pubkeys: string[], filters: Filter[]): RelayEventQuery {
  const kinds = new Set<number>();
  for (const filter of filters) for (const kind of filter.kinds ?? []) kinds.add(kind);
  return {
    authors: pubkeys,
    zapRecipients: kinds.has(ZAP_RECEIPT_KIND) ? pubkeys : [],
    kinds: [...kinds],
    limit: MAX_SYNTHESIS_EVENTS,
  };
}

/** Merges event lists, keeping one copy per id and only the newest version of replaceable keys. */
export function mergeEvents(...lists: readonly NostrEvent[][]): NostrEvent[] {
  const byId = new Map<string, NostrEvent>();
  for (const event of lists.flat()) if (!byId.has(event.id)) byId.set(event.id, event);
  return dropSupersededReplaceableEvents([...byId.values()]);
}

export interface RelayCacheRead {
  events: NostrEvent[];
  /** True when every author was synced within the TTL for a compatible scope and window. */
  fresh: boolean;
}

export async function readRelayCache(
  store: RelayEventCacheStore,
  pubkeys: string[],
  filters: Filter[],
  options: { now: number; ttlSeconds?: number; refresh?: boolean }
): Promise<RelayCacheRead> {
  const events = selectFetchedEvents(await store.query(queryFor(pubkeys, filters)), filters);
  if (options.refresh) return { events, fresh: false };
  const ttl = options.ttlSeconds ?? RELAY_CACHE_TTL_SECONDS;
  const scope = cacheScope(filters);
  const since = windowSince(filters);
  const states = await Promise.all(pubkeys.map((pubkey) => store.getSyncState(pubkey, scope)));
  const fresh = states.every(
    (state) => state !== null && options.now - state.syncedAt < ttl && state.coveredSince <= since
  );
  return { events, fresh };
}

/** Cached profiles for pubkeys outside the author set, e.g. zappers named in receipts. */
export async function readCachedProfiles(
  store: RelayEventCacheStore,
  pubkeys: string[],
  filters: Filter[]
): Promise<NostrEvent[]> {
  if (pubkeys.length === 0) return [];
  const query: RelayEventQuery = { authors: pubkeys, zapRecipients: [], kinds: [0], limit: pubkeys.length };
  return selectFetchedEvents(await store.query(query), filters);
}

/**
 * Verifies `events` against `filters` and stores the survivors. Forged, oversized or out-of-filter
 * events are dropped. `synced` records the fetch as covering `pubkeys` so reads can be served fresh.
 */
export async function writeRelayCache(
  store: RelayEventCacheStore,
  pubkeys: string[],
  filters: Filter[],
  events: readonly unknown[],
  options: { now: number; synced: boolean }
): Promise<NostrEvent[]> {
  const verified = selectFetchedEvents(events, filters);
  await store.put(verified, options.now);
  if (options.synced) {
    await store.markSynced(pubkeys, cacheScope(filters), { syncedAt: options.now, coveredSince: windowSince(filters) });
  }
  return verified;
}

function eventSlotKey(event: NostrEvent): string {
  return isReplaceableKind(event.kind) ? replaceableKey(event) : event.id;
}

/** In-memory store for tests and single-isolate use. Applies NIP-01 replacement on `put`. */
export function createInMemoryEventCacheStore(): RelayEventCacheStore {
  const slots = new Map<string, NostrEvent>();
  const syncStates = new Map<string, RelaySyncState>();
  return {
    async query(query) {
      const authors = new Set(query.authors);
      const recipients = new Set(query.zapRecipients);
      const kinds = new Set(query.kinds);
      const matches = [...slots.values()].filter((event) => {
        if (!kinds.has(event.kind)) return false;
        if (authors.has(event.pubkey)) return true;
        return event.kind === ZAP_RECEIPT_KIND && event.tags.some((tag) => tag[0] === 'p' && recipients.has(tag[1] ?? ''));
      });
      matches.sort((a, b) => b.created_at - a.created_at || a.id.localeCompare(b.id));
      return matches.slice(0, query.limit);
    },
    async put(events) {
      for (const event of events) {
        const key = eventSlotKey(event);
        const current = slots.get(key);
        if (!current || (isReplaceableKind(event.kind) && isNewerVersion(event, current))) slots.set(key, event);
      }
    },
    async getSyncState(pubkey, scope) {
      return syncStates.get(`${pubkey}|${scope}`) ?? null;
    },
    async markSynced(pubkeys, scope, state) {
      for (const pubkey of pubkeys) syncStates.set(`${pubkey}|${scope}`, state);
    },
  };
}
