import { describe, expect, it } from 'vitest';
import { EMAIL_STALE_AFTER_SECONDS, sweepStaleEmailRecipients } from '../src/cron/email-recovery';
import { runHourlyCampaignDispatcher } from '../src/cron/dispatcher';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import type { EmailJobMessage } from '../src/types';
import { createTestEnv } from './helpers/mock-env';
import {
  createSqliteTestDb, fakeQueueBatch, insertRow, rows, seedBatch, seedCampaign,
  seedContact, seedNewsletter, seedRecipient, seedTemplate, seedUser,
} from './helpers/sqlite-d1';

const NOW = 1_800_000_000;
const STALE_AT = NOW - EMAIL_STALE_AFTER_SECONDS;

function setup() {
  const { d1, db } = createSqliteTestDb();
  const { id: userId } = seedUser(d1);
  seedNewsletter(d1, userId);
  seedTemplate(d1);
  const campaignId = seedCampaign(d1, userId, { status: 'processing' });
  const batchId = seedBatch(d1, campaignId, { status: 'queued' });
  const contact = seedContact(d1, userId);
  const recipientId = seedRecipient(d1, campaignId, batchId, contact, { status: 'queued' });
  d1.sqlite.prepare('UPDATE campaign_recipients SET queued_at = ?').run(STALE_AT);
  insertRow(d1, 'webhooks', {
    id: 'completed_hook', user_id: userId, url: 'https://hooks.example.com', secret: 'test-secret',
    events: JSON.stringify(['campaign.completed']), is_active: 1, created_at: NOW, updated_at: NOW,
  });
  return { d1, db, userId, campaignId, batchId, contact, recipientId, env: createTestEnv(db) };
}

