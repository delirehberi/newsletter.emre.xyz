import { sqliteTable, text, integer, index, uniqueIndex, primaryKey } from 'drizzle-orm/sqlite-core';
import { users } from './users';

export const contacts = sqliteTable(
  'contacts',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    name: text('name'),
    timezone: text('timezone').default('UTC').notNull(),
    status: text('status', {
      enum: ['pending', 'subscribed', 'unsubscribed', 'bounced'],
    })
      .default('subscribed')
      .notNull(),
    metadata: text('metadata'), // JSON object for arbitrary subscriber metadata
    /** Hex pubkey of the subscriber's Nostr identity, used for DM delivery. */
    nostrPubkey: text('nostr_pubkey'),
    /** Unix seconds when the subscriber opted in to receive issues as Nostr DMs; null means not opted in. */
    dmOptInAt: integer('dm_opt_in_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userEmailIdx: uniqueIndex('contacts_user_email_unique_idx').on(table.userId, table.email),
    userStatusIdx: index('contacts_user_status_idx').on(table.userId, table.status),
    userTimezoneIdx: index('contacts_user_timezone_idx').on(table.userId, table.timezone),
    userDmOptInIdx: index('contacts_user_dm_opt_in_idx').on(table.userId, table.dmOptInAt),
  })
);

export const subscriptionConfirmations = sqliteTable(
  'subscription_confirmations',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contactId: text('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    token: text('token').notNull(),
    source: text('source').default('web_form').notNull(),
    expiresAt: integer('expires_at').notNull(),
    confirmedAt: integer('confirmed_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    tokenIdx: uniqueIndex('sub_confirmations_token_unique_idx').on(table.token),
    contactIdx: index('sub_confirmations_contact_idx').on(table.contactId),
    userIdx: index('sub_confirmations_user_idx').on(table.userId),
  })
);

export const tags = sqliteTable(
  'tags',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    color: text('color').default('#6366f1').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    userNameIdx: uniqueIndex('tags_user_name_unique_idx').on(table.userId, table.name),
  })
);

export const contactTags = sqliteTable(
  'contact_tags',
  {
    contactId: text('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    tagId: text('tag_id')
      .notNull()
      .references(() => tags.id, { onDelete: 'cascade' }),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    pk: primaryKey({ columns: [table.contactId, table.tagId] }),
    tagIdx: index('contact_tags_tag_id_idx').on(table.tagId),
  })
);

export const unsubscribes = sqliteTable(
  'unsubscribes',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    contactId: text('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    email: text('email').notNull(),
    reason: text('reason'),
    campaignId: text('campaign_id'),
    unsubscribedAt: integer('unsubscribed_at').notNull(),
  },
  (table) => ({
    userEmailIdx: index('unsubscribes_user_email_idx').on(table.userId, table.email),
    userIdx: index('unsubscribes_user_id_idx').on(table.userId),
  })
);

/**
 * Addresses that bounced or complained, per creator. Unlike `unsubscribes`, a suppression is never
 * cleared by a double opt-in: it outlives the contact row, so deleting and re-adding, importing, a
 * creator status change or a public re-subscribe cannot make the address mailable again.
 */
export const suppressions = sqliteTable(
  'suppressions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    reason: text('reason', { enum: ['bounce', 'complaint'] }).notNull(),
    detail: text('detail'),
    campaignId: text('campaign_id'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    userEmailIdx: uniqueIndex('suppressions_user_email_unique_idx').on(table.userId, table.email),
  })
);
