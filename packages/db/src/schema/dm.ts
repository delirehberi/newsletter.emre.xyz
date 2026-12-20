import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { users } from './users';
import { newsletters } from './newsletters';
import { contacts } from './audience';

/** A creator's Nostr DM broadcast of one newsletter issue. */
export const dmBroadcasts = sqliteTable(
  'dm_broadcasts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    newsletterId: text('newsletter_id').references(() => newsletters.id, { onDelete: 'set null' }),
    protocol: text('protocol', { enum: ['nip17', 'nip04'] }).notNull(),
    totalCount: integer('total_count').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userCreatedIdx: index('dm_broadcasts_user_created_idx').on(table.userId, table.createdAt),
  })
);

/**
 * One prepared DM for one recipient. `event` is the already signed/wrapped event built in the creator's
 * client, so the Worker never holds the creator's key.
 */
export const dmDeliveries = sqliteTable(
  'dm_deliveries',
  {
    id: text('id').primaryKey(),
    broadcastId: text('broadcast_id')
      .notNull()
      .references(() => dmBroadcasts.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contactId: text('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    recipientPubkey: text('recipient_pubkey').notNull(),
    relays: text('relays').notNull(), // JSON string[] of validated wss:// inbox relays
    event: text('event').notNull(), // JSON signed Nostr event
    /** `sent` once any relay accepted the event; `failed` once every relay gave up. */
    status: text('status', { enum: ['pending', 'sent', 'failed'] })
      .default('pending')
      .notNull(),
    /** Relays that have neither accepted nor exhausted their retries yet. */
    relaysPending: integer('relays_pending').notNull(),
    error: text('error'),
    sentAt: integer('sent_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    broadcastStatusIdx: index('dm_deliveries_broadcast_status_idx').on(table.broadcastId, table.status),
    userIdx: index('dm_deliveries_user_idx').on(table.userId),
  })
);

export type DmBroadcast = typeof dmBroadcasts.$inferSelect;
export type DmDelivery = typeof dmDeliveries.$inferSelect;
