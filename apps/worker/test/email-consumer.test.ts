import { describe, it, expect, vi } from 'vitest';
import { UNSUBSCRIBE_URL_PLACEHOLDER, verifyUnsubscribeToken } from '@nostr-newsletter/core';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import type { EmailJobMessage } from '../src/types';
import { TEST_APP_SECRET, TEST_BASE_URL, createTestEnv } from './helpers/mock-env';
import {
  createSqliteTestDb,
  seedUser,
  seedContact,
  seedNewsletter,
  seedTemplate,
  seedCampaign,
  seedBatch,
  seedRecipient,
  seedUnsubscribe,
  insertRow,
  fakeQueueBatch,
  rows,
  type SqliteD1,
} from './helpers/sqlite-d1';

const EMAIL_QUEUE = 'nostr-newsletter-email-queue';

function setupCampaign(options: { campaignStatus?: string; providerKeyId?: string | null } = {}) {
  const { d1, db } = createSqliteTestDb();
  const { id: userId } = seedUser(d1, { id: 'user_1' });
  seedNewsletter(d1, userId, 'nl_1', `<p>Hi</p><a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a>`);
  seedTemplate(d1);
  const campaignId = seedCampaign(d1, userId, {
    status: options.campaignStatus ?? 'processing',
    providerKeyId: options.providerKeyId ?? null,
  });
  const batchId = seedBatch(d1, campaignId, { id: 'batch_1', status: 'queued' });
  return { d1, db, userId, campaignId, batchId };
}

function jobFor(
  d1: SqliteD1,
  ctx: { userId: string; campaignId: string; batchId: string },
  recipientIds: string[],
  overrides: Partial<EmailJobMessage> = {}
): EmailJobMessage {
  const recipients = recipientIds.map((recipientId) => {
    const [row] = rows<{ contact_id: string; email: string }>(
      d1,
      'SELECT contact_id, email FROM campaign_recipients WHERE id = ?',
      recipientId
    );
    return { recipientId, contactId: row!.contact_id, email: row!.email, timezone: 'UTC' };
  });
  return {
    campaignId: ctx.campaignId,
    batchId: ctx.batchId,
    newsletterId: 'nl_1',
    templateId: 'tpl_1',
    providerKeyId: null,
    userId: ctx.userId,
    fromEmail: 'creator@mail.example.com',
    fromName: 'Creator',
    subject: 'Issue #1',
    recipients,
    ...overrides,
  };
}

function statusOf(d1: SqliteD1, recipientId: string) {
  return rows<{ status: string; error_message: string | null }>(
    d1,
    'SELECT status, error_message FROM campaign_recipients WHERE id = ?',
    recipientId
  )[0];
}

