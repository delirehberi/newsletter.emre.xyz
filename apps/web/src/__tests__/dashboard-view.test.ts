import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NostrNewsletterClient } from '../lib/api';
import { loadDashboardOverview } from '../components/views/DashboardView';

const API_BASE_URL = 'https://api.nostrnewsletter.com';
const EDITION_TOTAL = 12;
const CAMPAIGN_TOTAL = 7;
const SUBSCRIBER_TOTAL = 30;
const DASHBOARD_PAGE_SIZE = 5;

function jsonResponse(data: unknown) {
  return {
    ok: true,
    status: 200,
    json: vi.fn().mockResolvedValue({ success: true, data, timestamp: Date.now() }),
  };
}

describe('Dashboard overview counts', () => {
  const secretKey = new Uint8Array(32).fill(7);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('reports API totals for editions, campaigns and subscribed contacts, not page lengths', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: API_BASE_URL,
      getSecretKey: () => secretKey,
    });

    // Each list endpoint returns a full page of DASHBOARD_PAGE_SIZE items while
    // the real total is larger, which is the case the cards used to miscount.
    const editionPage = Array.from({ length: DASHBOARD_PAGE_SIZE }, () => ({ id: 'nl_1' }));
    const campaignPage = Array.from({ length: DASHBOARD_PAGE_SIZE }, () => ({ id: 'cp_1' }));

    globalThis.fetch = vi.fn().mockImplementation(async (input: string) => {
      const url = String(input);
      if (url.includes('/api/newsletters')) {
        return jsonResponse({ items: editionPage, page: 1, limit: DASHBOARD_PAGE_SIZE, total: EDITION_TOTAL });
      }
      if (url.includes('/api/campaigns')) {
        return jsonResponse({ items: campaignPage, page: 1, limit: DASHBOARD_PAGE_SIZE, total: CAMPAIGN_TOTAL });
      }
      if (url.includes('/api/contacts')) {
        return jsonResponse({ items: [{ id: 'ct_1' }], page: 1, limit: 1, total: SUBSCRIBER_TOTAL });
      }
      throw new Error(`Unexpected request: ${url}`);
    });

    const overview = await loadDashboardOverview(client);

    expect(overview.newsletterTotal).toBe(EDITION_TOTAL);
    expect(overview.campaignTotal).toBe(CAMPAIGN_TOTAL);
    expect(overview.subscriberCount).toBe(SUBSCRIBER_TOTAL);
  });

  it('asks the contacts API only for subscribed contacts', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: API_BASE_URL,
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockImplementation(async (input: string) => {
      const url = String(input);
      if (url.includes('/api/contacts')) {
        return jsonResponse({ items: [], page: 1, limit: 1, total: 0 });
      }
      return jsonResponse({ items: [], page: 1, limit: DASHBOARD_PAGE_SIZE, total: 0 });
    });

    await loadDashboardOverview(client);

    const contactsCall = vi
      .mocked(globalThis.fetch)
      .mock.calls.map(([input]) => String(input))
      .find((url) => url.includes('/api/contacts'));
    expect(contactsCall).toBeDefined();
    const contactsQuery = new URL(contactsCall as string).searchParams;
    expect(contactsQuery.get('status')).toBe('subscribed');
    expect(contactsQuery.get('limit')).toBe('1');
  });

  it('rejects instead of showing zero counts when an overview request is unsuccessful', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: API_BASE_URL,
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockImplementation(async (input: string) => {
      const url = String(input);
      if (url.includes('/api/campaigns')) {
        return {
          ok: false,
          status: 503,
          json: vi.fn().mockResolvedValue({ success: false, error: 'Campaign service unavailable' }),
        };
      }
      return jsonResponse({ items: [], page: 1, limit: DASHBOARD_PAGE_SIZE, total: 0 });
    });

    await expect(loadDashboardOverview(client)).rejects.toThrow('Campaign service unavailable');
  });
});