describe('Email queue stale recovery', () => {
  it.each(['queued', 'sending'])('terminates stale %s deliveries without resending and emits completion once', async (status) => {
    const context = setup();
    const { d1, db, env } = context;
    d1.sqlite.prepare('UPDATE campaign_recipients SET status = ?').run(status);

    await runHourlyCampaignDispatcher(db, env, NOW * 1000);
    await runHourlyCampaignDispatcher(db, env, (NOW + 3600) * 1000);

    expect(rows(d1, 'SELECT status, error_message FROM campaign_recipients')).toEqual([
      { status: 'failed', error_message: 'Email delivery expired; delivery outcome may be unknown' },
    ]);
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'completed' }]);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'completed', failed_count: 1 }]);
    expect(env.EMAIL_QUEUE.send).not.toHaveBeenCalled();
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
    expect(env.WEBHOOK_QUEUE.send.mock.calls[0][0].payload.data.failedCount).toBe(1);

    const job: EmailJobMessage = {
      campaignId: context.campaignId, batchId: context.batchId, userId: context.userId,
      newsletterId: 'nl_1', templateId: 'tpl_1', providerKeyId: null,
      fromEmail: 'creator@mail.example.com', fromName: 'Creator', subject: 'Issue #1',
      recipients: [{ recipientId: context.recipientId, contactId: context.contact.id, email: context.contact.email, timezone: 'UTC' }],
    };
    await processEmailQueueBatch(fakeQueueBatch('nostr-newsletter-email-queue', [job]), db, env);
    expect(env.EMAIL.send).not.toHaveBeenCalled();
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
  });

  it.each(['queued', 'sending'])('does not expire fresh %s rows at the cutoff boundary', async (status) => {
    const { d1, db, env } = setup();
    d1.sqlite.prepare('UPDATE campaign_recipients SET status = ?, queued_at = ?').run(status, STALE_AT + 1);
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status }]);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'processing', failed_count: 0 }]);
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
  });

  it('recovers legacy NULL timestamps using batch dispatch time, not an old campaign creation time', async () => {
    const { d1, db, env } = setup();
    d1.sqlite.exec('UPDATE campaign_recipients SET queued_at = NULL');
    d1.sqlite.prepare('UPDATE campaign_batches SET dispatched_at = ?').run(NOW);
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'queued' }]);

    d1.sqlite.prepare('UPDATE campaign_batches SET dispatched_at = ?').run(STALE_AT);
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status FROM campaigns')).toEqual([{ status: 'completed' }]);
  });

  it('recovers legacy rows without dispatch time or batch', async () => {
    const { d1, db, env } = setup();
    d1.sqlite.exec('UPDATE campaign_recipients SET queued_at = NULL, batch_id = NULL');
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'completed', failed_count: 1 }]);
  });

  it('completes a processing campaign with no batches after its final recipient expires', async () => {
    const { d1, db, env } = setup();
    d1.sqlite.exec('DELETE FROM campaign_batches');
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'completed', failed_count: 1 }]);
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
  });

  it('finishes every expired batch before emitting campaign completion', async () => {
    const { d1, db, env, campaignId, userId } = setup();
    const batchId = seedBatch(d1, campaignId, { status: 'queued' });
    const contact = seedContact(d1, userId, { email: 'second@example.com' });
    seedRecipient(d1, campaignId, batchId, contact, { status: 'sending' });
    env.WEBHOOK_QUEUE.send.mockImplementation(async () => {
      expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'completed' }, { status: 'completed' }]);
    });
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT failed_count FROM campaigns')).toEqual([{ failed_count: 2 }]);
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
  });

  it('does not double-count or emit duplicate completion across overlapping sweeps', async () => {
    const { d1, db, env } = setup();
    await Promise.all([sweepStaleEmailRecipients(db, env, NOW), sweepStaleEmailRecipients(db, env, NOW)]);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'completed', failed_count: 1 }]);
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
  });

  it('leaves future pending recipients and terminal delivery outcomes untouched', async () => {
    const { d1, db, env, campaignId, userId } = setup();
    const batchId = seedBatch(d1, campaignId, { targetDispatchTimeUtc: NOW + 3600 });
    for (const status of ['pending', 'sent', 'failed', 'bounced', 'skipped']) {
      const contact = seedContact(d1, userId, { email: `${status}@example.com` });
      seedRecipient(d1, campaignId, batchId, contact, { id: status, status });
    }
    await sweepStaleEmailRecipients(db, env, NOW);
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'processing', failed_count: 1 }]);
    expect(rows(d1, 'SELECT id, status FROM campaign_recipients WHERE id = status ORDER BY id')).toHaveLength(5);
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
  });

  it.each(['cancelled', 'completed', 'failed', 'draft', 'scheduled'])('does not change a %s campaign', async (status) => {
    const { d1, db, env } = setup();
    d1.sqlite.prepare('UPDATE campaigns SET status = ?').run(status);
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status, failed_count: 0 }]);
    expect(rows(d1, 'SELECT status FROM campaign_recipients')).toEqual([{ status: 'queued' }]);
    expect(env.WEBHOOK_QUEUE.send).not.toHaveBeenCalled();
  });

  it('rolls back failure counters if recipient expiry fails and safely resumes', async () => {
    const { d1, db, env } = setup();
    d1.sqlite.exec(`CREATE TRIGGER reject_expiry BEFORE UPDATE OF status ON campaign_recipients
      WHEN NEW.status = 'failed' BEGIN SELECT RAISE(FAIL, 'Expiry unavailable'); END`);
    await expect(sweepStaleEmailRecipients(db, env, NOW)).rejects.toThrow();
    expect(rows(d1, 'SELECT failed_count FROM campaigns')).toEqual([{ failed_count: 0 }]);
    d1.sqlite.exec('DROP TRIGGER reject_expiry');
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'completed', failed_count: 1 }]);
  });

  it('retries completion after a previous sweep expired recipients but could not finish the campaign', async () => {
    const { d1, db, env } = setup();
    d1.sqlite.exec(`CREATE TRIGGER reject_completion BEFORE UPDATE OF status ON campaigns
      WHEN NEW.status = 'completed' BEGIN SELECT RAISE(FAIL, 'Completion unavailable'); END`);
    await expect(sweepStaleEmailRecipients(db, env, NOW)).rejects.toThrow();
    d1.sqlite.exec('DROP TRIGGER reject_completion');
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, 'SELECT status, failed_count FROM campaigns')).toEqual([{ status: 'completed', failed_count: 1 }]);
    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledOnce();
  });

  it('scans beyond one page even when earlier campaigns remain processing', async () => {
    const { d1, db, env, userId } = setup();
    for (let index = 0; index < 101; index++) {
      const campaignId = seedCampaign(d1, userId, { id: `a_${String(index).padStart(3, '0')}`, status: 'processing' });
      const batchId = seedBatch(d1, campaignId);
      const contact = seedContact(d1, userId, { email: `page${index}@example.com` });
      seedRecipient(d1, campaignId, batchId, contact);
    }
    await sweepStaleEmailRecipients(db, env, NOW);
    expect(rows(d1, "SELECT status FROM campaigns WHERE id = 'camp_1'")).toEqual([{ status: 'completed' }]);
    expect(rows(d1, "SELECT count(*) AS total FROM campaigns WHERE status = 'processing'")).toEqual([{ total: 101 }]);
  });
});
