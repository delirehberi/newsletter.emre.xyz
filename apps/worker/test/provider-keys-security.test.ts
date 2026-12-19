import { afterEach, describe, expect, it, vi } from 'vitest';
import worker from '../src/index';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import { encryptWithAppSecret } from '../src/middleware/encryption';
import type { EmailJobMessage } from '../src/types';
import { TEST_APP_SECRET, createTestEnv, signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  balanceOf,
  createSqliteTestDb,
  fakeQueueBatch,
  insertRow,
  rows,
  seedBatch,
  seedCampaign,
  seedContact,
  seedNewsletter,
  seedRecipient,
  seedTemplate,
  seedUser,
  type SqliteD1,
} from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;
const PLATFORM_DOMAIN = 'mail.example.com';
const EMAIL_QUEUE = 'nostr-newsletter-email-queue';
const CREATED_AT = 1700000000;
const STARTING_BALANCE = 1000;

afterEach(() => {
  vi.unstubAllGlobals();
});

async function seedProviderKey(
  d1: SqliteD1,
  userId: string,
  values: { id?: string; provider: string; verified: boolean; fromEmail?: string; isDefault?: boolean }
) {
  const { encryptedPayload, iv, authTag } = await encryptWithAppSecret(JSON.stringify({ apiKey: 're_test' }), TEST_APP_SECRET);
  const id = values.id ?? 'key_1';
  insertRow(d1, 'provider_keys', {
    id,
    user_id: userId,
    provider: values.provider,
    from_email: values.fromEmail ?? 'news@creator.example',
    encrypted_config: encryptedPayload,
    iv,
    auth_tag: authTag,
    is_default: values.isDefault === false ? 0 : 1,
    verified: values.verified ? 1 : 0,
    created_at: CREATED_AT,
    updated_at: CREATED_AT,
  });
  return id;
}

function harness() {
  const h = createRouteHarness({ balanceCredits: STARTING_BALANCE, env: { PLATFORM_EMAIL_DOMAIN: PLATFORM_DOMAIN } });
  seedNewsletter(h.d1, h.userId);
  seedTemplate(h.d1);
  seedContact(h.d1, h.userId, { email: 'reader@example.com' });
  return h;
}

function providerRows(d1: SqliteD1) {
  return rows<{ provider: string; from_email: string | null; verified: number }>(
    d1,
    'SELECT provider, from_email, verified FROM provider_keys'
  );
}

