import type { SubscriptionTierTerms } from '@nostr-newsletter/core';
import type { NostrNewsletterClient } from './api';

const TIERS_PATH = '/api/subscriptions/tiers';

export interface SubscriptionTier extends SubscriptionTierTerms {
  id: string;
}

export async function listSubscriptionTiers(client: NostrNewsletterClient, signal: AbortSignal) {
  const response = await client.request<SubscriptionTier[]>(TIERS_PATH, { auth: true, signal });
  if (!response.success || !response.data) throw new Error(response.error || 'Could not load paid tiers');
  return response.data;
}

export async function createSubscriptionTier(client: NostrNewsletterClient, terms: SubscriptionTierTerms) {
  const response = await client.request<SubscriptionTier>(TIERS_PATH, { method: 'POST', auth: true, body: terms });
  if (!response.success || !response.data) throw new Error(response.error || 'Could not create the paid tier');
  return response.data;
}

export async function recordSubscriptionZap(
  client: NostrNewsletterClient, tierId: string, payment: { contactId: string; receipt: unknown },
) {
  const response = await client.request<{ expiresAt: number }>(`${TIERS_PATH}/${encodeURIComponent(tierId)}/receipts`, {
    method: 'POST', auth: true, body: payment,
  });
  if (!response.success || !response.data) throw new Error(response.error || 'Could not record the zap receipt');
  return response.data;
}
