import { describe, expect, it, vi } from 'vitest';
import { CloudflareEmailDriver } from '@nostr-newsletter/core';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import type { EmailJobMessage } from '../src/types';
import { createTestEnv } from './helpers/mock-env';
import {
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
} from './helpers/sqlite-d1';

const EMAIL_QUEUE = 'nostr-newsletter-email-queue';
const CREATED_AT = 1700000000;

function setupDelivery(status = 'queued') {
  const { d1, db } = createSqliteTestDb();
  const { id: userId } = seedUser(d1);
  seedNewsletter(d1, userId);
  seedTemplate(d1);
  const campaignId = seedCampaign(d1, userId, { status: 'processing' });
  const batchId = seedBatch(d1, campaignId, { status: 'queued' });
  const contact = seedContact(d1, userId);
  const recipientId = seedRecipient(d1, campaignId, batchId, contact, { status });
  const job: EmailJobMessage = {
    campaignId,
    batchId,
    userId,
    newsletterId: 'nl_1',
    templateId: 'tpl_1',
    providerKeyId: null,
    fromEmail: 'creator@mail.example.com',
    fromName: 'Creator',
    subject: 'Issue #1',
    recipients: [{ recipientId, contactId: contact.id, email: contact.email, timezone: 'UTC' }],
  };
  insertRow(d1, 'webhooks', {
    id: 'bounce_webhook',
    user_id: userId,
    url: 'https://hooks.example.com/bounce',
    secret: 'test-webhook-secret',
    events: JSON.stringify(['email.bounced']),
    is_active: 1,
    created_at: CREATED_AT,
    updated_at: CREATED_AT,
  });
  const send = vi.fn<() => Promise<void>>().mockResolvedValue(undefined);
  const env = createTestEnv(db, { EMAIL: { send } });
  return { d1, db, job, send, env };
}

describe('Email consumer: atomic recipient claims', () => {
  it.each(['pending', 'queued'])('claims %s recipients and sends once across duplicate deliveries', async (status) => {
    const { d1, db, job, send, env } = setupDelivery(status);
    send.mockImplementation(async () => {
      expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'sending' }]);
    });

    for (const delivery of [fakeQueueBatch(EMAIL_QUEUE, [job]), fakeQueueBatch(EMAIL_QUEUE, [job])]) {
      await processEmailQueueBatch(delivery, db, env);
      expect(delivery.messages[0]!.ack).toHaveBeenCalledOnce();
    }

    expect(send).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'sent' }]);
    expect(rows(d1, 'SELECT sent_count, failed_count FROM campaigns')).toEqual([{ sent_count: 1, failed_count: 0 }]);
  });

  it('only one concurrent delivery claims a recipient from stale eligible reads', async () => {
    const { d1, db, job, send, env } = setupDelivery();
    const deliveries = [fakeQueueBatch(EMAIL_QUEUE, [job]), fakeQueueBatch(EMAIL_QUEUE, [job])];
    const reads = vi.spyOn(db.query.campaignRecipients, 'findMany');
    send.mockImplementation(async () => {
      expect(reads).toHaveBeenCalledTimes(2);
    });

    await Promise.all(deliveries.map((delivery) => processEmailQueueBatch(delivery, db, env)));

    expect(reads).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'sent' }]);
    expect(rows(d1, 'SELECT sent_count, failed_count FROM campaigns')).toEqual([{ sent_count: 1, failed_count: 0 }]);
    for (const delivery of deliveries) expect(delivery.messages[0]!.ack).toHaveBeenCalledOnce();
  });

  it.each(['processing', 'cancelled'])('leaves unknown sending rows untouched for a %s campaign', async (status) => {
    const { d1, db, job, send, env } = setupDelivery('sending');
    d1.sqlite.prepare('UPDATE campaigns SET status = ?').run(status);

    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);

    expect(send).not.toHaveBeenCalled();
    expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
      { status: 'sending', error_message: null },
    ]);
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'queued' }]);
    expect(rows(d1, 'SELECT status FROM campaigns')).toEqual([{ status }]);
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
  });

  it('does not send if the atomic claim fails', async () => {
    const { d1, db, job, send, env } = setupDelivery();
    d1.sqlite.exec(`CREATE TRIGGER reject_claim BEFORE UPDATE OF status ON campaign_recipients
      WHEN NEW.status = 'sending' BEGIN SELECT RAISE(FAIL, 'Claim unavailable'); END`);
    const delivery = fakeQueueBatch(EMAIL_QUEUE, [job]);

    await processEmailQueueBatch(delivery, db, env);

    expect(send).not.toHaveBeenCalled();
    expect(delivery.messages[0]!.retry).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'queued' }]);
  });

  it('preserves an unknown claim after a successful send whose recipient update fails', async () => {
    const { d1, db, job, send, env } = setupDelivery();
    d1.sqlite.exec(`CREATE TRIGGER reject_sent BEFORE UPDATE OF status ON campaign_recipients
      WHEN NEW.status = 'sent' BEGIN SELECT RAISE(FAIL, 'Status unavailable'); END`);
    const delivery = fakeQueueBatch(EMAIL_QUEUE, [job]);

    await processEmailQueueBatch(delivery, db, env);

    expect(delivery.messages[0]!.retry).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
      { status: 'sending', error_message: null },
    ]);
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
    d1.sqlite.exec('DROP TRIGGER reject_sent');
    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);

    expect(send).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'sending' }]);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'processing', failed_count: 0 }]);
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
  });

  it('does not resend or bounce after a successful send whose campaign totals update fails', async () => {
    const { d1, db, job, send, env } = setupDelivery();
    d1.sqlite.exec(`CREATE TRIGGER reject_totals BEFORE UPDATE OF sent_count ON campaigns
      BEGIN SELECT RAISE(FAIL, 'Totals unavailable'); END`);
    const delivery = fakeQueueBatch(EMAIL_QUEUE, [job]);

    await processEmailQueueBatch(delivery, db, env);

    expect(delivery.messages[0]!.retry).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'sent' }]);
    d1.sqlite.exec('DROP TRIGGER reject_totals');
    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);

    expect(send).toHaveBeenCalledOnce();
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
  });

  it('records a genuine provider failure and emits one bounce without resending', async () => {
    const { d1, db, job, send, env } = setupDelivery();
    send.mockRejectedValue(new Error('Provider rejected recipient'));

    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);
    await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);

    expect(send).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
      { status: 'failed', error_message: 'Provider rejected recipient' },
    ]);
    expect(rows(d1, 'SELECT sent_count, failed_count FROM campaigns')).toEqual([{ sent_count: 0, failed_count: 1 }]);
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
    expect(env.WEBHOOK_QUEUE.send.mock.calls[0][0].event).toBe('email.bounced');
  });

  it.each([new Error('Provider unavailable'), 'Provider unavailable'])('records a thrown driver error: %s', async (error) => {
    const { d1, db, job, env } = setupDelivery();
    const driverSend = vi.spyOn(CloudflareEmailDriver.prototype, 'sendBatch').mockRejectedValueOnce(error);
    try {
      await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);
      await processEmailQueueBatch(fakeQueueBatch(EMAIL_QUEUE, [job]), db, env);

      expect(driverSend).toHaveBeenCalledOnce();
      expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
        { status: 'failed', error_message: 'Provider unavailable' },
      ]);
      expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
      expect(env.WEBHOOK_QUEUE.send.mock.calls[0][0].event).toBe('email.bounced');
    } finally {
      driverSend.mockRestore();
    }
  });
});