describe('Security: provider keys cannot borrow the platform sender (NOS-24)', () => {
  it.each(['cloudflare_email', 'custom', 'sendgrid', 42])(
    'Security: POST /api/providers rejects provider %j and stores nothing',
    async (provider) => {
      const h = harness();
      const res = await worker.fetch(
        signedJsonRequest('/api/providers', 'POST', h.secretKey, {
          provider,
          config: {},
          fromEmail: 'ceo@bank.example',
        }),
        h.env,
        ctx
      );

      expect(res.status).toBe(400);
      expect(providerRows(h.d1)).toEqual([]);
    }
  );

  it('Security: POST /api/providers stores an allow-listed provider unverified', async () => {
    const h = harness();
    const res = await worker.fetch(
      signedJsonRequest('/api/providers', 'POST', h.secretKey, {
        provider: 'resend',
        config: { apiKey: 're_live' },
        fromEmail: 'news@creator.example',
      }),
      h.env,
      ctx
    );

    expect(res.status).toBe(200);
    expect(providerRows(h.d1)).toEqual([{ provider: 'resend', from_email: 'news@creator.example', verified: 0 }]);
  });

  it('Security: PUT and verify refuse a legacy cloudflare_email key instead of marking it verified', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'cloudflare_email', verified: false });

    const put = await worker.fetch(
      signedJsonRequest('/api/providers/key_1', 'PUT', h.secretKey, { fromEmail: 'ceo@bank.example' }),
      h.env,
      ctx
    );
    const verify = await worker.fetch(signedJsonRequest('/api/providers/key_1/verify', 'POST', h.secretKey, {}), h.env, ctx);

    expect(put.status).toBe(400);
    expect(verify.status).toBe(400);
    expect(providerRows(h.d1)).toEqual([{ provider: 'cloudflare_email', from_email: 'news@creator.example', verified: 0 }]);
  });

  it('Security: PUT cannot switch a key to a non-allow-listed provider', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'resend', verified: true });

    const res = await worker.fetch(
      signedJsonRequest('/api/providers/key_1', 'PUT', h.secretKey, { provider: 'cloudflare_email' }),
      h.env,
      ctx
    );

    expect(res.status).toBe(400);
    expect(providerRows(h.d1)).toEqual([{ provider: 'resend', from_email: 'news@creator.example', verified: 1 }]);
  });

  it('Security: changing the From address resets verification, keeping the same address does not', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'resend', verified: true });

    const same = await worker.fetch(
      signedJsonRequest('/api/providers/key_1', 'PUT', h.secretKey, { fromEmail: 'News@Creator.example', fromName: 'News' }),
      h.env,
      ctx
    );
    expect(same.status).toBe(200);
    expect(providerRows(h.d1)).toEqual([{ provider: 'resend', from_email: 'news@creator.example', verified: 1 }]);

    const changed = await worker.fetch(
      signedJsonRequest('/api/providers/key_1', 'PUT', h.secretKey, { fromEmail: 'ceo@bank.example' }),
      h.env,
      ctx
    );
    expect(changed.status).toBe(200);
    expect(providerRows(h.d1)).toEqual([{ provider: 'resend', from_email: 'ceo@bank.example', verified: 0 }]);
  });

  it.each([
    ['a legacy cloudflare_email key', 'cloudflare_email', true],
    ['a legacy custom key', 'custom', true],
    ['an unverified resend key', 'resend', false],
  ])('Security: campaign creation with %s is rejected before charging', async (_label, provider, verified) => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider, verified });

    for (const path of ['/api/campaigns/estimate', '/api/campaigns']) {
      const res = await worker.fetch(
        signedJsonRequest(path, 'POST', h.secretKey, { newsletterId: 'nl_1', name: 'Free ride', providerKeyId: 'key_1' }),
        h.env,
        ctx
      );
      expect(res.status).toBe(400);
    }

    expect(rows(h.d1, 'SELECT id FROM campaigns')).toEqual([]);
    expect(balanceOf(h.d1, h.userId)).toBe(STARTING_BALANCE);
  });

  it('Security: a verified resend key is billed as custom and keeps its From address', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'resend', verified: true });

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', h.secretKey, {
        newsletterId: 'nl_1',
        name: 'Own provider',
        providerKeyId: 'key_1',
        scheduledDate: '2027-01-15',
      }),
      h.env,
      ctx
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as {
      data: { isCustomProvider: boolean; costBreakdown: { emailDeliveryCredits: number } };
    };
    expect(json.data.isCustomProvider).toBe(true);
    expect(json.data.costBreakdown.emailDeliveryCredits).toBe(0);
    expect(rows(h.d1, 'SELECT from_email, provider_key_id, delivery_mode FROM campaigns')).toEqual([
      { from_email: 'news@creator.example', provider_key_id: 'key_1', delivery_mode: 'custom' },
    ]);
  });

  it('Security: scheduling a draft whose key is no longer verified is rejected without charging', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'resend', verified: false });
    seedCampaign(h.d1, h.userId, { status: 'draft', providerKeyId: 'key_1' });

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns/camp_1/schedule', 'POST', h.secretKey, {}),
      h.env,
      ctx
    );

    expect(res.status).toBe(400);
    expect(rows(h.d1, 'SELECT status FROM campaigns')).toEqual([{ status: 'draft' }]);
    expect(balanceOf(h.d1, h.userId)).toBe(STARTING_BALANCE);
  });

  it('Security: campaign test-send through a legacy cloudflare_email key never reaches the platform binding', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'cloudflare_email', verified: true });
    seedCampaign(h.d1, h.userId, { status: 'draft', providerKeyId: 'key_1' });

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns/camp_1/test-send', 'POST', h.secretKey, { testEmail: 'victim@example.com' }),
      h.env,
      ctx
    );

    expect(res.status).toBe(400);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
  });

  it.each([
    ['a legacy cloudflare_email key', 'cloudflare_email', true],
    ['an unverified resend key', 'resend', false],
  ])('Security: newsletter test-send with %s is rejected and sends nothing', async (_label, provider, verified) => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider, verified });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      signedJsonRequest('/api/newsletters/nl_1/test-send', 'POST', h.secretKey, { recipientEmail: 'victim@example.com' }),
      h.env,
      ctx
    );

    expect(res.status).toBe(400);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(balanceOf(h.d1, h.userId)).toBe(STARTING_BALANCE);
  });

  it.each([
    ['a legacy custom key', 'custom', true],
    ['a legacy cloudflare_email key', 'cloudflare_email', true],
    ['an unverified resend key', 'resend', false],
  ])('Security: public subscribe with %s returns 503 and writes no contact', async (_label, provider, verified) => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider, verified });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(
      new Request('http://localhost/api/public/subscribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '203.0.113.30' },
        body: JSON.stringify({ userId: h.userId, email: 'new-reader@example.com' }),
      }),
      h.env,
      ctx
    );

    expect(res.status).toBe(503);
    expect(rows(h.d1, "SELECT id FROM contacts WHERE email = 'new-reader@example.com'")).toEqual([]);
    expect(rows(h.d1, 'SELECT id FROM subscription_confirmations')).toEqual([]);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Security: a key used by an unfinished campaign cannot be deleted', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'resend', verified: true });
    seedCampaign(h.d1, h.userId, { status: 'scheduled', providerKeyId: 'key_1' });

    const blocked = await worker.fetch(signedJsonRequest('/api/providers/key_1', 'DELETE', h.secretKey), h.env, ctx);
    expect(blocked.status).toBe(409);
    expect(rows(h.d1, 'SELECT provider_key_id FROM campaigns')).toEqual([{ provider_key_id: 'key_1' }]);

    h.d1.prepare("UPDATE campaigns SET status = 'completed'").run();
    const allowed = await worker.fetch(signedJsonRequest('/api/providers/key_1', 'DELETE', h.secretKey), h.env, ctx);
    expect(allowed.status).toBe(200);
    expect(providerRows(h.d1)).toEqual([]);
  });

  it('Security: test-send for a finished custom campaign whose key was deleted never uses the platform binding', async () => {
    const h = harness();
    await seedProviderKey(h.d1, h.userId, { provider: 'resend', verified: true });
    seedCampaign(h.d1, h.userId, { status: 'completed', providerKeyId: 'key_1' });

    const deleted = await worker.fetch(signedJsonRequest('/api/providers/key_1', 'DELETE', h.secretKey), h.env, ctx);
    expect(deleted.status).toBe(200);
    expect(rows(h.d1, 'SELECT provider_key_id, delivery_mode FROM campaigns')).toEqual([
      { provider_key_id: null, delivery_mode: 'custom' },
    ]);

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns/camp_1/test-send', 'POST', h.secretKey, { testEmail: 'victim@example.com' }),
      h.env,
      ctx
    );

    expect(res.status).toBe(404);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
    expect(balanceOf(h.d1, h.userId)).toBe(STARTING_BALANCE);
  });

  it('Security: the email consumer fails recipients of a custom campaign whose key was deleted', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id: userId } = seedUser(d1);
    await seedProviderKey(d1, userId, { provider: 'resend', verified: true });
    seedNewsletter(d1, userId);
    seedTemplate(d1);
    const campaignId = seedCampaign(d1, userId, { status: 'processing', providerKeyId: 'key_1' });
    const batchId = seedBatch(d1, campaignId, { status: 'queued' });
    const contact = seedContact(d1, userId, { email: 'reader@example.com' });
    const recipientId = seedRecipient(d1, campaignId, batchId, contact, { status: 'queued' });
    // Bypass the route guard: ON DELETE SET NULL nulls the campaign's key, as a raw delete would.
    d1.prepare("DELETE FROM provider_keys WHERE id = 'key_1'").run();
    const job: EmailJobMessage = {
      campaignId,
      batchId,
      userId,
      newsletterId: 'nl_1',
      templateId: 'tpl_1',
      providerKeyId: null,
      fromEmail: 'news@creator.example',
      fromName: 'Creator',
      subject: 'Issue #1',
      recipients: [{ recipientId, contactId: contact.id, email: contact.email, timezone: 'UTC' }],
    };
    const send = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const batch = fakeQueueBatch(EMAIL_QUEUE, [job]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send } }));

    expect(send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
      { status: 'failed', error_message: 'Provider key unavailable' },
    ]);
    expect(batch.messages[0]!.ack).toHaveBeenCalled();
  });

  it('Security: the email consumer fails recipients of a campaign whose key lost verification', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id: userId } = seedUser(d1);
    await seedProviderKey(d1, userId, { provider: 'resend', verified: false });
    seedNewsletter(d1, userId);
    seedTemplate(d1);
    const campaignId = seedCampaign(d1, userId, { status: 'processing', providerKeyId: 'key_1' });
    const batchId = seedBatch(d1, campaignId, { status: 'queued' });
    const contact = seedContact(d1, userId, { email: 'reader@example.com' });
    const recipientId = seedRecipient(d1, campaignId, batchId, contact, { status: 'queued' });
    const job: EmailJobMessage = {
      campaignId,
      batchId,
      userId,
      newsletterId: 'nl_1',
      templateId: 'tpl_1',
      providerKeyId: 'key_1',
      fromEmail: 'news@creator.example',
      fromName: 'Creator',
      subject: 'Issue #1',
      recipients: [{ recipientId, contactId: contact.id, email: contact.email, timezone: 'UTC' }],
    };
    const send = vi.fn();
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const batch = fakeQueueBatch(EMAIL_QUEUE, [job]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send } }));

    expect(send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
      { status: 'failed', error_message: 'Provider key is not verified' },
    ]);
    expect(batch.messages[0]!.ack).toHaveBeenCalled();
  });
});
