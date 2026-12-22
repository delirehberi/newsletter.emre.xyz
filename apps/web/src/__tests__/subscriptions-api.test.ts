import { afterEach, describe, expect, it, vi } from 'vitest';
import { NostrNewsletterClient } from '../lib/api';
import { recordSubscriptionZap } from '../lib/subscriptions-api';

const SECRET_KEY = new Uint8Array(32).fill(7);
const API = 'https://api.example.com';

function apiClient(data: unknown) {
  const fetch = vi.fn<typeof globalThis.fetch>().mockImplementation(async () => Response.json({ success: true, data }));
  vi.stubGlobal('fetch', fetch);
  const client = new NostrNewsletterClient({ baseUrl: API, getSecretKey: () => SECRET_KEY });
  return { client, fetch };
}

afterEach(() => vi.unstubAllGlobals());

describe('Paid subscription API client', () => {
  it('authenticates the receipt request and sends the complete signed event unchanged', async () => {
    const { client, fetch } = apiClient({ expiresAt: 1_800_000_000 });
    const body = { contactId: 'subscriber', receipt: { kind: 9735, tags: [['description', '{"content":"Zap"}']] } };
    await expect(recordSubscriptionZap(client, 'tier', body)).resolves.toEqual({ expiresAt: 1_800_000_000 });
    expect(fetch).toHaveBeenCalledWith(`${API}/api/subscriptions/tiers/tier/receipts`, expect.objectContaining({
      method: 'POST',
      headers: expect.objectContaining({ Authorization: expect.stringMatching(/^Nostr /) }),
      body: JSON.stringify(body),
    }));
  });
});
