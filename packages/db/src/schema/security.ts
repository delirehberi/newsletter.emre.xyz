import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { users } from './users';

/**
 * Fixed-window request counters shared by every Worker isolate.
 * `key` identifies the limited subject (e.g. `subscribe:ip:<hash>`); rows past `expiresAt` are swept by the cron.
 */
export const rateLimits = sqliteTable(
  'rate_limits',
  {
    key: text('key').primaryKey(),
    windowStart: integer('window_start').notNull(),
    count: integer('count').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => ({
    expiresIdx: index('rate_limits_expires_at_idx').on(table.expiresAt),
  })
);

/**
 * NIP-98 event ids already accepted, so a captured Authorization header cannot be replayed
 * against another isolate. Rows past `expiresAt` are swept by the cron.
 */
export const nip98Replays = sqliteTable(
  'nip98_replays',
  {
    eventId: text('event_id', { length: 64 }).primaryKey(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => ({
    expiresIdx: index('nip98_replays_expires_at_idx').on(table.expiresAt),
  })
);

/**
 * One-time starter credit grants. Each account and each NIP-05 identifier can claim once.
 */
export const starterCreditGrants = sqliteTable(
  'starter_credit_grants',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    nip05: text('nip05').notNull(), // lowercased "name@domain"
    credits: integer('credits').notNull(),
    grantedAt: integer('granted_at').notNull(),
  },
  (table) => ({
    userUniqueIdx: uniqueIndex('starter_credit_grants_user_id_unique_idx').on(table.userId),
    nip05UniqueIdx: uniqueIndex('starter_credit_grants_nip05_unique_idx').on(table.nip05),
  })
);
