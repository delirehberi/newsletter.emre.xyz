import { and, contacts, eq, exists, gt, inArray, lte, subscriptionPayments, subscriptionTiers, type Database } from '@nostr-newsletter/db';

export const MAX_CAMPAIGN_TIER_FILTERS = 20;

interface PaidAudience {
  userId: string;
  tierIds: string[];
  now: number;
}

/** Correlates the verified payment to the current contact, including its currently linked payer key. */
export function activePaidSubscription(db: Database, audience: PaidAudience) {
  return exists(db.select({ receiptId: subscriptionPayments.receiptId })
    .from(subscriptionPayments)
    .innerJoin(subscriptionTiers, eq(subscriptionPayments.tierId, subscriptionTiers.id))
    .where(and(
      eq(subscriptionPayments.contactId, contacts.id),
      eq(subscriptionPayments.payerPubkey, contacts.nostrPubkey),
      eq(subscriptionTiers.userId, audience.userId),
      lte(subscriptionPayments.paidAt, audience.now),
      gt(subscriptionPayments.expiresAt, audience.now),
      audience.tierIds.length ? inArray(subscriptionTiers.id, audience.tierIds) : undefined,
    )));
}
