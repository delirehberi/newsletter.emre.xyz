import { describe, it, expect, vi, afterEach } from 'vitest';
import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import worker from '../src/index';
import { classifyDeliveryFailure } from '../src/email/suppressions';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import type { EmailJobMessage } from '../src/types';
import { signedJsonRequest, createTestEnv } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  createSqliteTestDb,
  seedUser,
  seedContact,
  seedSuppression,
  seedUnsubscribe,
  seedNewsletter,
  seedTemplate,
  seedCampaign,
  seedBatch,
  seedRecipient,
  insertRow,
  fakeQueueBatch,
  rows,
} from './helpers/sqlite-d1';

type Harness = ReturnType<typeof createRouteHarness>;
const ctx = {} as ExecutionContext;

async function api(h: Harness, path: string, method: string, body?: unknown) {
  const res = await worker.fetch(signedJsonRequest(path, method, h.secretKey, body), h.env, ctx);
  return { res, json: (await res.json()) as any };
}

function subscribe(h: Harness, email: string, ip = '203.0.113.50') {
  return worker.fetch(
    new Request('http://localhost/api/public/subscribe', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
      body: JSON.stringify({ userId: h.userId, email }),
    }),
    h.env,
    ctx
  );
}

function confirm(h: Harness, token: string) {
  return worker.fetch(new Request(`http://localhost/api/public/confirm-subscription?token=${token}`), h.env, ctx);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Bounce suppression: creator actions', () => {
  it('marking a contact bounced records a suppression that survives delete and re-add', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { email: 'gone@example.com' });

    expect((await api(h, `/api/contacts/${contact.id}`, 'PUT', { status: 'bounced' })).res.status).toBe(200);
    expect(rows(h.d1, 'SELECT email, reason FROM suppressions')).toEqual([{ email: 'gone@example.com', reason: 'bounce' }]);

    expect((await api(h, `/api/contacts/${contact.id}`, 'DELETE')).res.status).toBe(200);
    const readd = await api(h, '/api/contacts', 'POST', { email: 'Gone@Example.com' });
    expect(readd.res.status).toBe(409);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it('batch import skips suppressed addresses and counts them as suppressed', async () => {
    const h = createRouteHarness();
    seedSuppression(h.d1, h.userId, 'bounced@example.com');
    seedSuppression(h.d1, h.userId, 'spam@example.com', 'complaint');

    const { res, json } = await api(h, '/api/contacts/batch', 'POST', {
      contacts: [{ email: 'Bounced@example.com' }, { email: 'spam@example.com' }, { email: 'fresh@example.com' }],
    });

    expect(res.status).toBe(200);
    expect(json.data).toMatchObject({ importedCount: 1, skippedCount: 2, suppressedCount: 2 });
    expect(rows(h.d1, 'SELECT email FROM contacts')).toEqual([{ email: 'fresh@example.com' }]);
  });

  it('the creator cannot switch a suppressed pending contact to subscribed', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { email: 'pending@example.com', status: 'pending' });
    seedSuppression(h.d1, h.userId, 'pending@example.com');

    const { res } = await api(h, `/api/contacts/${contact.id}`, 'PUT', { status: 'subscribed' });
    expect(res.status).toBe(409);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'pending' }]);
  });

  it('a pending contact without suppression can still be edited', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { status: 'pending' });

    const { res } = await api(h, `/api/contacts/${contact.id}`, 'PUT', { name: 'Reader' });
    expect(res.status).toBe(200);
  });
});