describe('Email consumer: redelivery and suppression (T10)', () => {
  it('a redelivered message does not resend to recipients already sent', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const alice = seedContact(d1, ctx.userId, { email: 'alice@example.com' });
    const bob = seedContact(d1, ctx.userId, { email: 'bob@example.com' });
    const sentRec = seedRecipient(d1, ctx.campaignId, ctx.batchId, alice, { status: 'sent' });
    const queuedRec = seedRecipient(d1, ctx.campaignId, ctx.batchId, bob, { status: 'queued' });

    const send = vi.fn().mockResolvedValue(undefined);
    const batch = fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [sentRec, queuedRec])]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send } }));

    expect(send).toHaveBeenCalledTimes(1);
    expect(send.mock.calls[0]![0].to).toBe('bob@example.com');
    expect(statusOf(d1, queuedRec)!.status).toBe('sent');
    expect(batch.messages[0]!.ack).toHaveBeenCalled();

    // Delivering the same message again sends nothing.
    const again = fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [sentRec, queuedRec])]);
    await processEmailQueueBatch(again, db, createTestEnv(db, { EMAIL: { send } }));
    expect(send).toHaveBeenCalledTimes(1);
    const [campaign] = rows<{ sent_count: number }>(d1, 'SELECT sent_count FROM campaigns');
    expect(campaign!.sent_count).toBe(1);
  });

  it('skips a contact who unsubscribed after the campaign was scheduled', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const gone = seedContact(d1, ctx.userId, { email: 'gone@example.com', status: 'unsubscribed' });
    const listed = seedContact(d1, ctx.userId, { email: 'listed@example.com' });
    seedUnsubscribe(d1, ctx.userId, 'listed@example.com');
    const stays = seedContact(d1, ctx.userId, { email: 'stays@example.com' });
    const r1 = seedRecipient(d1, ctx.campaignId, ctx.batchId, gone, { status: 'queued' });
    const r2 = seedRecipient(d1, ctx.campaignId, ctx.batchId, listed, { status: 'queued' });
    const r3 = seedRecipient(d1, ctx.campaignId, ctx.batchId, stays, { status: 'queued' });

    const send = vi.fn().mockResolvedValue(undefined);
    await processEmailQueueBatch(
      fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [r1, r2, r3])]),
      db,
      createTestEnv(db, { EMAIL: { send } })
    );

    expect(send.mock.calls.map((c) => c[0].to)).toEqual(['stays@example.com']);
    expect(statusOf(d1, r1)).toEqual({ status: 'skipped', error_message: 'Contact is unsubscribed' });
    expect(statusOf(d1, r2)).toEqual({ status: 'skipped', error_message: 'Contact unsubscribed' });
    const [campaign] = rows<{ sent_count: number; failed_count: number; status: string }>(
      d1,
      'SELECT sent_count, failed_count, status FROM campaigns'
    );
    expect(campaign).toEqual({ sent_count: 1, failed_count: 0, status: 'completed' });
  });

  it('does not send already-enqueued chunks of a cancelled campaign', async () => {
    const ctx = setupCampaign({ campaignStatus: 'cancelled' });
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId);
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });

    const send = vi.fn();
    const batch = fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [rec])]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send } }));

    expect(send).not.toHaveBeenCalled();
    expect(statusOf(d1, rec)).toEqual({ status: 'skipped', error_message: 'Campaign cancelled' });
    expect(batch.messages[0]!.ack).toHaveBeenCalled();
  });

  it('completes the batch and campaign once, emitting campaign.completed a single time', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    insertRow(d1, 'webhooks', {
      id: 'wh_1',
      user_id: ctx.userId,
      url: 'https://hooks.example.com/x',
      secret: 's',
      events: '["campaign.completed"]',
      is_active: 1,
      created_at: 1700000000,
      updated_at: 1700000000,
    });
    const contact = seedContact(d1, ctx.userId);
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });

    const env = createTestEnv(db);
    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [rec])]), db, env);
    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [rec])]), db, env);

    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'completed' }]);
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledTimes(1);
    expect(env.WEBHOOK_QUEUE.send.mock.calls[0][0].event).toBe('campaign.completed');
  });
});

describe('Email consumer: failure handling (T9)', () => {
  it('a message that throws while processing is retried, and the others are still acked', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId);
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });

    const good = jobFor(d1, ctx, [rec]);
    const broken = { ...good, recipients: null } as unknown as EmailJobMessage;
    const batch = fakeQueueBatch(EMAIL_QUEUE, [broken, good]);
    await processEmailQueueBatch(batch, db, createTestEnv(db));

    expect(batch.messages[0]!.retry).toHaveBeenCalledTimes(1);
    expect(batch.messages[0]!.ack).not.toHaveBeenCalled();
    expect(batch.messages[1]!.ack).toHaveBeenCalledTimes(1);
    expect(batch.messages[1]!.retry).not.toHaveBeenCalled();
  });

  it('retries when a database call fails mid-message', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId);
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });
    const job = jobFor(d1, ctx, [rec]);
    d1.sqlite.exec('DROP TABLE unsubscribes');

    const send = vi.fn();
    const batch = fakeQueueBatch(EMAIL_QUEUE, [job]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send } }));

    expect(batch.messages[0]!.retry).toHaveBeenCalledTimes(1);
    expect(batch.messages[0]!.ack).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('acks and drops a message whose campaign no longer exists', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId);
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });
    const job = jobFor(d1, ctx, [rec], { campaignId: 'camp_missing' });

    const batch = fakeQueueBatch(EMAIL_QUEUE, [job]);
    await processEmailQueueBatch(batch, db, createTestEnv(db));
    expect(batch.messages[0]!.ack).toHaveBeenCalled();
  });

  it('retries instead of sending when PUBLIC_BASE_URL is missing', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId);
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });

    const send = vi.fn();
    const batch = fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [rec])]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send }, PUBLIC_BASE_URL: undefined }));

    expect(send).not.toHaveBeenCalled();
    expect(batch.messages[0]!.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
  });
});

