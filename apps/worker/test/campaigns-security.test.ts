import { describe, it, expect, vi } from 'vitest';
import worker from '../src/index';
import {
  createMockDb,
  createTestEnv,
  createTestIdentity,
  signedJsonRequest,
} from './helpers/mock-env';

const PLATFORM_DOMAIN = 'mail.example.com';

function campaignQueryMocks(user: { id: string }, overrides: Record<string, any> = {}) {
  return {
    users: { findFirst: vi.fn().mockResolvedValue(user) },
    newsletters: {
      findFirst: vi.fn().mockResolvedValue({ id: 'nl_1', userId: user.id, title: 'Issue #1' }),
    },
    providerKeys: { findFirst: vi.fn().mockResolvedValue(null) },
    nostrProfiles: { findFirst: vi.fn().mockResolvedValue(null) },
    templates: { findFirst: vi.fn().mockResolvedValue({ id: 'tpl_1' }) },
    contacts: {
      findMany: vi.fn().mockResolvedValue([
        { id: 'con_1', email: 'reader@example.com', timezone: 'UTC', status: 'subscribed' },
      ]),
    },
    creditLedger: {
      findFirst: vi.fn().mockResolvedValue({ userId: user.id, balanceCredits: 1000, totalConsumed: 0 }),
    },
    campaigns: { findFirst: vi.fn().mockResolvedValue({ id: 'camp_new', batches: [] }) },
    ...overrides,
  };
}

describe('Security: campaign provider key ownership (IDOR)', () => {
  it('Security: campaign creation with a foreign providerKeyId returns 404', async () => {
    const { secretKey, user } = createTestIdentity();
    const { db, writes } = createMockDb(campaignQueryMocks(user));

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', secretKey, {
        newsletterId: 'nl_1',
        name: 'Hijack',
        providerKeyId: 'victim_provider_key',
      }),
      createTestEnv(db, { PLATFORM_EMAIL_DOMAIN: PLATFORM_DOMAIN }),
      {} as any
    );

    expect(res.status).toBe(404);
    const json = (await res.json()) as any;
    expect(json.error).toMatch(/provider key not found/i);
    expect(writes.inserts).toHaveLength(0);
    expect(writes.updates).toHaveLength(0);
  });

  it('Security: campaign estimate with a foreign providerKeyId returns 404', async () => {
    const { secretKey, user } = createTestIdentity();
    const { db } = createMockDb(campaignQueryMocks(user));

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns/estimate', 'POST', secretKey, {
        providerKeyId: 'victim_provider_key',
      }),
      createTestEnv(db, { PLATFORM_EMAIL_DOMAIN: PLATFORM_DOMAIN }),
      {} as any
    );

    expect(res.status).toBe(404);
  });
});

describe('Security: platform sender From address', () => {
  it('Security: custom fromEmail without provider key returns 400', async () => {
    const { secretKey, user } = createTestIdentity();
    const { db, writes } = createMockDb(campaignQueryMocks(user));

    const res = await worker.fetch(
      signedJsonRequest('/api/campaigns', 'POST', secretKey, {
        newsletterId: 'nl_1',
        name: 'Spoof',
        fromEmail: 'ceo@victim.com',
      }),
      createTestEnv(db, { PLATFORM_EMAIL_DOMAIN: PLATFORM_DOMAIN }),
      {} as any
    );

    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.error).toMatch(/requires a connected email provider/i);
    expect(writes.inserts).toHaveLength(0);
  });
});
