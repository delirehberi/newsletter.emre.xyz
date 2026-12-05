import { describe, it, expect, vi } from 'vitest';
import { buildUnsubscribeUrl, signUnsubscribeToken } from '@nostr-newsletter/core';
import worker from '../src/index';
import { TEST_APP_SECRET, createMockDb, createTestEnv } from './helpers/mock-env';

describe('Security: public unsubscribe endpoint signature check', () => {
  function unsubscribeDb() {
    return createMockDb({
      contacts: {
        findFirst: vi.fn().mockResolvedValue({ id: 'con_1', userId: 'user_1', email: 'bob@example.com' }),
      },
      unsubscribes: { findFirst: vi.fn().mockResolvedValue(null) },
    });
  }

  it('Security: public unsubscribe rejects a bad signature (GET and POST)', async () => {
    for (const method of ['GET', 'POST']) {
      const { db, writes } = unsubscribeDb();
      const url = buildUnsubscribeUrl('http://localhost', 'con_1', 'camp_1', 'f'.repeat(64));
      const res = await worker.fetch(new Request(url, { method }), createTestEnv(db), {} as any);
      expect(res.status).toBe(403);
      expect(writes.updates).toHaveLength(0);
      expect(writes.inserts).toHaveLength(0);
    }
  });

  it('Security: public unsubscribe rejects an unsigned link', async () => {
    const { db, writes } = unsubscribeDb();
    const res = await worker.fetch(
      new Request('http://localhost/api/public/unsubscribe?id=con_1', { method: 'POST' }),
      createTestEnv(db),
      {} as any
    );
    expect(res.status).toBe(403);
    expect(writes.updates).toHaveLength(0);
  });

  it('unsubscribes the contact when the signature is valid', async () => {
    const { db, writes } = unsubscribeDb();
    const sig = await signUnsubscribeToken('con_1', 'camp_1', TEST_APP_SECRET);
    const url = buildUnsubscribeUrl('http://localhost', 'con_1', 'camp_1', sig);
    const res = await worker.fetch(new Request(url, { method: 'POST' }), createTestEnv(db), {} as any);

    expect(res.status).toBe(200);
    expect(writes.updates.some((u: any) => u.set?.status === 'unsubscribed')).toBe(true);
    expect(writes.inserts.some((i: any) => i.values?.campaignId === 'camp_1')).toBe(true);
  });
});
