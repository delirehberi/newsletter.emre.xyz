import { sqliteTable, text, integer, index } from 'drizzle-orm/sqlite-core';
import { users, providerKeys } from './users';
import { contacts } from './audience';

export const templates = sqliteTable(
  'templates',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').references(() => users.id, { onDelete: 'cascade' }), // Nullable for system templates
    slug: text('slug').notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isSystem: integer('is_system', { mode: 'boolean' }).default(false).notNull(),
    htmlLayout: text('html_layout').notNull(),
    cssStyles: text('css_styles').notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdx: index('templates_user_id_idx').on(table.userId),
    slugIdx: index('templates_slug_idx').on(table.slug),
  })
);

export const newsletters = sqliteTable(
  'newsletters',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    title: text('title').notNull(),
    subtitle: text('subtitle'),
    editionNumber: integer('edition_number').default(1).notNull(),
    targetLanguage: text('target_language').default('en').notNull(),
    modelTier: text('model_tier', {
      enum: ['gemini-3.8-flash', 'gemini-3.7-flash', 'gemini-3.5-flash-lite', 'gemini-3.1-pro-preview', 'gemini-3.1-flash-lite'],
    })
      .default('gemini-3.8-flash')
      .notNull(),
    sourcePubkeys: text('source_pubkeys').notNull(), // JSON array of hex pubkeys
    sourceDateRangeStart: integer('source_date_range_start').notNull(),
    sourceDateRangeEnd: integer('source_date_range_end').notNull(),
    extractedItemsCount: integer('extracted_items_count').default(0).notNull(),
    structuredContent: text('structured_content').notNull(), // JSON string representation of sections
    htmlContent: text('html_content').notNull(),
    status: text('status', {
      enum: ['draft', 'synthesizing', 'ready', 'archived'],
    })
      .default('draft')
      .notNull(),
    // NIP-23 cross-publish record: the signed kind-30023 event id, its naddr and the relays that accepted it.
    nostrEventId: text('nostr_event_id'),
    nostrNaddr: text('nostr_naddr'),
    nostrPublishedAt: integer('nostr_published_at'),
    nostrRelays: text('nostr_relays'), // JSON array of relay URLs that acknowledged the event
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdx: index('newsletters_user_id_idx').on(table.userId),
    userStatusIdx: index('newsletters_user_status_idx').on(table.userId, table.status),
  })
);

export const campaigns = sqliteTable(
  'campaigns',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    newsletterId: text('newsletter_id')
      .notNull()
      .references(() => newsletters.id, { onDelete: 'restrict' }),
    templateId: text('template_id')
      .notNull()
      .references(() => templates.id, { onDelete: 'restrict' }),
    providerKeyId: text('provider_key_id').references(() => providerKeys.id, {
      onDelete: 'set null',
    }),
    // How the campaign was billed at creation: 'custom' paid no delivery credits and must only ever
    // send through the creator's provider key. Stored separately because provider_key_id can be
    // nulled by ON DELETE SET NULL, which must never turn into a free platform send.
    deliveryMode: text('delivery_mode', { enum: ['platform', 'custom'] })
      .default('platform')
      .notNull(),
    name: text('name').notNull(),
    subject: text('subject').notNull(),
    fromEmail: text('from_email').notNull(),
    fromName: text('from_name').notNull(),
    replyTo: text('reply_to'),
    targetSendWindowHour: integer('target_send_window_hour').default(8).notNull(), // 0-23 recipient local time
    scheduledDate: text('scheduled_date').notNull(), // YYYY-MM-DD
    // Null targets the regular audience. An empty array targets every active paid tier.
    paidTierIds: text('paid_tier_ids', { mode: 'json' }).$type<string[]>(),
    status: text('status', {
      enum: ['draft', 'scheduled', 'processing', 'completed', 'cancelled', 'failed'],
    })
      .default('draft')
      .notNull(),
    totalRecipients: integer('total_recipients').default(0).notNull(),
    sentCount: integer('sent_count').default(0).notNull(),
    failedCount: integer('failed_count').default(0).notNull(),
    bouncedCount: integer('bounced_count').default(0).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdx: index('campaigns_user_id_idx').on(table.userId),
    userStatusIdx: index('campaigns_user_status_idx').on(table.userId, table.status),
    newsletterIdx: index('campaigns_newsletter_id_idx').on(table.newsletterId),
  })
);

export const campaignBatches = sqliteTable(
  'campaign_batches',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    timezone: text('timezone').notNull(),
    targetDispatchTimeUtc: integer('target_dispatch_time_utc').notNull(),
    status: text('status', {
      enum: ['pending', 'queued', 'dispatching', 'completed', 'failed'],
    })
      .default('pending')
      .notNull(),
    recipientsCount: integer('recipients_count').default(0).notNull(),
    createdAt: integer('created_at').notNull(),
    dispatchedAt: integer('dispatched_at'),
    dispatchLeaseUntil: integer('dispatch_lease_until'),
  },
  (table) => ({
    campaignIdx: index('campaign_batches_campaign_id_idx').on(table.campaignId),
    statusDispatchIdx: index('campaign_batches_status_dispatch_idx').on(
      table.status,
      table.targetDispatchTimeUtc
    ),
  })
);

export const campaignRecipients = sqliteTable(
  'campaign_recipients',
  {
    id: text('id').primaryKey(),
    campaignId: text('campaign_id')
      .notNull()
      .references(() => campaigns.id, { onDelete: 'cascade' }),
    batchId: text('batch_id').references(() => campaignBatches.id, {
      onDelete: 'set null',
    }),
    contactId: text('contact_id')
      .notNull()
      .references(() => contacts.id, { onDelete: 'cascade' }),
    email: text('email').notNull(),
    // pending: awaiting dispatch; queued: enqueued on EMAIL_QUEUE; skipped: not sent because the
    // contact unsubscribed or the campaign was cancelled after scheduling. sending: claimed, with
    // delivery in flight or unknown; never automatically resend this state.
    status: text('status', {
      enum: ['pending', 'queued', 'sending', 'sent', 'failed', 'bounced', 'skipped'],
    })
      .default('pending')
      .notNull(),
    errorMessage: text('error_message'),
    providerMessageId: text('provider_message_id'),
    queuedAt: integer('queued_at'),
    sentAt: integer('sent_at'),
  },
  (table) => ({
    campaignIdx: index('campaign_recipients_campaign_id_idx').on(table.campaignId),
    batchIdx: index('campaign_recipients_batch_id_idx').on(table.batchId),
    statusIdx: index('campaign_recipients_status_idx').on(table.status),
    statusQueuedIdx: index('campaign_recipients_status_queued_idx').on(table.status, table.queuedAt),
  })
);