describe('Security: email consumer sender identity and unsubscribe links', () => {
  it('Security: consumer output contains a signed /api/public/unsubscribe URL', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId, { email: 'bob@example.com' });
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });

    const send = vi.fn().mockResolvedValue(undefined);
    await processEmailQueueBatch(
      fakeQueueBatch(EMAIL_QUEUE, [jobFor(d1, ctx, [rec])]),
      db,
      createTestEnv(db, { EMAIL: { send } })
    );

    expect(send).toHaveBeenCalledTimes(1);
    const message = send.mock.calls[0]![0];
    const listUnsubscribe: string = message.headers['List-Unsubscribe'];
    const match = listUnsubscribe.match(/^<(.+)>$/);
    expect(match).not.toBeNull();
    const url = new URL(match![1]!);

    expect(`${url.origin}${url.pathname}`).toBe(`${TEST_BASE_URL}/api/public/unsubscribe`);
    expect(listUnsubscribe).not.toContain('mailto:');
    expect(message.headers['List-Unsubscribe-Post']).toBe('List-Unsubscribe=One-Click');
    await expect(
      verifyUnsubscribeToken(url.searchParams.get('id')!, url.searchParams.get('c'), url.searchParams.get('sig'), TEST_APP_SECRET)
    ).resolves.toBe(true);

    const html: string = message.html;
    expect(html).not.toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
    expect(html).toContain(match![1]!.replace(/&/g, '&amp;'));
  });

  it('Security: a queued platform sender that is reserved or not owned is not delivered', async () => {
    const ctx = setupCampaign();
    const { d1, db } = ctx;
    const contact = seedContact(d1, ctx.userId, { email: 'bob@example.com' });
    const rec = seedRecipient(d1, ctx.campaignId, ctx.batchId, contact, { status: 'queued' });
    const send = vi.fn();
    const job = jobFor(d1, ctx, [rec], { fromEmail: 'no-reply@billing.mail.example.com' });

    await processEmailQueueBatch(
      fakeQueueBatch(EMAIL_QUEUE, [job]),
      db,
      createTestEnv(db, { EMAIL: { send }, PLATFORM_EMAIL_DOMAIN: 'mail.example.com' })
    );

    expect(send).not.toHaveBeenCalled();
    expect(statusOf(d1, rec)?.status).toBe('failed');
    expect(statusOf(d1, rec)?.error_message).toMatch(/reserved/i);
  });

  it('Security: email consumer ignores provider key owned by another user', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id: attacker } = seedUser(d1, { id: 'attacker' });
    const { id: victim } = seedUser(d1, { id: 'victim' });
    insertRow(d1, 'provider_keys', {
      id: 'victim_provider_key',
      user_id: victim,
      provider: 'resend',
      encrypted_config: 'x',
      iv: 'x',
      auth_tag: 'x',
      created_at: 1700000000,
      updated_at: 1700000000,
    });
    seedNewsletter(d1, attacker);
    seedTemplate(d1);
    const campaignId = seedCampaign(d1, attacker, { status: 'processing', providerKeyId: 'victim_provider_key' });
    const batchId = seedBatch(d1, campaignId, { id: 'batch_1', status: 'queued' });
    const contact = seedContact(d1, attacker, { email: 'a@example.com' });
    const rec = seedRecipient(d1, campaignId, batchId, contact, { status: 'queued' });

    const send = vi.fn();
    const batch = fakeQueueBatch(EMAIL_QUEUE, [
      jobFor(d1, { userId: attacker, campaignId, batchId }, [rec], { providerKeyId: 'victim_provider_key' }),
    ]);
    await processEmailQueueBatch(batch, db, createTestEnv(db, { EMAIL: { send } }));

    expect(send).not.toHaveBeenCalled();
    expect(statusOf(d1, rec)).toEqual({ status: 'failed', error_message: 'Provider key unavailable' });
    expect(batch.messages[0]!.ack).toHaveBeenCalled();
  });
});
