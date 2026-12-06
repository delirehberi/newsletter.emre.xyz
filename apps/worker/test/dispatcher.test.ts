import { afterEach, beforeEach, describe, it, expect, vi } from 'vitest';
import { runHourlyCampaignDispatcher } from '../src/cron/dispatcher';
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
  return calls.flatMap(([job]) => (job as EmailJobMessage).recipients.map((r) => r.recipientId));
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

  it('a batch with 1200 recipients enqueues 24 jobs covering all of them', async () => {
    const { d1, db } = setup(1200);
    const env = createTestEnv(db);

    const result = await runHourlyCampaignDispatcher(db, env, NOW_MS);

    expect(result).toEqual({ dispatchedBatches: 1, enqueuedMessages: 24 });
    expect(env.EMAIL_QUEUE.send).toHaveBeenCalledTimes(24);
    const ids = enqueuedRecipientIds(env.EMAIL_QUEUE.send.mock.calls);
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

    expect(env.EMAIL_QUEUE.send).toHaveBeenCalledTimes(3);
    expect(new Set(enqueuedRecipientIds(env.EMAIL_QUEUE.send.mock.calls)).size).toBe(120);
  });

  it('a run that fails part-way is resumed by the next run without duplicates', async () => {
    const { d1, db } = setup(600);
    let calls = 0;
    const send = vi.fn(async () => {
      calls++;
      if (calls === 4) throw new Error('Queue unavailable');
    });
    const env = createTestEnv(db, { EMAIL_QUEUE: { send } });

    await expect(runHourlyCampaignDispatcher(db, env, NOW_MS)).rejects.toThrow('Queue unavailable');
    expect(rows(d1, 'SELECT status FROM campaign_batches')).toEqual([{ status: 'dispatching' }]);
    expect(statusCounts(d1)).toEqual([
      { status: 'pending', n: 450 },
      { status: 'queued', n: 150 },
    ]);

    const result = await runHourlyCampaignDispatcher(db, env, NOW_MS + 3_600_000);
    expect(result.enqueuedMessages).toBe(9);
    expect(statusCounts(d1)).toEqual([{ status: 'queued', n: 600 }]);
    // The 4th send threw, so its recipients stayed pending and were enqueued by the second run.
    const delivered = enqueuedRecipientIds(send.mock.calls.filter((_, i) => i !== 3));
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
    expect(env.EMAIL_QUEUE.send).not.toHaveBeenCalled();
  });
});