describe('Bounce suppression: public subscribe', () => {
  it('Security: a bounced contact is never reset to pending and gets no confirmation email', async () => {
    const h = createRouteHarness();
    seedContact(h.d1, h.userId, { email: 'bounced@example.com', status: 'bounced' });

    const res = await subscribe(h, 'bounced@example.com');

    expect(res.status).toBe(409);
    expect(((await res.json()) as any).success).toBe(false);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'bounced' }]);
    expect(rows(h.d1, 'SELECT id FROM subscription_confirmations')).toHaveLength(0);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
  });

  it('Security: a suppressed address with no contact row is not re-created', async () => {
    const h = createRouteHarness();
    seedSuppression(h.d1, h.userId, 'spam@example.com', 'complaint');

    const res = await subscribe(h, 'SPAM@example.com');

    expect(res.status).toBe(409);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
  });

  it('Security: an unsubscribed contact stays unsubscribed until it confirms, so the creator cannot re-subscribe it', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { email: 'left@example.com', status: 'unsubscribed' });
    seedUnsubscribe(h.d1, h.userId, 'left@example.com');

    const res = await subscribe(h, 'left@example.com');
    expect(res.status).toBe(200);
    expect(h.env.EMAIL.send).toHaveBeenCalledTimes(1);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'unsubscribed' }]);

    const put = await api(h, `/api/contacts/${contact.id}`, 'PUT', { status: 'subscribed' });
    expect(put.res.status).toBe(409);

    // The recipient can still opt back in through the link.
    const token = rows<{ token: string }>(h.d1, 'SELECT token FROM subscription_confirmations')[0]!.token;
    expect((await confirm(h, token)).status).toBe(200);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'subscribed' }]);
  });

  it('Security: a confirmation link cannot subscribe an address that bounced after it was sent', async () => {
    const h = createRouteHarness();
    expect((await subscribe(h, 'later@example.com')).status).toBe(200);
    seedSuppression(h.d1, h.userId, 'later@example.com', 'bounce', Math.floor(Date.now() / 1000));

    const token = rows<{ token: string }>(h.d1, 'SELECT token FROM subscription_confirmations')[0]!.token;
    const res = await confirm(h, token);

    expect(res.status).toBe(409);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'pending' }]);
  });
});

describe('Public subscribe reports real send outcomes', () => {
  it('Security: an undecryptable provider key fails the request instead of using the platform sender', async () => {
    const h = createRouteHarness();
    insertRow(h.d1, 'provider_keys', {
      id: 'key_broken',
      user_id: h.userId,
      provider: 'resend',
      from_email: 'news@creator.example',
      encrypted_config: 'not-a-valid-ciphertext',
      iv: 'x',
      auth_tag: 'x',
      is_default: 1,
      created_at: 1700000000,
      updated_at: 1700000000,
    });
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const res = await subscribe(h, 'reader@example.com');

    expect(res.status).toBe(503);
    expect(((await res.json()) as any).success).toBe(false);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
    expect(rows(h.d1, 'SELECT id FROM subscription_confirmations')).toHaveLength(0);
  });

  it('a failed confirmation send returns an error and leaves no contact or usable link', async () => {
    const h = createRouteHarness();
    h.env.EMAIL.send.mockRejectedValueOnce(new Error('Service temporarily unavailable'));

    const res = await subscribe(h, 'reader@example.com');

    expect(res.status).toBe(502);
    expect(((await res.json()) as any).success).toBe(false);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
    expect(rows(h.d1, 'SELECT id FROM suppressions')).toHaveLength(0);
  });

  it('a failed send for an existing pending contact expires the new link', async () => {
    const h = createRouteHarness();
    expect((await subscribe(h, 'reader@example.com')).status).toBe(200);
    h.env.EMAIL.send.mockRejectedValueOnce(new Error('Service temporarily unavailable'));

    const res = await subscribe(h, 'reader@example.com', '198.51.100.7');
    expect(res.status).toBe(502);

    const tokens = rows<{ token: string }>(h.d1, 'SELECT token FROM subscription_confirmations ORDER BY rowid');
    expect(tokens).toHaveLength(2);
    for (const { token } of tokens) {
      expect(await (await confirm(h, token)).text()).toContain('Confirmation Link Expired');
    }
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'pending' }]);
  });

  it('a hard bounce on the confirmation email suppresses the address', async () => {
    const h = createRouteHarness();
    h.env.EMAIL.send.mockRejectedValueOnce(new Error('550 5.1.1 Mailbox does not exist'));

    const res = await subscribe(h, 'nobody@example.com');

    expect(res.status).toBe(409);
    expect(rows(h.d1, 'SELECT email, reason FROM suppressions')).toEqual([{ email: 'nobody@example.com', reason: 'bounce' }]);
    expect((await subscribe(h, 'nobody@example.com', '198.51.100.8')).status).toBe(409);
    expect(h.env.EMAIL.send).toHaveBeenCalledTimes(1);
  });
});

