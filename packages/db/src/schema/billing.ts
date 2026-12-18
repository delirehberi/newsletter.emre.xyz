import { sqliteTable, text, integer, index, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';
import { users } from './users';

export const creditLedger = sqliteTable(
  'credit_ledger',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    balanceCredits: integer('balance_credits').default(0).notNull(),
    totalPurchased: integer('total_purchased').default(0).notNull(),
    totalConsumed: integer('total_consumed').default(0).notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => ({
    userIdUniqueIdx: uniqueIndex('credit_ledger_user_id_unique_idx').on(table.userId),
  })
);

export const creditTransactions = sqliteTable(
  'credit_transactions',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: text('type', {
      enum: [
        'purchase',
        'platform_service_fee',
        'email_delivery_fee',
        'ai_generation_fee',
        'generation_fee',
        'refund',
        'bonus',
      ],
    }).notNull(),
    amount: integer('amount').notNull(), // Positive for additions, negative for deductions
    balanceAfter: integer('balance_after').notNull(),
    referenceId: text('reference_id'), // Associated invoice_id, campaign_id, etc.
    description: text('description').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    userIdx: index('credit_transactions_user_id_idx').on(table.userId),
    userTypeIdx: index('credit_transactions_user_type_idx').on(table.userId, table.type),
    // A paid invoice credits the ledger exactly once. Other types (e.g. refunds against one
    // campaign) may legitimately repeat a reference, so the index covers purchases only.
    purchaseReferenceUniqueIdx: uniqueIndex('credit_transactions_purchase_reference_unique_idx')
      .on(table.referenceId, table.type)
      .where(sql`${table.type} = 'purchase'`),
  })
);

export const lightningInvoices = sqliteTable(
  'lightning_invoices',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    paymentRequest: text('payment_request').notNull(), // BOLT-11 string
    paymentHash: text('payment_hash', { length: 64 }).notNull(),
    amountSats: integer('amount_sats').notNull(),
    creditsAwarded: integer('credits_awarded').notNull(),
    status: text('status', {
      enum: ['pending', 'paid', 'expired'],
    })
      .default('pending')
      .notNull(),
    expiresAt: integer('expires_at').notNull(),
    paidAt: integer('paid_at'),
    nwcPreimage: text('nwc_preimage'),
    verifyUrl: text('verify_url'), // LUD-21 settlement verification endpoint
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({
    paymentHashUniqueIdx: uniqueIndex('lightning_invoices_payment_hash_unique_idx').on(
      table.paymentHash
    ),
    userIdx: index('lightning_invoices_user_id_idx').on(table.userId),
    statusIdx: index('lightning_invoices_status_idx').on(table.status),
  })
);
