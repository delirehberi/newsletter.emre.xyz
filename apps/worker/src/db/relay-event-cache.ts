import {
  relayEvents, relaySyncStates, and, desc, eq, inArray, ne, notInArray, or,
  type Database,
} from '@nostr-newsletter/db';
import {
  MAX_CACHED_EVENTS_PER_AUTHOR, isNewerVersion, isReplaceableKind, replaceableKey,
  type RelayEventCacheStore,
} from '@nostr-newsletter/core';
import type { NostrEvent } from 'nostr-tools';
import { chunk, rowsPerInsert, runAtomicBatch, type D1BatchStatement } from './batch-insert';

const ZAP_RECEIPT_KIND = 9735;
/** Bound parameters per IN (...) list, well under D1's limit of 100 per statement. */
const MAX_IN_LIST_SIZE = 90;

type RelayEventRow = typeof relayEvents.$inferInsert;

function toRow(event: NostrEvent, cachedAt: number): RelayEventRow {
  return {
    id: event.id,
    pubkey: event.pubkey,
    kind: event.kind,
    createdAt: event.created_at,
    replaceKey: isReplaceableKind(event.kind) ? replaceableKey(event) : null,
    zapRecipient: event.kind === ZAP_RECEIPT_KIND ? (event.tags.find((tag) => tag[0] === 'p')?.[1] ?? null) : null,
    eventJson: JSON.stringify(event),
    cachedAt,
  };
}

function parseRow(eventJson: string): NostrEvent | null {
  try {
    return JSON.parse(eventJson) as NostrEvent;
  } catch (error) {
    console.warn('[RelayEventCache] Skipping unreadable cached row:', error);
    return null;
  }
}

/** Existing newest version per replace key, so superseded rows can be deleted. */
async function loadExistingVersions(db: Database, keys: string[]): Promise<Map<string, NostrEvent[]>> {
  const existing = new Map<string, NostrEvent[]>();
  for (const part of chunk(keys, MAX_IN_LIST_SIZE)) {
    const rows = await db
      .select({ replaceKey: relayEvents.replaceKey, eventJson: relayEvents.eventJson })
      .from(relayEvents)
      .where(inArray(relayEvents.replaceKey, part));
    for (const row of rows) {
      const event = parseRow(row.eventJson);
      if (!row.replaceKey || !event) continue;
      existing.set(row.replaceKey, [...(existing.get(row.replaceKey) ?? []), event]);
    }
  }
  return existing;
}

/** D1-backed relay event cache. Callers pass only events already verified by `selectFetchedEvents`. */
export function createD1EventCacheStore(db: Database): RelayEventCacheStore {
  return {
    async query(query) {
      const owners = [
        ...(query.authors.length > 0 ? [inArray(relayEvents.pubkey, query.authors)] : []),
        ...(query.zapRecipients.length > 0 ? [inArray(relayEvents.zapRecipient, query.zapRecipients)] : []),
      ];
      if (owners.length === 0 || query.kinds.length === 0) return [];
      const rows = await db
        .select({ eventJson: relayEvents.eventJson })
        .from(relayEvents)
        .where(and(inArray(relayEvents.kind, query.kinds), or(...owners)))
        .orderBy(desc(relayEvents.createdAt))
        .limit(query.limit);
      return rows.flatMap((row) => parseRow(row.eventJson) ?? []);
    },

    async put(events, cachedAt) {
      if (events.length === 0) return;
      const keys = [...new Set(events.flatMap((event) => (isReplaceableKind(event.kind) ? [replaceableKey(event)] : [])))];
      const existing = await loadExistingVersions(db, keys);

      // Keep the newest version of each replace key among stored and incoming events.
      const incoming = new Map<string, NostrEvent>();
      const staleIds = new Set<string>();
      for (const event of events) {
        if (!isReplaceableKind(event.kind)) {
          incoming.set(event.id, event);
          continue;
        }
        const key = replaceableKey(event);
        const stored = existing.get(key) ?? [];
        if (stored.some((version) => version.id === event.id || !isNewerVersion(event, version))) continue;
        for (const version of stored) staleIds.add(version.id);
        const pending = incoming.get(key);
        if (!pending || isNewerVersion(event, pending)) incoming.set(key, event);
      }
      // Incoming replaceable winners are keyed by replace key above; regular events by id.
      const rows = [...incoming.values()].map((event) => toRow(event, cachedAt));

      const statements: D1BatchStatement[] = [];
      for (const part of chunk([...staleIds], MAX_IN_LIST_SIZE)) {
        statements.push(db.delete(relayEvents).where(inArray(relayEvents.id, part)));
      }
      for (const part of chunk(rows, rowsPerInsert(relayEvents))) {
        statements.push(db.insert(relayEvents).values(part).onConflictDoNothing());
      }

      const authors = new Set(rows.filter((row) => row.kind !== ZAP_RECEIPT_KIND).map((row) => row.pubkey));
      const recipients = new Set(rows.flatMap((row) => (row.zapRecipient ? [row.zapRecipient] : [])));
      for (const pubkey of authors) {
        const owned = and(eq(relayEvents.pubkey, pubkey), ne(relayEvents.kind, ZAP_RECEIPT_KIND));
        const newest = db.select({ id: relayEvents.id }).from(relayEvents).where(owned)
          .orderBy(desc(relayEvents.createdAt)).limit(MAX_CACHED_EVENTS_PER_AUTHOR);
        statements.push(db.delete(relayEvents).where(and(owned, notInArray(relayEvents.id, newest))));
      }
      for (const recipient of recipients) {
        const owned = eq(relayEvents.zapRecipient, recipient);
        const newest = db.select({ id: relayEvents.id }).from(relayEvents).where(owned)
          .orderBy(desc(relayEvents.createdAt)).limit(MAX_CACHED_EVENTS_PER_AUTHOR);
        statements.push(db.delete(relayEvents).where(and(owned, notInArray(relayEvents.id, newest))));
      }
      await runAtomicBatch(db, statements);
    },

    async getSyncState(pubkey, scope) {
      const [row] = await db
        .select({ syncedAt: relaySyncStates.syncedAt, coveredSince: relaySyncStates.coveredSince })
        .from(relaySyncStates)
        .where(and(eq(relaySyncStates.pubkey, pubkey), eq(relaySyncStates.scope, scope)))
        .limit(1);
      return row ?? null;
    },

    async markSynced(pubkeys, scope, state) {
      const statements = pubkeys.map((pubkey) =>
        db
          .insert(relaySyncStates)
          .values({ pubkey, scope, ...state })
          .onConflictDoUpdate({
            target: [relaySyncStates.pubkey, relaySyncStates.scope],
            set: { syncedAt: state.syncedAt, coveredSince: state.coveredSince },
          })
      );
      await runAtomicBatch(db, statements);
    },
  };
}
