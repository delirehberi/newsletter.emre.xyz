import { index, integer, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';
import { contacts } from './audience';
import { users } from './users';

export const subscriptionTiers = sqliteTable(
  'subscription_tiers',
  {
    id: text('id').primaryKey(),
    userId: text('user_id').notNull().references(() => users.id, { onDelete: 'cascade' }),
    name: text('name').notNull(),
    priceSats: integer('price_sats').notNull(),
    durationDays: integer('duration_days').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => ({ byCreator: uniqueIndex('subscription_tiers_user_name_idx').on(table.userId, table.name) })
);

export const subscriptionPayments = sqliteTable(
  'subscription_payments',
  {
    receiptId: text('receipt_id').primaryKey(),
    paymentHash: text('payment_hash').notNull(),
    tierId: text('tier_id').notNull().references(() => subscriptionTiers.id, { onDelete: 'cascade' }),
    // Keep replay protection when a creator removes a contact and subsequently adds it again.
    contactId: text('contact_id').references(() => contacts.id, { onDelete: 'set null' }),
    payerPubkey: text('payer_pubkey').notNull(),
    amountSats: integer('amount_sats').notNull(),
    paidAt: integer('paid_at').notNull(),
    expiresAt: integer('expires_at').notNull(),
  },
  (table) => ({
    paymentHash: uniqueIndex('subscription_payments_hash_idx').on(table.paymentHash),
    activeByContact: index('subscription_payments_contact_expiry_idx').on(table.contactId, table.expiresAt),
    byTier: index('subscription_payments_tier_idx').on(table.tierId),
  })
);
