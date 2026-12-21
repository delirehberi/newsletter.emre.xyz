import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NostrNewsletterClient } from '../lib/api';

const BASE_URL = 'https://api.nostrnewsletter.com';
const EMPTY_PAGE_BODY = { success: true, data: { items: [], total: 0, page: 1, limit: 25 } };

function jsonResponse(body: unknown) {
  return {
    ok: true,
    status: 200,
    statusText: 'OK',
    json: vi.fn().mockResolvedValue(body),
  };
}

/** A fetch mock that never resolves on its own and rejects with AbortError once its signal aborts. */
function hangingFetchUntilAborted() {
  return vi.fn(
    (_input: RequestInfo | URL, init?: RequestInit): Promise<Response> =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')));
      })
  );
}

describe('List requests: pagination and cancellation', () => {
  const secretKey = new Uint8Array(32).fill(7);
  let client: NostrNewsletterClient;

  beforeEach(() => {
    vi.restoreAllMocks();
    client = new NostrNewsletterClient({ baseUrl: BASE_URL, getSecretKey: () => secretKey });
  });

  it('sends page and limit for contacts and forwards the abort signal to fetch', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(EMPTY_PAGE_BODY));
    const controller = new AbortController();

    await client.listContacts({ page: 3, limit: 25, search: 'ada', signal: controller.signal });

    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/api/contacts?page=3&limit=25&search=ada`);
    expect(init.signal).toBe(controller.signal);
  });

  it('rejects an in-flight contacts request once its signal is aborted', async () => {
    globalThis.fetch = hangingFetchUntilAborted();
    const controller = new AbortController();

    const pending = client.listContacts({ page: 1, limit: 25, signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends page and limit for campaigns and forwards the abort signal', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(EMPTY_PAGE_BODY));
    const controller = new AbortController();

    await client.listCampaigns(2, 20, controller.signal);

    const [url, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/api/campaigns?page=2&limit=20`);
    expect(init.signal).toBe(controller.signal);
  });

  it('forwards the abort signal from the object form of listNewsletters', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(EMPTY_PAGE_BODY));
    const controller = new AbortController();

    await client.listNewsletters({ page: 1, limit: 10, status: 'ready', signal: controller.signal });

    const [, init] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(init.signal).toBe(controller.signal);
  });

  it('rejects an in-flight ledger request once its signal is aborted', async () => {
    globalThis.fetch = hangingFetchUntilAborted();
    const controller = new AbortController();

    const pending = client.getLedger({ signal: controller.signal });
    controller.abort();

    await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('sends page and limit for the ledger', async () => {
    globalThis.fetch = vi.fn().mockResolvedValue(jsonResponse(EMPTY_PAGE_BODY));

    await client.getLedger({ page: 2, limit: 20 });

    const [url] = (globalThis.fetch as ReturnType<typeof vi.fn>).mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/api/billing/ledger?page=2&limit=20`);
  });
});
