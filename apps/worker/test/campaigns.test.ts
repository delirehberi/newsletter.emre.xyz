import { describe, it, expect } from 'vitest';
import { resolveBuiltinSenderAddress } from '@nostr-newsletter/core';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  seedContact,
  seedNewsletter,
  seedTag,
  seedUnsubscribe,
  seedTemplate,
  seedUser,
  balanceOf,
  rows,
} from './helpers/sqlite-d1';

const PLATFORM_DOMAIN = 'mail.example.com';

function harness(balanceCredits = 1000) {
  const h = createRouteHarness({ balanceCredits, env: { PLATFORM_EMAIL_DOMAIN: PLATFORM_DOMAIN } });
  seedNewsletter(h.d1, h.userId);
  seedTemplate(h.d1);
  return h;
}

async function post(h: ReturnType<typeof harness>, path: string, body: unknown) {
  const res = await worker.fetch(signedJsonRequest(path, 'POST', h.secretKey, body), h.env, {} as any);
  return { res, json: (await res.json()) as any };
}

function recipientEmails(h: ReturnType<typeof harness>) {
  return rows<{ email: string }>(h.d1, 'SELECT email FROM campaign_recipients ORDER BY email').map((r) => r.email);
}

describe('Campaign targeting: tag filters (T11)', () => {
  it('a campaign for a tag no contact carries returns 400 and creates no campaign', async () => {
    const h = harness();
    seedContact(h.d1, h.userId, { email: 'a@example.com' });
    seedContact(h.d1, h.userId, { email: 'b@example.com' });
    seedTag(h.d1, h.userId, 'tag_vip');

    const { res, json } = await post(h, '/api/campaigns', {
      newsletterId: 'nl_1',
      name: 'VIP only',
      includedTagIds: ['tag_vip'],
    });

    expect(res.status).toBe(400);
    expect(json.error).toBe('No contacts match the selected tags');
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(0);
    expect(balanceOf(h.d1, h.userId)).toBe(1000);
  });

  it('targets only contacts carrying the included tag and not the excluded one', async () => {
    const h = harness();
    const a = seedContact(h.d1, h.userId, { email: 'a@example.com' });
    const b = seedContact(h.d1, h.userId, { email: 'b@example.com' });
    seedContact(h.d1, h.userId, { email: 'c@example.com' });
    seedTag(h.d1, h.userId, 'tag_vip', [a.id, b.id]);
    seedTag(h.d1, h.userId, 'tag_paused', [b.id]);

    const { res } = await post(h, '/api/campaigns', {
      newsletterId: 'nl_1',
      name: 'VIP',
      includedTagIds: ['tag_vip'],
      excludedTagIds: ['tag_paused'],
    });

    expect(res.status).toBe(200);
    expect(recipientEmails(h)).toEqual(['a@example.com']);
  });

  it('rejects tag ids owned by another creator', async () => {
    const h = harness();
    seedContact(h.d1, h.userId);
    seedUser(h.d1, { id: 'other_user' });
    seedTag(h.d1, 'other_user', 'tag_foreign');

    for (const path of ['/api/campaigns', '/api/campaigns/estimate']) {
      const { res, json } = await post(h, path, {
        newsletterId: 'nl_1',
        name: 'x',
        includedTagIds: ['tag_foreign'],
      });
      expect(res.status).toBe(400);
      expect(json.error).toMatch(/tags were not found/);
    }
  });

  it('estimate reports zero recipients for a tag with no contacts', async () => {
    const h = harness();
    seedContact(h.d1, h.userId);
    seedTag(h.d1, h.userId, 'tag_vip');

    const { res, json } = await post(h, '/api/campaigns/estimate', { includedTagIds: ['tag_vip'] });
    expect(res.status).toBe(200);
    expect(json.data.totalEligibleSubscribers).toBe(0);
  });
});

describe('Campaign targeting: unsubscribe list (T16)', () => {
  it('never targets an email on the unsubscribe list, even if its contact row says subscribed', async () => {
    const h = harness();
    seedContact(h.d1, h.userId, { email: 'keep@example.com' });
    seedContact(h.d1, h.userId, { email: 'reimported@example.com' });
    seedUnsubscribe(h.d1, h.userId, 'reimported@example.com');

    const estimate = await post(h, '/api/campaigns/estimate', {});
    expect(estimate.json.data.totalEligibleSubscribers).toBe(1);

    const { res } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'All' });
    expect(res.status).toBe(200);
    expect(recipientEmails(h)).toEqual(['keep@example.com']);
  });
});

describe('Security: campaign credits (T7)', () => {
  it('Security: two parallel campaign creations against a balance that covers one: exactly one succeeds', async () => {
    // 1 recipient on the platform sender costs 5 (platform) + 5 (delivery) = 10 credits.
    const h = harness(15);
    seedContact(h.d1, h.userId);

    const [first, second] = await Promise.all([
      worker.fetch(signedJsonRequest('/api/campaigns', 'POST', h.secretKey, { newsletterId: 'nl_1', name: 'A' }), h.env, {} as any),
      worker.fetch(signedJsonRequest('/api/campaigns', 'POST', h.secretKey, { newsletterId: 'nl_1', name: 'B' }), h.env, {} as any),
    ]);

    expect([first.status, second.status].sort()).toEqual([200, 402]);
    expect(balanceOf(h.d1, h.userId)).toBe(5);
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(1);
    expect(rows(h.d1, 'SELECT id FROM credit_transactions')).toHaveLength(2);
  });

  it('uses the built-in sender and charges delivery credits when no provider key exists', async () => {
    const h = harness();
    seedContact(h.d1, h.userId);

    const { res, json } = await post(h, '/api/campaigns', { newsletterId: 'nl_1', name: 'Platform send' });

    expect(res.status).toBe(200);
    expect(json.data.isCustomProvider).toBe(false);
    expect(json.data.costBreakdown.emailDeliveryCredits).toBeGreaterThan(0);

    const expectedFrom = resolveBuiltinSenderAddress({
      npub: h.user.npub,
      pubkey: h.user.pubkey,
      platformDomain: PLATFORM_DOMAIN,
    });
    const [campaign] = rows<{ from_email: string; provider_key_id: string | null }>(
      h.d1,
      'SELECT from_email, provider_key_id FROM campaigns'
    );
    expect(campaign).toEqual({ from_email: expectedFrom.toLowerCase(), provider_key_id: null });
    const types = rows<{ type: string }>(h.d1, 'SELECT type FROM credit_transactions ORDER BY type').map((r) => r.type);
    expect(types).toEqual(['email_delivery_fee', 'platform_service_fee']);
    expect(balanceOf(h.d1, h.userId)).toBe(1000 - json.data.estimatedCredits);
  });
});
