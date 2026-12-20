import { describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import type { EmailJobMessage } from '../src/types';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  fakeQueueBatch, insertRow, rows, seedContact, seedNewsletter, seedTag, seedTemplate, seedUnsubscribe, seedUser,
} from './helpers/sqlite-d1';

const CAMPAIGNS = '/api/campaigns';
const OWN_TIER = 'supporters';
const OTHER_TIER = 'patrons';
const PAYER = 'a'.repeat(64);
const ONE_HOUR = 3_600;

function setup() {
  const harness = createRouteHarness({ balanceCredits: 1_000, env: { PLATFORM_EMAIL_DOMAIN: 'mail.example.com' } });
  const { d1, userId, secretKey, env } = harness;
  const now = Math.floor(Date.now() / 1_000);
  const newsletter = 'nl_1';
  seedNewsletter(d1, userId, newsletter);
  seedTemplate(d1);
  function seedTier(id: string, owner = userId) {
    insertRow(d1, 'subscription_tiers', { id, user_id: owner, name: id, price_sats: 1_000, duration_days: 30, created_at: now });
  }
  seedTier(OWN_TIER);
  seedTier(OTHER_TIER);

  function paidContact(id: string, options: { expiry?: number; tier?: string; status?: string; payer?: string } = {}) {
    const contact = seedContact(d1, userId, { id, status: options.status });
    d1.sqlite.prepare('UPDATE contacts SET nostr_pubkey = ? WHERE id = ?').run(options.payer ?? PAYER, id);
    insertRow(d1, 'subscription_payments', {
      receipt_id: `receipt_${id}`, payment_hash: `invoice_${id}`, contact_id: id, tier_id: options.tier ?? OWN_TIER,
      payer_pubkey: PAYER, amount_sats: 1_000, paid_at: now - ONE_HOUR, expires_at: options.expiry ?? now + ONE_HOUR,
    });
    return contact;
  }

  const waitUntil = vi.fn<(work: Promise<unknown>) => void>();
  const post = (path: string, body: object) => worker.fetch(
    signedJsonRequest(path, 'POST', secretKey, { newsletterId: newsletter, ...body }),
    env, { waitUntil, passThroughOnException: vi.fn(), props: {} },
  );
  return { ...harness, now, paidContact, seedTier, post, waitUntil };
}

async function estimate(harness: ReturnType<typeof setup>, filter: object) {
  const response = await harness.post(`${CAMPAIGNS}/estimate`, filter);
  expect(response.status).toBe(200);
  const { data } = await response.json<{ data: { totalEligibleSubscribers: number } }>();
  return data.totalEligibleSubscribers;
}

describe('Security: campaigns with paid audiences', () => {
  it('intersects verified active tiers with the subscription status, unsubscribes and tag filters', async () => {
    const h = setup();
    const active = h.paidContact('active');
    h.paidContact('other_tier', { tier: OTHER_TIER });
    const excluded = h.paidContact('excluded');
    const unsubscribed = h.paidContact('unsubscribed');
    seedUnsubscribe(h.d1, h.userId, unsubscribed.email);
    h.paidContact('expired', { expiry: h.now });
    h.paidContact('pending', { status: 'pending' });
    h.paidContact('identity_changed', { payer: 'b'.repeat(64) });
    const free = seedContact(h.d1, h.userId);
    seedTag(h.d1, h.userId, 'readers', [active.id, excluded.id, free.id]);
    seedTag(h.d1, h.userId, 'blocked', [excluded.id]);

    expect(await estimate(h, { paidTierIds: [] })).toBe(3);
    expect(await estimate(h, { paidTierIds: [OWN_TIER, OTHER_TIER] })).toBe(3);
    expect(await estimate(h, {})).toBe(6);
    const selection = { paidTierIds: [OWN_TIER], includedTagIds: ['readers'], excludedTagIds: ['blocked'] };
    expect(await estimate(h, selection)).toBe(1);

    const created = await h.post(CAMPAIGNS, { name: 'Premium issue', ...selection });
    expect(created.status).toBe(200);
    const { data } = await created.json<{ data: { campaign: { id: string; paidTierIds: string[] } } }>();
    expect(data.campaign.paidTierIds).toEqual([OWN_TIER]);
    expect(rows(h.d1, 'SELECT contact_id FROM campaign_recipients WHERE campaign_id = ?', data.campaign.id))
      .toEqual([{ contact_id: active.id }]);
  });

  it('rejects invalid and foreign tier selections and excludes foreign grants from all-paid audiences', async () => {
    const h = setup();
    const other = seedUser(h.d1, { id: 'other_creator' });
    h.seedTier('foreign', other.id);
    h.paidContact('foreign_grant', { tier: 'foreign' });
    expect(await estimate(h, { paidTierIds: [] })).toBe(0);
    for (const invalid of [null, 'supporters', ['foreign']]) {
      expect((await h.post(`${CAMPAIGNS}/estimate`, { paidTierIds: invalid })).status).toBe(400);
      expect((await h.post(CAMPAIGNS, { name: 'Premium issue', paidTierIds: invalid })).status).toBe(400);
    }
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toEqual([]);
  });

  it('skips a recipient whose grant expires after the premium email was queued', async () => {
    const h = setup();
    const expires = h.paidContact('expires');
    h.paidContact('still_active');
    const res = await h.post(CAMPAIGNS, { name: 'Premium issue', paidTierIds: [OWN_TIER], dispatchMode: 'immediate' });
    expect(res.status).toBe(200);
    expect(h.waitUntil).toHaveBeenCalledOnce();
    await h.waitUntil.mock.calls[0]?.[0];
    expect(h.env.EMAIL_QUEUE.sendBatch).toHaveBeenCalledOnce();
    h.d1.sqlite.prepare('UPDATE subscription_payments SET expires_at = ? WHERE contact_id = ?').run(h.now, expires.id);

    const sentJobs = h.env.EMAIL_QUEUE.sendBatch.mock.calls[0][0] as Array<{ body: EmailJobMessage }>;
    const batch = fakeQueueBatch('nostr-newsletter-email-queue', sentJobs.map(({ body }) => body));
    await processEmailQueueBatch(batch, h.db, h.env);
    expect(h.env.EMAIL.send).toHaveBeenCalledOnce();
    expect(rows(h.d1, 'SELECT contact_id, status FROM campaign_recipients ORDER BY contact_id')).toEqual([
      { contact_id: expires.id, status: 'skipped' }, { contact_id: 'still_active', status: 'sent' },
    ]);
  });
});