describe('Bounce suppression: email consumer', () => {
  function setup() {
    const { d1, db } = createSqliteTestDb();
    const { id: userId } = seedUser(d1, { id: 'user_1' });
    seedNewsletter(d1, userId, 'nl_1', `<p>Hi</p><a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a>`);
    seedTemplate(d1);
    const campaignId = seedCampaign(d1, userId, { status: 'processing', providerKeyId: null });
    const batchId = seedBatch(d1, campaignId, { id: 'batch_1', status: 'queued' });
    return { d1, db, userId, campaignId, batchId };
  }

  function job(s: ReturnType<typeof setup>, recipients: Array<{ recipientId: string; contactId: string; email: string }>) {
    return {
      campaignId: s.campaignId,
      batchId: s.batchId,
      newsletterId: 'nl_1',
      templateId: 'tpl_1',
      providerKeyId: null,
      userId: s.userId,
      fromEmail: 'creator@mail.example.com',
      fromName: 'Creator',
      subject: 'Issue #1',
      recipients: recipients.map((r) => ({ ...r, timezone: 'UTC' })),
    } as EmailJobMessage;
  }

  it('skips a recipient whose address is on the suppression list', async () => {
    const s = setup();
    const contact = seedContact(s.d1, s.userId, { email: 'bounced@example.com' });
    seedSuppression(s.d1, s.userId, 'bounced@example.com');
    const recipientId = seedRecipient(s.d1, s.campaignId, s.batchId, contact, { status: 'queued' });
    const send = vi.fn().mockResolvedValue(undefined);

    await processEmailQueueBatch(
      fakeQueueBatch('email', [job(s, [{ recipientId, contactId: contact.id, email: contact.email }])]),
      s.db,
      createTestEnv(s.db, { EMAIL: { send } })
    );

    expect(send).not.toHaveBeenCalled();
    expect(rows(s.d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'skipped' }]);
  });

  it('records a hard bounce, marks the contact bounced, and leaves transient failures alone', async () => {
    const s = setup();
    const hard = seedContact(s.d1, s.userId, { id: 'con_hard', email: 'hard@example.com' });
    const soft = seedContact(s.d1, s.userId, { id: 'con_soft', email: 'soft@example.com' });
    const hardRec = seedRecipient(s.d1, s.campaignId, s.batchId, hard, { status: 'queued' });
    const softRec = seedRecipient(s.d1, s.campaignId, s.batchId, soft, { status: 'queued' });
    const send = vi.fn(async (message: { to: string }) => {
      if (message.to === 'hard@example.com') throw new Error('550 5.1.1 user unknown');
      throw new Error('429 rate limited, try again later');
    });

    await processEmailQueueBatch(
      fakeQueueBatch('email', [
        job(s, [
          { recipientId: hardRec, contactId: hard.id, email: hard.email },
          { recipientId: softRec, contactId: soft.id, email: soft.email },
        ]),
      ]),
      s.db,
      createTestEnv(s.db, { EMAIL: { send } })
    );

    expect(rows(s.d1, 'SELECT email, reason, campaign_id FROM suppressions')).toEqual([
      { email: 'hard@example.com', reason: 'bounce', campaign_id: s.campaignId },
    ]);
    expect(rows(s.d1, 'SELECT id, status FROM contacts ORDER BY id')).toEqual([
      { id: 'con_hard', status: 'bounced' },
      { id: 'con_soft', status: 'subscribed' },
    ]);
  });
});

describe('classifyDeliveryFailure', () => {
  it.each([
    ['550 5.1.1 The email account that you tried to reach does not exist', 'bounce'],
    ['Mandrill delivery failed: status=rejected, reason=hard-bounce', 'bounce'],
    ['Mandrill delivery failed: status=invalid, reason=unknown', 'bounce'],
    ['Mandrill delivery failed: status=rejected, reason=spam', 'complaint'],
    ['Recipient complained about this sender', 'complaint'],
  ])('%s -> %s', (error, expected) => {
    expect(classifyDeliveryFailure(error)).toBe(expected);
  });

  it.each([
    'Resend HTTP 429: rate limit exceeded',
    'Resend HTTP 500: internal error',
    'Mandrill delivery failed: status=rejected, reason=soft-bounce',
    'Cloudflare Worker Email binding (env.EMAIL) is not configured in worker environment',
    '',
  ])('treats "%s" as transient', (error) => {
    expect(classifyDeliveryFailure(error)).toBeNull();
  });
});
