import { verifyZapReceipt } from '../nostr/parsers/zaps';

export const MAX_SUBSCRIPTION_TIER_PRICE_SATS = 100_000_000;
export const MAX_SUBSCRIPTION_TIER_DURATION_DAYS = 365;
export const MAX_SUBSCRIPTION_TIER_NAME_LENGTH = 100;
export const MAX_ZAP_RECEIPT_BYTES = 32_768;

const SECONDS_PER_DAY = 86_400;

export interface SubscriptionTierTerms {
  name: string;
  priceSats: number;
  durationDays: number;
}

export interface SubscriptionZapExpectation {
  authorPubkey: string;
  receiptSignerPubkey: string;
  subscriberPubkey: string;
  tier: Pick<SubscriptionTierTerms, 'priceSats' | 'durationDays'>;
  now: number;
}

type SubscriptionZapResult =
  | { ok: false; error: string }
  | { ok: true; receiptId: string; paymentHash: string; amountSats: number; paidAt: number; expiresAt: number };

/** A qualifying payment grants one term measured from the settlement time in the signed receipt. */
export function verifySubscriptionZap(receipt: unknown, expected: SubscriptionZapExpectation): SubscriptionZapResult {
  const zap = verifyZapReceipt(receipt, expected);
  if (!zap) return { ok: false, error: 'Unable to verify the NIP-57 zap receipt' };
  if (zap.senderPubkey !== expected.subscriberPubkey) {
    return { ok: false, error: 'The zap payer does not match the subscriber’s Nostr pubkey' };
  }
  if (zap.amountSats < expected.tier.priceSats) {
    return { ok: false, error: 'The zap invoice amount is below the tier price' };
  }

  const expiresAt = zap.createdAt + expected.tier.durationDays * SECONDS_PER_DAY;
  if (zap.createdAt > expected.now || expiresAt <= expected.now) {
    return { ok: false, error: 'The zap receipt does not cover a current subscription period' };
  }
  return {
    ok: true,
    receiptId: zap.id,
    paymentHash: zap.paymentHash,
    amountSats: zap.amountSats,
    paidAt: zap.createdAt,
    expiresAt,
  };
}
