import { afterEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import worker from '../src/index';
import { EMAIL_JOB_CHUNK_SIZE } from '../src/cron/dispatcher';
import {
  D1_QUERIES_PER_INVOCATION,
  maxQueriesPerEmailJob,
  processEmailQueueBatch,
} from '../src/queue/email-consumer';
import { MAX_CAMPAIGN_RECIPIENTS } from '../src/routes/campaigns';
import type { EmailJobMessage } from '../src/types';
import { createTestEnv, signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import {
  createSqliteTestDb,
  fakeQueueBatch,
  insertRow,
  rows,
  seedBatch,
  seedCampaign,
  seedNewsletter,
  seedTemplate,
  seedUser,
  type SqliteD1,
} from './helpers/sqlite-d1';

const EMAIL_QUEUE = 'nostr-newsletter-email-queue';
const WRANGLER_CONFIG = join(dirname(fileURLToPath(import.meta.url)), '../wrangler.jsonc');
const HARD_BOUNCE = '550 5.1.1 user unknown';

/** Reads the email consumer's `max_batch_size` from wrangler.jsonc (full-line comments allowed). */
function emailConsumerMaxBatchSize(): number {
  const json = readFileSync(WRANGLER_CONFIG, 'utf8')
    .split('\n')
    .filter((line) => !line.trim().startsWith('//'))
    .join('\n');
  const config = JSON.parse(json) as { queues: { consumers: Array<{ queue: string; max_batch_size: number }> } };
  const consumer = config.queues.consumers.find((c) => c.queue === EMAIL_QUEUE);
  if (!consumer) throw new Error(`No consumer for ${EMAIL_QUEUE} in wrangler.jsonc`);
  return consumer.max_batch_size;
}

/**
 * Logs D1 round trips the way the per-invocation limit counts them: every statement run on its own
 * is one query, and a whole `batch()` is one query however many statements it holds.
 */
function recordD1Queries(d1: SqliteD1): string[] {
  const log: string[] = [];
  const statementProto = Object.getPrototypeOf(d1.prepare('SELECT 1')) as {
    all: (this: { query: string }) => Promise<unknown>;
    raw: (this: { query: string }) => Promise<unknown>;
  };
  const all = statementProto.all;
  const raw = statementProto.raw;
  // `first()` and `run()` delegate to `all()`, so each statement run is logged exactly once.
  vi.spyOn(statementProto, 'all').mockImplementation(async function (this: { query: string }) {
    log.push(this.query);
    return all.call(this);
  });
  vi.spyOn(statementProto, 'raw').mockImplementation(async function (this: { query: string }) {
    log.push(this.query);
    return raw.call(this);
  });
  const batch = d1.batch.bind(d1);
  vi.spyOn(d1, 'batch').mockImplementation(async (statements) => {
    log.push(`batch(${statements.length})`);
    return batch(statements);
  });
  return log;
}

function setupConsumer(recipientCount: number) {
  const { d1, db } = createSqliteTestDb();
  const { id: userId } = seedUser(d1, { id: 'user_1' });
  seedNewsletter(d1, userId, 'nl_1', `<p>Hi</p><a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">Unsubscribe</a>`);
  seedTemplate(d1);
  const campaignId = seedCampaign(d1, userId, { status: 'processing' });
  const batchId = seedBatch(d1, campaignId, { id: 'batch_1', status: 'queued' });
  insertRow(d1, 'webhooks', {
    id: 'wh_1',
    user_id: userId,
    url: 'https://hooks.example.com/events',
    secret: 'test-webhook-secret',
    events: JSON.stringify(['email.bounced', 'campaign.completed']),
    is_active: 1,
    created_at: 1700000000,
    updated_at: 1700000000,
  });

  d1.sqlite.exec('BEGIN');
  const recipients: EmailJobMessage['recipients'] = [];
  for (let i = 0; i < recipientCount; i++) {
    const email = `reader${i}@example.com`;
    insertRow(d1, 'contacts', {
      id: `con_${i}`, user_id: userId, email, timezone: 'UTC', status: 'subscribed',
      created_at: 1700000000, updated_at: 1700000000,
    });
    insertRow(d1, 'campaign_recipients', {
      id: `rec_${i}`, campaign_id: campaignId, batch_id: batchId, contact_id: `con_${i}`, email, status: 'queued',
    });
    recipients.push({ recipientId: `rec_${i}`, contactId: `con_${i}`, email, timezone: 'UTC' });
  }
  d1.sqlite.exec('COMMIT');

  const jobFor = (slice: EmailJobMessage['recipients']): EmailJobMessage => ({
    campaignId,
    batchId,
    newsletterId: 'nl_1',
    templateId: 'tpl_1',
    providerKeyId: null,
    userId,
    fromEmail: 'creator@mail.example.com',
    fromName: 'Creator',
    subject: 'Issue #1',
    recipients: slice,
  });
  return { d1, db, recipients, jobFor };
}

/** Splits recipients into messages of EMAIL_JOB_CHUNK_SIZE, as the dispatcher does. */
function messagesOf(setup: ReturnType<typeof setupConsumer>): EmailJobMessage[] {
  const jobs: EmailJobMessage[] = [];
  for (let i = 0; i < setup.recipients.length; i += EMAIL_JOB_CHUNK_SIZE) {
    jobs.push(setup.jobFor(setup.recipients.slice(i, i + EMAIL_JOB_CHUNK_SIZE)));
  }
  return jobs;
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('D1 query budget: email consumer', () => {
  it('the configured consumer batch fits within D1 queries per invocation', () => {
    const maxBatchSize = emailConsumerMaxBatchSize();
    expect(EMAIL_JOB_CHUNK_SIZE).toBeLessThanOrEqual(90);
    expect(maxBatchSize * maxQueriesPerEmailJob(EMAIL_JOB_CHUNK_SIZE)).toBeLessThanOrEqual(D1_QUERIES_PER_INVOCATION);
  });

  it('a worst-case message (every recipient hard-bounces) stays within maxQueriesPerEmailJob', async () => {
    const setup = setupConsumer(EMAIL_JOB_CHUNK_SIZE);
    const send = vi.fn().mockRejectedValue(new Error(HARD_BOUNCE));
    const env = createTestEnv(setup.db, { EMAIL: { send } });
    const log = recordD1Queries(setup.d1);

    const delivery = fakeQueueBatch(EMAIL_QUEUE, messagesOf(setup));
    await processEmailQueueBatch(delivery, setup.db, env);

    expect(delivery.messages[0]!.ack).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledTimes(EMAIL_JOB_CHUNK_SIZE);
    expect(log.length).toBeLessThanOrEqual(maxQueriesPerEmailJob(EMAIL_JOB_CHUNK_SIZE));
    expect(rows(setup.d1, 'SELECT status, COUNT(*) AS n FROM campaign_recipients GROUP BY status')).toEqual([
      { status: 'failed', n: EMAIL_JOB_CHUNK_SIZE },
    ]);
    expect(rows(setup.d1, 'SELECT COUNT(*) AS n FROM suppressions')).toEqual([{ n: EMAIL_JOB_CHUNK_SIZE }]);
    expect(rows(setup.d1, `SELECT COUNT(*) AS n FROM contacts WHERE status = 'bounced'`)).toEqual([
      { n: EMAIL_JOB_CHUNK_SIZE },
    ]);
    expect(rows(setup.d1, 'SELECT status, failed_count FROM campaigns')).toEqual([
      { status: 'completed', failed_count: EMAIL_JOB_CHUNK_SIZE },
    ]);
    const events = env.WEBHOOK_QUEUE.send.mock.calls.map(([message]: [{ event: string }]) => message.event);
    expect(events.filter((event: string) => event === 'email.bounced')).toHaveLength(EMAIL_JOB_CHUNK_SIZE);
    expect(events.filter((event: string) => event === 'campaign.completed')).toHaveLength(1);
  });

  it('successful sends write their outcomes in one batch: queries do not grow with recipients', async () => {
    const counts: number[] = [];
    for (const size of [1, EMAIL_JOB_CHUNK_SIZE]) {
      const setup = setupConsumer(size);
      const send = vi.fn().mockResolvedValue(undefined);
      const log = recordD1Queries(setup.d1);

      await processEmailQueueBatch(
        fakeQueueBatch(EMAIL_QUEUE, messagesOf(setup)),
        setup.db,
        createTestEnv(setup.db, { EMAIL: { send } })
      );

      expect(send).toHaveBeenCalledTimes(size);
      expect(rows(setup.d1, 'SELECT status, COUNT(*) AS n FROM campaign_recipients GROUP BY status')).toEqual([
        { status: 'sent', n: size },
      ]);
      counts.push(log.length);
      vi.restoreAllMocks();
    }
    expect(counts[1]).toBe(counts[0]);
  });

  it('a full consumer batch of worst-case messages stays under the per-invocation limit', async () => {
    const maxBatchSize = emailConsumerMaxBatchSize();
    const setup = setupConsumer(maxBatchSize * EMAIL_JOB_CHUNK_SIZE);
    const send = vi.fn().mockRejectedValue(new Error(HARD_BOUNCE));
    const log = recordD1Queries(setup.d1);

    const delivery = fakeQueueBatch(EMAIL_QUEUE, messagesOf(setup));
    expect(delivery.messages).toHaveLength(maxBatchSize);
    await processEmailQueueBatch(delivery, setup.db, createTestEnv(setup.db, { EMAIL: { send } }));

    for (const message of delivery.messages) expect(message.ack).toHaveBeenCalledOnce();
    expect(log.length).toBeLessThanOrEqual(maxBatchSize * maxQueriesPerEmailJob(EMAIL_JOB_CHUNK_SIZE));
    expect(log.length).toBeLessThan(D1_QUERIES_PER_INVOCATION);
  });

  it('an unexpected error mid-chunk releases unsent claims so the retry sends them once', async () => {
    const setup = setupConsumer(3);
    const send = vi.fn().mockResolvedValue(undefined);
    const env = createTestEnv(setup.db, { EMAIL: { send } });
    const [job] = messagesOf(setup);
    // The second recipient's unsubscribe link cannot be signed: an unexpected error after the
    // first send but before the second recipient reaches the provider.
    const realSign = crypto.subtle.sign.bind(crypto.subtle);
    let signs = 0;
    const signing = vi.spyOn(crypto.subtle, 'sign').mockImplementation(async (...args: Parameters<SubtleCrypto['sign']>) => {
      signs++;
      if (signs === 2) throw new Error('Signing unavailable');
      return realSign(...args);
    });

    const first = fakeQueueBatch(EMAIL_QUEUE, [job!]);
    await processEmailQueueBatch(first, setup.db, env);
    signing.mockRestore();

    expect(first.messages[0]!.retry).toHaveBeenCalledOnce();
    expect(send).toHaveBeenCalledTimes(1);
    expect(rows(setup.d1, 'SELECT id, status FROM campaign_recipients ORDER BY id')).toEqual([
      { id: 'rec_0', status: 'sent' },
      { id: 'rec_1', status: 'queued' },
      { id: 'rec_2', status: 'queued' },
    ]);

    const retry = fakeQueueBatch(EMAIL_QUEUE, [job!]);
    await processEmailQueueBatch(retry, setup.db, env);

    expect(retry.messages[0]!.ack).toHaveBeenCalledOnce();
    expect(send.mock.calls.map(([message]) => message.to)).toEqual([
      'reader0@example.com',
      'reader1@example.com',
      'reader2@example.com',
    ]);
    expect(rows(setup.d1, 'SELECT sent_count FROM campaigns')).toEqual([{ sent_count: 3 }]);
  });
});

describe('D1 query budget: campaign creation', () => {
  function harness() {
    const h = createRouteHarness({ balanceCredits: 100_000, env: { PLATFORM_EMAIL_DOMAIN: 'mail.example.com' } });
    seedNewsletter(h.d1, h.userId);
    seedTemplate(h.d1);
    return h;
  }

  function seedAudience(h: ReturnType<typeof harness>, total: number) {
    h.d1.sqlite.exec('BEGIN');
    const insert = h.d1.sqlite.prepare(
      `INSERT INTO contacts (id, user_id, email, timezone, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'subscribed', 1700000000, 1700000000)`
    );
    for (let i = 0; i < total; i++) {
      insert.run(`con_${i}`, h.userId, `reader${i}@example.com`, i % 2 === 0 ? 'UTC' : 'Europe/Berlin');
    }
    h.d1.sqlite.exec('COMMIT');
  }

  async function create(h: ReturnType<typeof harness>) {
    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', h.secretKey, { newsletterId: 'nl_1', name: 'Issue' }),
      h.env,
      {} as any
    );
    return { res, json: (await res.json()) as any };
  }

  /** Statements that read contact rows for the audience (anything but the count). */
  function audienceLoads(log: string[]) {
    return log.filter((query) => /from "contacts"/.test(query) && !/count\(/.test(query));
  }

  it('counts an oversized audience and rejects it without loading its rows', async () => {
    const h = harness();
    seedAudience(h, MAX_CAMPAIGN_RECIPIENTS + 1);
    const log = recordD1Queries(h.d1);

    const { res, json } = await create(h);

    expect(res.status).toBe(400);
    expect(json.error).toContain(`${MAX_CAMPAIGN_RECIPIENTS + 1} recipients`);
    expect(log.some((query) => /count\(/.test(query) && /from "contacts"/.test(query))).toBe(true);
    expect(audienceLoads(log)).toEqual([]);
    expect(rows(h.d1, 'SELECT id FROM campaigns')).toHaveLength(0);
  });

  it('creation runs a constant, small number of queries however large the audience', async () => {
    const counts: number[] = [];
    for (const size of [20, 500]) {
      const h = harness();
      seedAudience(h, size);
      const log = recordD1Queries(h.d1);

      const { res } = await create(h);

      expect(res.status).toBe(200);
      expect(audienceLoads(log)).toHaveLength(1);
      expect(rows(h.d1, 'SELECT COUNT(*) AS n FROM campaign_recipients')).toEqual([{ n: size }]);
      counts.push(log.length);
      vi.restoreAllMocks();
    }
    expect(counts[1]).toBe(counts[0]);
    expect(counts[0]).toBeLessThan(50);
  });
});
