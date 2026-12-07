import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { zonedLocalTimeToUtc } from '@nostr-newsletter/core';
import {
  DISPATCH_LEASE_SECONDS,
  EMAIL_JOB_CHUNK_SIZE,
  dispatchDueCampaignBatches,
  runHourlyCampaignDispatcher,
} from '../src/cron/dispatcher';
import type { EmailJobMessage } from '../src/types';
import { createTestEnv } from './helpers/mock-env';
import {
  createSqliteTestDb,
  seedUser,
  seedContact,
  seedNewsletter,
  seedTemplate,
  seedCampaign,
  seedBatch,
  seedRecipient,
  rows,
} from './helpers/sqlite-d1';

const NOW_MS = 1_800_000_000_000;

function setup(recipientCount: number) {
  const { d1, db } = createSqliteTestDb();
  const { id: userId } = seedUser(d1, { id: 'user_1' });
  seedNewsletter(d1, userId);
  seedTemplate(d1);
  const campaignId = seedCampaign(d1, userId, { status: 'scheduled' });
  const batchId = seedBatch(d1, campaignId, { id: 'batch_1', targetDispatchTimeUtc: NOW_MS / 1000 - 60 });

  d1.sqlite.exec('BEGIN');
  for (let i = 0; i < recipientCount; i++) {
    const contact = seedContact(d1, userId, { id: `con_${i}`, email: `reader${i}@example.com` });
    seedRecipient(d1, campaignId, batchId, contact, { id: `rec_${i}` });
  }
  d1.sqlite.exec('COMMIT');
  return { d1, db, campaignId, batchId };
}

function enqueuedRecipientIds(calls: unknown[][]): string[] {
  return calls.flatMap(([jobs]) => (jobs as MessageSendRequest<EmailJobMessage>[])
    .flatMap(({ body }) => body.recipients.map((recipient) => recipient.recipientId)));
}

function statusCounts(d1: ReturnType<typeof setup>['d1']) {
  return rows<{ status: string; n: number }>(
    d1,
    'SELECT status, COUNT(*) AS n FROM campaign_recipients GROUP BY status ORDER BY status'
  );
}

