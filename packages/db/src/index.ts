import { drizzle, type DrizzleD1Database } from 'drizzle-orm/d1';
import * as schema from './schema/index';

export * from './schema/index';
export { schema };
export * from 'drizzle-orm';

export type Database = DrizzleD1Database<typeof schema>;

export function createDb(d1: D1Database): Database {
  return drizzle(d1, { schema });
}

// Inferred entity types
export type User = typeof schema.users.$inferSelect;
export type NewUser = typeof schema.users.$inferInsert;

export type NostrProfile = typeof schema.nostrProfiles.$inferSelect;
export type NewNostrProfile = typeof schema.nostrProfiles.$inferInsert;

export type NwcConfig = typeof schema.nwcConfigs.$inferSelect;
export type NewNwcConfig = typeof schema.nwcConfigs.$inferInsert;

export type ProviderKey = typeof schema.providerKeys.$inferSelect;
export type NewProviderKey = typeof schema.providerKeys.$inferInsert;

export type AiProviderConfig = typeof schema.aiProviderConfigs.$inferSelect;
export type NewAiProviderConfig = typeof schema.aiProviderConfigs.$inferInsert;

export type Contact = typeof schema.contacts.$inferSelect;
export type NewContact = typeof schema.contacts.$inferInsert;

export type Tag = typeof schema.tags.$inferSelect;
export type NewTag = typeof schema.tags.$inferInsert;

export type ContactTag = typeof schema.contactTags.$inferSelect;
export type NewContactTag = typeof schema.contactTags.$inferInsert;

export type Unsubscribe = typeof schema.unsubscribes.$inferSelect;
export type NewUnsubscribe = typeof schema.unsubscribes.$inferInsert;

export type SubscriptionConfirmation = typeof schema.subscriptionConfirmations.$inferSelect;
export type NewSubscriptionConfirmation = typeof schema.subscriptionConfirmations.$inferInsert;

export type Template = typeof schema.templates.$inferSelect;
export type NewTemplate = typeof schema.templates.$inferInsert;

export type Newsletter = typeof schema.newsletters.$inferSelect;
export type NewNewsletter = typeof schema.newsletters.$inferInsert;

export type Campaign = typeof schema.campaigns.$inferSelect;
export type NewCampaign = typeof schema.campaigns.$inferInsert;

export type CampaignBatch = typeof schema.campaignBatches.$inferSelect;
export type NewCampaignBatch = typeof schema.campaignBatches.$inferInsert;

export type CampaignRecipient = typeof schema.campaignRecipients.$inferSelect;
export type NewCampaignRecipient = typeof schema.campaignRecipients.$inferInsert;

export type CreditLedger = typeof schema.creditLedger.$inferSelect;
export type NewCreditLedger = typeof schema.creditLedger.$inferInsert;

export type CreditTransaction = typeof schema.creditTransactions.$inferSelect;
export type NewCreditTransaction = typeof schema.creditTransactions.$inferInsert;

export type LightningInvoice = typeof schema.lightningInvoices.$inferSelect;
export type NewLightningInvoice = typeof schema.lightningInvoices.$inferInsert;

export type Webhook = typeof schema.webhooks.$inferSelect;
export type NewWebhook = typeof schema.webhooks.$inferInsert;

export type WebhookDelivery = typeof schema.webhookDeliveries.$inferSelect;
export type NewWebhookDelivery = typeof schema.webhookDeliveries.$inferInsert;

export type RateLimit = typeof schema.rateLimits.$inferSelect;
export type Nip98Replay = typeof schema.nip98Replays.$inferSelect;
export type StarterCreditGrant = typeof schema.starterCreditGrants.$inferSelect;
