import { Hono, type Context } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import { and, asc, contacts, eq, nostrProfiles, subscriptionPayments, subscriptionTiers } from '@nostr-newsletter/db';
import {
  fetchLnurlPayParams,
  MAX_SUBSCRIPTION_TIER_DURATION_DAYS,
  MAX_SUBSCRIPTION_TIER_NAME_LENGTH,
  MAX_SUBSCRIPTION_TIER_PRICE_SATS,
  MAX_ZAP_RECEIPT_BYTES,
  validateWebhookUrl,
  verifySubscriptionZap,
  type SubscriptionTierTerms,
} from '@nostr-newsletter/core';
import { nip98AuthMiddleware } from '../middleware/auth';
import type { ApiResponse, Bindings, Variables } from '../types';

type Env = { Bindings: Bindings; Variables: Variables };
const MS_PER_SECOND = 1_000;
const LNURL_TIMEOUT_MS = 5_000;
const HEX_PUBKEY = /^[0-9a-f]{64}$/;

export const subscriptionsRouter = new Hono<Env>();

function fail(c: Context<Env>, error: string, status: 400 | 404 | 409 | 413 | 422 | 502) {
  return c.json<ApiResponse>({ success: false, error, timestamp: Date.now() }, status);
}

subscriptionsRouter.use('*', bodyLimit({
  maxSize: MAX_ZAP_RECEIPT_BYTES,
  onError: (c) => fail(c, 'Subscription request is too large', 413),
}), nip98AuthMiddleware);

function readTierTerms(body: Partial<Record<keyof SubscriptionTierTerms, unknown>> | null): SubscriptionTierTerms | null {
  const name = typeof body?.name === 'string' ? body.name.trim() : '';
  const { priceSats, durationDays } = body ?? {};
  if (!name || name.length > MAX_SUBSCRIPTION_TIER_NAME_LENGTH) return null;
  if (typeof priceSats !== 'number' || !Number.isInteger(priceSats) ||
      priceSats < 1 || priceSats > MAX_SUBSCRIPTION_TIER_PRICE_SATS) return null;
  if (typeof durationDays !== 'number' || !Number.isInteger(durationDays) ||
      durationDays < 1 || durationDays > MAX_SUBSCRIPTION_TIER_DURATION_DAYS) return null;
  return { name, priceSats, durationDays };
}

subscriptionsRouter.get('/tiers', async (c) => {
  const user = c.get('user')!;
  const data = await c.get('db').select().from(subscriptionTiers)
    .where(eq(subscriptionTiers.userId, user.id)).orderBy(asc(subscriptionTiers.name));
  return c.json<ApiResponse>({ success: true, data, timestamp: Date.now() });
});

subscriptionsRouter.post('/tiers', async (c) => {
  const body = await c.req.json<Partial<Record<keyof SubscriptionTierTerms, unknown>> | null>().catch(() => null);
  const terms = readTierTerms(body);
  if (!terms) return fail(c,
    `Enter a tier name of up to ${MAX_SUBSCRIPTION_TIER_NAME_LENGTH} characters, a whole price of 1 to ${MAX_SUBSCRIPTION_TIER_PRICE_SATS} sats, and a term of 1 to ${MAX_SUBSCRIPTION_TIER_DURATION_DAYS} days`,
    400);
  const [tier] = await c.get('db').insert(subscriptionTiers).values({
    ...terms,
    id: crypto.randomUUID(),
    userId: c.get('user')!.id,
    createdAt: Math.floor(Date.now() / MS_PER_SECOND),
  }).onConflictDoNothing().returning();
  if (!tier) return fail(c, 'A tier with this name already exists', 409);
  return c.json<ApiResponse>({ success: true, data: tier, timestamp: Date.now() }, 201);
});

const fetchLnurlMetadata: typeof fetch = async (input, init) => {
  if (typeof input !== 'string' || !validateWebhookUrl(input).allowed) {
    throw new Error('The creator’s LNURL endpoint must use a public HTTPS address');
  }
  return fetch(input, { ...init, redirect: 'error', signal: AbortSignal.timeout(LNURL_TIMEOUT_MS) });
};

subscriptionsRouter.post('/tiers/:tierId/receipts', async (c) => {
  const body = await c.req.json<{ contactId?: unknown; receipt?: unknown } | null>().catch(() => null);
  if (typeof body?.contactId !== 'string' || !body.contactId.trim() || !body.receipt) {
    return fail(c, 'A subscriber contact and NIP-57 zap receipt are required', 400);
  }

  const user = c.get('user')!;
  const db = c.get('db');
  const [tier, contact, profile] = await Promise.all([
    db.query.subscriptionTiers.findFirst({ where: and(
      eq(subscriptionTiers.id, c.req.param('tierId')), eq(subscriptionTiers.userId, user.id)) }),
    db.query.contacts.findFirst({ where: and(eq(contacts.id, body.contactId), eq(contacts.userId, user.id)) }),
    db.query.nostrProfiles.findFirst({ where: and(eq(nostrProfiles.userId, user.id), eq(nostrProfiles.pubkey, user.pubkey)) }),
  ]);
  if (!tier || !contact) return fail(c, 'Tier or subscriber contact was not found', 404);
  if (!contact.nostrPubkey || !HEX_PUBKEY.test(contact.nostrPubkey) || contact.status !== 'subscribed') {
    return fail(c, 'Link a Nostr pubkey to an active subscriber before recording a payment', 422);
  }
  if (!profile?.lud16) return fail(c, 'Sync a Nostr profile with a Lightning address before recording payments', 422);

  const lnurl = await fetchLnurlPayParams(profile.lud16, fetchLnurlMetadata).catch(() => null);
  const receiptSignerPubkey = lnurl?.nostrPubkey?.toLowerCase();
  if (!receiptSignerPubkey || !HEX_PUBKEY.test(receiptSignerPubkey)) {
    return fail(c, 'The creator’s Lightning address did not provide a usable zap receipt signing key', 502);
  }

  const verified = verifySubscriptionZap(body.receipt, {
    authorPubkey: user.pubkey, receiptSignerPubkey, subscriberPubkey: contact.nostrPubkey,
    tier, now: Math.floor(Date.now() / MS_PER_SECOND),
  });
  if (!verified.ok) return fail(c, verified.error, 422);

  const [payment] = await db.insert(subscriptionPayments).values({
    receiptId: verified.receiptId,
    paymentHash: verified.paymentHash,
    contactId: contact.id,
    tierId: tier.id,
    payerPubkey: contact.nostrPubkey,
    amountSats: verified.amountSats,
    paidAt: verified.paidAt,
    expiresAt: verified.expiresAt,
  }).onConflictDoNothing().returning();
  if (!payment) return fail(c, 'This zap receipt or invoice has already been recorded', 409);
  return c.json<ApiResponse>({ success: true, data: payment, timestamp: Date.now() }, 201);
});
