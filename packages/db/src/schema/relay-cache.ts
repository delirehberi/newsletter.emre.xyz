import { sqliteTable, text, integer, index, primaryKey } from 'drizzle-orm/sqlite-core';

/**
 * Signature-verified Nostr events mirrored from public relays for creator ingestion.
 * `replaceKey` is `kind:pubkey:d` for replaceable/addressable kinds and null for regular events.
 * `zapRecipient` is the first `p` tag of a zap receipt, which is signed by the LNURL server.
 */
export const relayEvents = sqliteTable(
  'relay_events',
  {
    id: text('id', { length: 64 }).primaryKey(),
    pubkey: text('pubkey', { length: 64 }).notNull(),
    kind: integer('kind').notNull(),
    createdAt: integer('created_at').notNull(),
    replaceKey: text('replace_key'),
    zapRecipient: text('zap_recipient', { length: 64 }),
    eventJson: text('event_json').notNull(),
    cachedAt: integer('cached_at').notNull(),
  },
  (table) => ({
    authorIdx: index('relay_events_pubkey_kind_created_idx').on(table.pubkey, table.kind, table.createdAt),
    zapRecipientIdx: index('relay_events_zap_recipient_idx').on(table.zapRecipient, table.createdAt),
    replaceKeyIdx: index('relay_events_replace_key_idx').on(table.replaceKey),
  })
);

/** When an author was last fetched from upstream relays, per kind scope. */
export const relaySyncStates = sqliteTable(
  'relay_sync_states',
  {
    pubkey: text('pubkey', { length: 64 }).notNull(),
    scope: text('scope').notNull(),
    syncedAt: integer('synced_at').notNull(),
    coveredSince: integer('covered_since').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.pubkey, table.scope] }),
  })
);
