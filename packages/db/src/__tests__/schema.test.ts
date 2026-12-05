import { describe, it, expect } from 'vitest';
import {
  users,
  nostrProfiles,
  nwcConfigs,
  providerKeys,
  contacts,
  tags,
  contactTags,
  unsubscribes,
  subscriptionConfirmations,
  templates,
  newsletters,
  campaigns,
  campaignBatches,
  campaignRecipients,
  creditLedger,
  creditTransactions,
  lightningInvoices,
  webhooks,
  webhookDeliveries,
} from '../schema/index';

describe('D1 Database Schemas', () => {
  it('should define users and auth tables with expected columns', () => {
    expect(users).toBeDefined();
    expect(users.id).toBeDefined();
    expect(users.pubkey).toBeDefined();
    expect(users.npub).toBeDefined();
    expect(users.role).toBeDefined();
    expect(users.allowedOrigins).toBeDefined();

    expect(nostrProfiles.userId).toBeDefined();
    expect(nostrProfiles.lud16).toBeDefined();

    expect(nwcConfigs.userId).toBeDefined();
    expect(nwcConfigs.encryptedSecret).toBeDefined();

    expect(providerKeys.provider).toBeDefined();
    expect(providerKeys.fromEmail).toBeDefined();
    expect(providerKeys.fromName).toBeDefined();
    expect(providerKeys.replyTo).toBeDefined();
    expect(providerKeys.encryptedConfig).toBeDefined();
  });

  it('should define audience tables with expected columns', () => {
    expect(contacts.email).toBeDefined();
    expect(contacts.timezone).toBeDefined();
    expect(contacts.status).toBeDefined();

    expect(tags.name).toBeDefined();
    expect(contactTags.contactId).toBeDefined();
    expect(contactTags.tagId).toBeDefined();

    expect(unsubscribes.email).toBeDefined();

    expect(subscriptionConfirmations.token).toBeDefined();
    expect(subscriptionConfirmations.userId).toBeDefined();
    expect(subscriptionConfirmations.contactId).toBeDefined();
    expect(subscriptionConfirmations.expiresAt).toBeDefined();
  });

  it('should define newsletter and campaign tables', () => {
    expect(templates.slug).toBeDefined();
    expect(templates.htmlLayout).toBeDefined();

    expect(newsletters.modelTier).toBeDefined();
    expect(newsletters.structuredContent).toBeDefined();

    expect(campaigns.targetSendWindowHour).toBeDefined();
    expect(campaigns.scheduledDate).toBeDefined();

    expect(campaignBatches.timezone).toBeDefined();
    expect(campaignBatches.targetDispatchTimeUtc).toBeDefined();

    expect(campaignRecipients.status).toBeDefined();
  });

  it('should define billing and webhook tables', () => {
    expect(creditLedger.balanceCredits).toBeDefined();
    expect(creditTransactions.amount).toBeDefined();
    expect(lightningInvoices.paymentHash).toBeDefined();

    expect(webhooks.secret).toBeDefined();
    expect(webhooks.events).toBeDefined();
    expect(webhookDeliveries.deliveryId).toBeDefined();
    expect(webhookDeliveries.attempt).toBeDefined();
  });
});
