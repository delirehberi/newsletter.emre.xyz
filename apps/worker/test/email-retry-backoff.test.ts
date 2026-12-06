import { describe, expect, it, vi } from 'vitest';
import { processEmailQueueBatch } from '../src/queue/email-consumer';
import type { EmailJobMessage } from '../src/types';
import { createTestEnv } from './helpers/mock-env';
import { createSqliteTestDb, fakeQueueBatch } from './helpers/sqlite-d1';

const QUEUE = 'nostr-newsletter-email-queue';
const JOB: EmailJobMessage = {
  campaignId: 'campaign', userId: 'user', newsletterId: 'newsletter', templateId: 'template',
  fromEmail: 'creator@mail.example.com', fromName: 'Creator', subject: 'Issue #1', recipients: [],
};

describe('Email retry backoff', () => {
  it.each([[1, 60], [2, 120], [3, 240], [4, 480], [5, 960], [6, 1920], [7, 3600], [100, 3600]])(
    'delays attempt %i by %i seconds', async (attempts, delaySeconds) => {
      const { db } = createSqliteTestDb();
      vi.spyOn(db.query.campaigns, 'findFirst').mockRejectedValueOnce(new Error('Database unavailable'));
      const batch = fakeQueueBatch(QUEUE, [JOB]);
      batch.messages[0]!.attempts = attempts;
      await processEmailQueueBatch(batch, db, createTestEnv(db));
      expect(batch.messages[0]!.retry).toHaveBeenCalledWith({ delaySeconds });
      expect(batch.messages[0]!.ack).not.toHaveBeenCalled();
    }
  );

  it.each([
    { PUBLIC_BASE_URL: undefined },
    { APP_SECRET: undefined, ENVIRONMENT: 'production' },
  ])('backs off each configuration-failure message using its own attempt count', async (overrides) => {
    const { db } = createSqliteTestDb();
    const batch = fakeQueueBatch(QUEUE, [JOB, JOB]);
    batch.messages[1]!.attempts = 4;
    await processEmailQueueBatch(batch, db, createTestEnv(db, overrides));
    expect(batch.messages[0]!.retry).toHaveBeenCalledWith({ delaySeconds: 60 });
    expect(batch.messages[1]!.retry).toHaveBeenCalledWith({ delaySeconds: 480 });
  });
});
