import { relations } from 'drizzle-orm';
import { users, nostrProfiles, nwcConfigs, providerKeys } from './users';
import { contacts, tags, contactTags, unsubscribes, subscriptionConfirmations } from './audience';
import {
  templates,
  newsletters,
  campaigns,
  campaignBatches,
  campaignRecipients,
} from './newsletters';
import { creditLedger, creditTransactions, lightningInvoices } from './billing';
import { webhooks, webhookDeliveries } from './webhooks';

export const usersRelations = relations(users, ({ one, many }) => ({
  profile: one(nostrProfiles, {
    fields: [users.id],
    references: [nostrProfiles.userId],
  }),
  nwcConfig: one(nwcConfigs, {
    fields: [users.id],
    references: [nwcConfigs.userId],
  }),
  providerKeys: many(providerKeys),
  contacts: many(contacts),
  tags: many(tags),
  unsubscribes: many(unsubscribes),
  subscriptionConfirmations: many(subscriptionConfirmations),
  templates: many(templates),
  newsletters: many(newsletters),
  campaigns: many(campaigns),
  creditLedger: one(creditLedger, {
    fields: [users.id],
    references: [creditLedger.userId],
  }),
  creditTransactions: many(creditTransactions),
  lightningInvoices: many(lightningInvoices),
  webhooks: many(webhooks),
  webhookDeliveries: many(webhookDeliveries),
}));

export const nostrProfilesRelations = relations(nostrProfiles, ({ one }) => ({
  user: one(users, {
    fields: [nostrProfiles.userId],
    references: [users.id],
  }),
}));

export const nwcConfigsRelations = relations(nwcConfigs, ({ one }) => ({
  user: one(users, {
    fields: [nwcConfigs.userId],
    references: [users.id],
  }),
}));

export const providerKeysRelations = relations(providerKeys, ({ one, many }) => ({
  user: one(users, {
    fields: [providerKeys.userId],
    references: [users.id],
  }),
  campaigns: many(campaigns),
}));

export const contactsRelations = relations(contacts, ({ one, many }) => ({
  user: one(users, {
    fields: [contacts.userId],
    references: [users.id],
  }),
  contactTags: many(contactTags),
  unsubscribes: many(unsubscribes),
  subscriptionConfirmations: many(subscriptionConfirmations),
  campaignRecipients: many(campaignRecipients),
}));

export const subscriptionConfirmationsRelations = relations(
  subscriptionConfirmations,
  ({ one }) => ({
    user: one(users, {
      fields: [subscriptionConfirmations.userId],
      references: [users.id],
    }),
    contact: one(contacts, {
      fields: [subscriptionConfirmations.contactId],
      references: [contacts.id],
    }),
  })
);

export const tagsRelations = relations(tags, ({ one, many }) => ({
  user: one(users, {
    fields: [tags.userId],
    references: [users.id],
  }),
  contactTags: many(contactTags),
}));

export const contactTagsRelations = relations(contactTags, ({ one }) => ({
  contact: one(contacts, {
    fields: [contactTags.contactId],
    references: [contacts.id],
  }),
  tag: one(tags, {
    fields: [contactTags.tagId],
    references: [tags.id],
  }),
}));

export const unsubscribesRelations = relations(unsubscribes, ({ one }) => ({
  user: one(users, {
    fields: [unsubscribes.userId],
    references: [users.id],
  }),
  contact: one(contacts, {
    fields: [unsubscribes.contactId],
    references: [contacts.id],
  }),
}));

export const templatesRelations = relations(templates, ({ one, many }) => ({
  user: one(users, {
    fields: [templates.userId],
    references: [users.id],
  }),
  campaigns: many(campaigns),
}));

export const newslettersRelations = relations(newsletters, ({ one, many }) => ({
  user: one(users, {
    fields: [newsletters.userId],
    references: [users.id],
  }),
  campaigns: many(campaigns),
}));

export const campaignsRelations = relations(campaigns, ({ one, many }) => ({
  user: one(users, {
    fields: [campaigns.userId],
    references: [users.id],
  }),
  newsletter: one(newsletters, {
    fields: [campaigns.newsletterId],
    references: [newsletters.id],
  }),
  template: one(templates, {
    fields: [campaigns.templateId],
    references: [templates.id],
  }),
  providerKey: one(providerKeys, {
    fields: [campaigns.providerKeyId],
    references: [providerKeys.id],
  }),
  batches: many(campaignBatches),
  recipients: many(campaignRecipients),
}));

export const campaignBatchesRelations = relations(campaignBatches, ({ one, many }) => ({
  campaign: one(campaigns, {
    fields: [campaignBatches.campaignId],
    references: [campaigns.id],
  }),
  recipients: many(campaignRecipients),
}));

export const campaignRecipientsRelations = relations(campaignRecipients, ({ one }) => ({
  campaign: one(campaigns, {
    fields: [campaignRecipients.campaignId],
    references: [campaigns.id],
  }),
  batch: one(campaignBatches, {
    fields: [campaignRecipients.batchId],
    references: [campaignBatches.id],
  }),
  contact: one(contacts, {
    fields: [campaignRecipients.contactId],
    references: [contacts.id],
  }),
}));

export const creditLedgerRelations = relations(creditLedger, ({ one }) => ({
  user: one(users, {
    fields: [creditLedger.userId],
    references: [users.id],
  }),
}));

export const creditTransactionsRelations = relations(creditTransactions, ({ one }) => ({
  user: one(users, {
    fields: [creditTransactions.userId],
    references: [users.id],
  }),
}));

export const lightningInvoicesRelations = relations(lightningInvoices, ({ one }) => ({
  user: one(users, {
    fields: [lightningInvoices.userId],
    references: [users.id],
  }),
}));

export const webhooksRelations = relations(webhooks, ({ one, many }) => ({
  user: one(users, {
    fields: [webhooks.userId],
    references: [users.id],
  }),
  deliveries: many(webhookDeliveries),
}));

export const webhookDeliveriesRelations = relations(webhookDeliveries, ({ one }) => ({
  webhook: one(webhooks, {
    fields: [webhookDeliveries.webhookId],
    references: [webhooks.id],
  }),
  user: one(users, {
    fields: [webhookDeliveries.userId],
    references: [users.id],
  }),
}));