describe('Hourly dispatcher (T8)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_MS);
  });
  afterEach(() => vi.useRealTimers());

  it('a batch with 1200 recipients enqueues one job per EMAIL_JOB_CHUNK_SIZE covering all of them', async () => {
    const { d1, db } = setup(1200);
    const env = createTestEnv(db);

    const result = await runHourlyCampaignDispatcher(db, env, NOW_MS);

    expect(result).toEqual({ dispatchedBatches: 1, enqueuedMessages: Math.ceil(1200 / EMAIL_JOB_CHUNK_SIZE) });
    expect(env.EMAIL_QUEUE.sendBatch).toHaveBeenCalledTimes(3);
    const ids = enqueuedRecipientIds(env.EMAIL_QUEUE.sendBatch.mock.calls);
    expect(ids).toHaveLength(1200);
    expect(new Set(ids).size).toBe(1200);
    expect(statusCounts(d1)).toEqual([{ status: 'queued', n: 1200 }]);
    expect(rows(d1, 'SELECT DISTINCT queued_at FROM campaign_recipients')).toEqual([{ queued_at: NOW_MS / 1000 }]);
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'queued' }]);
    expect(rows(d1, 'SELECT status FROM campaigns')).toEqual([{ status: 'processing' }]);
  });

  it('running again does not enqueue anyone twice', async () => {
    const { db } = setup(120);
    const env = createTestEnv(db);

    await runHourlyCampaignDispatcher(db, env, NOW_MS);
    await runHourlyCampaignDispatcher(db, env, NOW_MS + 3_600_000);

    expect(env.EMAIL_QUEUE.sendBatch).toHaveBeenCalledOnce();
    expect(new Set(enqueuedRecipientIds(env.EMAIL_QUEUE.sendBatch.mock.calls)).size).toBe(120);
  });

  it('does not redispatch uncertain queue acceptance on the next run', async () => {
    const { d1, db } = setup(600);
    let calls = 0;
    const send = vi.fn(async () => {
      calls++;
      if (calls === 2) throw new Error('Queue acceptance unknown');
    });
    const env = createTestEnv(db, { EMAIL_QUEUE: { sendBatch: send } });

    await expect(runHourlyCampaignDispatcher(db, env, NOW_MS)).resolves.toEqual({ dispatchedBatches: 0, enqueuedMessages: 0 });
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'dispatching' }]);
    expect(statusCounts(d1)).toEqual([{ status: 'queued', n: 600 }]);

    vi.setSystemTime(NOW_MS + 3_600_000);
    const result = await runHourlyCampaignDispatcher(db, env, NOW_MS + 3_600_000);
    expect(result.enqueuedMessages).toBe(0);
    expect(statusCounts(d1)).toEqual([{ status: 'queued', n: 600 }]);
    const delivered = enqueuedRecipientIds(send.mock.calls);
    expect(delivered).toHaveLength(600);
    expect(new Set(delivered).size).toBe(600);
  });

  it('emits campaign.started once when several batches of a campaign are due together', async () => {
    const { d1, db, campaignId } = setup(1);
    seedBatch(d1, campaignId, { id: 'batch_2', targetDispatchTimeUtc: NOW_MS / 1000 - 60 });
    d1.sqlite
      .prepare(
        "INSERT INTO webhooks (id, user_id, url, secret, events, is_active, created_at, updated_at) VALUES ('wh_1', 'user_1', 'https://hooks.example.com', 's', '[\"campaign.started\"]', 1, 0, 0)"
      )
      .run();
    const env = createTestEnv(db);

    await runHourlyCampaignDispatcher(db, env, NOW_MS);

    expect(env.WEBHOOK_QUEUE.send).toHaveBeenCalledTimes(1);
    // batch_2 has no recipients, so it completes immediately instead of waiting forever.
    expect(rows(d1, "SELECT status FROM campaign_batches WHERE id = 'batch_2'")).toEqual([{ status: 'completed' }]);
  });

  it('ignores batches that are not due yet or belong to a cancelled campaign', async () => {
    const { d1, db } = setup(5);
    d1.sqlite.prepare("UPDATE campaigns SET status = 'cancelled'").run();
    const env = createTestEnv(db);

    const result = await runHourlyCampaignDispatcher(db, env, NOW_MS);
    expect(result).toEqual({ dispatchedBatches: 0, enqueuedMessages: 0 });
    expect(env.EMAIL_QUEUE.sendBatch).not.toHaveBeenCalled();
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'failed' }]);
  });

  it('continues dispatching later batches after a poison batch', async () => {
    const { d1, db, campaignId } = setup(1);
    const batchId = seedBatch(d1, campaignId, { id: 'batch_2', targetDispatchTimeUtc: NOW_MS / 1000 });
    const contact = seedContact(d1, 'user_1', { email: 'other@example.com' });
    seedRecipient(d1, campaignId, batchId, contact);
    const sendBatch = vi.fn().mockRejectedValueOnce(new Error('Queue failure')).mockResolvedValue(undefined);
    const env = createTestEnv(db, { EMAIL_QUEUE: { sendBatch } });

    await expect(runHourlyCampaignDispatcher(db, env, NOW_MS)).resolves.toEqual({ dispatchedBatches: 1, enqueuedMessages: 1 });
    expect(sendBatch).toHaveBeenCalledTimes(2);
    expect(rows(d1, "SELECT status FROM campaign_batches WHERE id = 'batch_2'")).toEqual([{ status: 'queued' }]);
  });

  it('does not let an overlapping run acquire a live dispatch lease', async () => {
    const { d1, db } = setup(600);
    const env = createTestEnv(db);
    env.EMAIL_QUEUE.sendBatch.mockImplementationOnce(async () => {
      expect(rows(d1, "SELECT dispatch_lease_until FROM campaign_batches")).toEqual([
        { dispatch_lease_until: NOW_MS / 1000 + DISPATCH_LEASE_SECONDS },
      ]);
      const result = await runHourlyCampaignDispatcher(db, env, NOW_MS);
      expect(result).toEqual({ dispatchedBatches: 0, enqueuedMessages: 0 });
    });

    await runHourlyCampaignDispatcher(db, env, NOW_MS);
    const ids = enqueuedRecipientIds(env.EMAIL_QUEUE.sendBatch.mock.calls);
    expect(ids).toHaveLength(600);
    expect(new Set(ids).size).toBe(600);
    expect(rows(d1, 'SELECT dispatch_lease_until FROM campaign_batches')).toEqual([{ dispatch_lease_until: null }]);
  });

  it.each([null, NOW_MS / 1000])('reclaims abandoned dispatching batches with lease %s', async (lease) => {
    const { d1, db } = setup(1);
    d1.sqlite.prepare("UPDATE campaign_batches SET status = 'dispatching', dispatch_lease_until = ?").run(lease);
    const env = createTestEnv(db);

    expect(await runHourlyCampaignDispatcher(db, env, NOW_MS)).toEqual({ dispatchedBatches: 1, enqueuedMessages: 1 });
    expect(statusCounts(d1)).toEqual([{ status: 'queued', n: 1 }]);
  });

  it('fences an expired owner before reserving its next page', async () => {
    const { d1, db } = setup(600);
    const env = createTestEnv(db);
    env.EMAIL_QUEUE.sendBatch.mockImplementationOnce(async () => {
      vi.setSystemTime(NOW_MS + DISPATCH_LEASE_SECONDS * 1000);
    });

    await runHourlyCampaignDispatcher(db, env, NOW_MS);
    expect(statusCounts(d1)).toEqual([{ status: 'pending', n: 100 }, { status: 'queued', n: 500 }]);
    await runHourlyCampaignDispatcher(db, env, Date.now());
    const ids = enqueuedRecipientIds(env.EMAIL_QUEUE.sendBatch.mock.calls);
    expect(ids).toHaveLength(600);
    expect(new Set(ids).size).toBe(600);
  });

  it('stops reserving when the campaign is cancelled mid-dispatch and fails the batch next run', async () => {
    const { d1, db } = setup(600);
    const env = createTestEnv(db);
    env.EMAIL_QUEUE.sendBatch.mockImplementationOnce(async () => {
      d1.sqlite.exec("UPDATE campaigns SET status = 'cancelled'");
    });

    await expect(runHourlyCampaignDispatcher(db, env, NOW_MS)).resolves.toEqual({ dispatchedBatches: 0, enqueuedMessages: 0 });
    expect(env.EMAIL_QUEUE.sendBatch).toHaveBeenCalledOnce();
    expect(statusCounts(d1)).toEqual([{ status: 'pending', n: 100 }, { status: 'queued', n: 500 }]);

    await runHourlyCampaignDispatcher(db, env, NOW_MS + 3_600_000);
    expect(env.EMAIL_QUEUE.sendBatch).toHaveBeenCalledOnce();
    expect(rows(d1, 'SELECT status, dispatch_lease_until FROM campaign_batches')).toEqual([
      { status: 'failed', dispatch_lease_until: null },
    ]);
  });

  it('completes an empty campaign after contact deletion', async () => {
    const { d1, db } = setup(1);
    d1.sqlite.exec('DELETE FROM contacts');
    const env = createTestEnv(db);

    await runHourlyCampaignDispatcher(db, env, NOW_MS);
    expect(rows(d1, 'SELECT status FROM campaigns')).toEqual([{ status: 'completed' }]);
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'completed' }]);
    expect(env.EMAIL_QUEUE.sendBatch).not.toHaveBeenCalled();
  });

  it('does not complete a batch whose recipient is being sent', async () => {
    const { d1, db } = setup(1);
    d1.sqlite.exec("UPDATE campaign_recipients SET status = 'sending'");
    const env = createTestEnv(db);

    await runHourlyCampaignDispatcher(db, env, NOW_MS);
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'queued' }]);
    expect(rows(d1, 'SELECT status FROM campaigns')).toEqual([{ status: 'processing' }]);
  });
});

