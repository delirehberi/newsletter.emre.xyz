import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { users } from './users';

export const webhooks = sqliteTable(
  'webhooks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    url: text('url').notNull(),
    secret: text('secret').notNull(), // AES-256-GCM encrypted 32-byte hex HMAC secret
    description: text('description'),
    events: text('events').notNull(), // JSON array of subscribed event names
    isActive: integer('is_active', { mode: 'boolean' }).default(true).notNull(),
    failureCount: integer('failure_count').default(0).notNull(),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdx: index('webhooks_user_id_idx').on(table.userId),
    userActiveIdx: index('webhooks_user_active_idx').on(table.userId, table.isActive),
  })
);

export const webhookDeliveries = sqliteTable(
  'webhook_deliveries',
  {
    id: text('id').primaryKey(),
    webhookId: text('webhook_id')
      .notNull()
      .references(() => webhooks.id, { onDelete: 'cascade' }),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    event: text('event').notNull(),
    deliveryId: text('delivery_id').notNull(),
    payload: text('payload').notNull(), // JSON payload string
    statusCode: integer('status_code'),
    responseBody: text('response_body'),
    durationMs: integer('duration_ms'),
    attempt: integer('attempt').default(1).notNull(),
    maxAttempts: integer('max_attempts').default(4).notNull(),
    nextRetryAt: integer('next_retry_at'),
    status: text('status', {
      enum: ['pending', 'success', 'failed', 'retrying'],
    })
      .default('pending')
      .notNull(),
    createdAt: integer('created_at').notNull(),
    completedAt: integer('completed_at'),
  },
  (table) => ({
    deliveryIdUniqueIdx: uniqueIndex('webhook_deliveries_delivery_id_unique_idx').on(
      table.deliveryId
    ),
    webhookIdx: index('webhook_deliveries_webhook_id_idx').on(table.webhookId),
    userIdx: index('webhook_deliveries_user_id_idx').on(table.userId),
    statusRetryIdx: index('webhook_deliveries_status_retry_idx').on(
      table.status,
      table.nextRetryAt
    ),
  })
);