describe('Campaign-scoped dispatch and fractional UTC offsets', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(NOW_MS);
  });
  afterEach(() => vi.useRealTimers());

  it('dispatches only the requested campaign and leaves other due batches for the cron', async () => {
    const { d1, db, campaignId } = setup(3);
    const otherCampaignId = seedCampaign(d1, 'user_1', { id: 'camp_other', status: 'scheduled' });
    const otherBatchId = seedBatch(d1, otherCampaignId, { id: 'batch_other', targetDispatchTimeUtc: NOW_MS / 1000 - 60 });
    const contact = seedContact(d1, 'user_1', { id: 'con_other', email: 'other@example.com' });
    seedRecipient(d1, otherCampaignId, otherBatchId, contact, { id: 'rec_other' });
    const env = createTestEnv(db);

    const result = await dispatchDueCampaignBatches(db, env, NOW_MS / 1000, campaignId);

    expect(result).toEqual({ dispatchedBatches: 1, enqueuedMessages: 1 });
    expect(rows(d1, "SELECT status FROM campaign_batches WHERE id = 'batch_other'")).toEqual([{ status: 'pending' }]);
  });

  it.each([
    ['Asia/Kolkata', 2027, 1, 15, 8, '2027-01-15T02:30:00.000Z'],
    ['Asia/Kathmandu', 2027, 1, 15, 8, '2027-01-15T02:15:00.000Z'],
    ['Australia/Adelaide', 2027, 1, 15, 8, '2027-01-14T21:30:00.000Z'],
  ])(
    '%s batch waits for its local target and is dispatched by the 15-minute run at that instant',
    async (timezone, year, month, day, hour, expectedUtc) => {
      const targetMs = zonedLocalTimeToUtc(timezone, year, month, day, hour);
      expect(new Date(targetMs).toISOString()).toBe(expectedUtc);

      const { d1, db } = setup(1);
      d1.sqlite
        .prepare('UPDATE campaign_batches SET timezone = ?, target_dispatch_time_utc = ?')
        .run(timezone, targetMs / 1000);
      const env = createTestEnv(db);

      vi.setSystemTime(targetMs - 15 * 60_000);
      await expect(runHourlyCampaignDispatcher(db, env, Date.now())).resolves.toEqual({
        dispatchedBatches: 0,
        enqueuedMessages: 0,
      });

      vi.setSystemTime(targetMs);
      await expect(runHourlyCampaignDispatcher(db, env, Date.now())).resolves.toEqual({
        dispatchedBatches: 1,
        enqueuedMessages: 1,
      });
    }
  );
});
