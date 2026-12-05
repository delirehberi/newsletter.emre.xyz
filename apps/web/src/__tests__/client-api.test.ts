import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NostrNewsletterClient, MAX_CONTACTS_PER_IMPORT } from '../lib/api';

describe('Web Client API Layer', () => {
  const secretKey = new Uint8Array(32).fill(7);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('instantiates client and sends unauthenticated GET request', async () => {
    const client = new NostrNewsletterClient({ baseUrl: 'https://api.nostrnewsletter.com' });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        status: 'ok',
        service: 'nostr-newsletter-worker',
      }),
    });

    const health = await client.getHealth();
    expect(health.data?.status ?? (health as any).status).toBe('ok');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/health',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('signs authenticated requests with NIP-98 Authorization header using secret key', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { balanceCredits: 100 },
        timestamp: Date.now(),
      }),
    });

    const balanceRes = await client.getBalance();
    expect(balanceRes.success).toBe(true);

    const callArgs = (globalThis.fetch as any).mock.calls[0];
    const headers = callArgs[1].headers;
    expect(headers.Authorization).toBeDefined();
    expect(headers.Authorization.startsWith('Nostr ')).toBe(true);
  });

  it('signs authenticated requests with NIP-07 signEvent function', async () => {
    const mockSignEvent = vi.fn().mockImplementation(async (template) => ({
      ...template,
      id: 'mock_id',
      pubkey: 'mock_pubkey',
      sig: 'mock_sig',
    }));

    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      signEvent: mockSignEvent,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { balanceCredits: 500 },
        timestamp: Date.now(),
      }),
    });

    const balanceRes = await client.getBalance();
    expect(balanceRes.success).toBe(true);
    expect(mockSignEvent).toHaveBeenCalled();

    const callArgs = (globalThis.fetch as any).mock.calls[0];
    const headers = callArgs[1].headers;
    expect(headers.Authorization).toBeDefined();
    expect(headers.Authorization.startsWith('Nostr ')).toBe(true);
  });

  it('throws helpful error if auth requested but no secret key or signer is available', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => null,
    });

    await expect(client.getBalance()).rejects.toThrow(/no secret key or signer is available/i);
  });

  it('sends authenticated updateProvider request with sender details and config', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: {
          id: 'prov_123',
          provider: 'resend',
          fromName: 'Updated Sender',
          fromEmail: 'newsletter@example.com',
          replyTo: 'reply@example.com',
          isDefault: true,
          verified: false,
        },
        timestamp: Date.now(),
      }),
    });

    const res = await client.updateProvider('prov_123', {
      fromName: 'Updated Sender',
      fromEmail: 'newsletter@example.com',
      replyTo: 'reply@example.com',
      isDefault: true,
      config: { apiKey: 're_new_secret' },
    });

    expect(res.success).toBe(true);
    expect(res.data?.fromName).toBe('Updated Sender');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/providers/prov_123',
      expect.objectContaining({
        method: 'PUT',
        body: JSON.stringify({
          fromName: 'Updated Sender',
          fromEmail: 'newsletter@example.com',
          replyTo: 'reply@example.com',
          isDefault: true,
          config: { apiKey: 're_new_secret' },
        }),
      })
    );
  });

  it('sends authenticated verifyProvider request', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: {
          id: 'prov_123',
          verified: true,
          message: 'Provider verified successfully',
        },
        timestamp: Date.now(),
      }),
    });

    const res = await client.verifyProvider('prov_123');
    expect(res.success).toBe(true);
    expect(res.data?.verified).toBe(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/providers/prov_123/verify',
      expect.objectContaining({
        method: 'POST',
      })
    );
  });

  it('compiles distinct email layouts for all four template slugs', async () => {
    const { compileNewsletter } = await import('@nostr-newsletter/templates');
    const slugs = ['atelier-magazine', 'terminal-signal', 'bento-workbench', 'riso-indie'] as const;

    const baseContext = {
      creatorName: 'Test Creator',
      creatorNpub: 'npub1test123',
      editionNumber: 1,
      issueTitle: 'Layout Verification Issue',
      unsubscribeUrl: 'https://example.com/unsub',
      currentYear: 2026,
    };

    for (const slug of slugs) {
      const result = compileNewsletter(slug, baseContext);
      expect(result.html).toBeDefined();
      expect(result.html.length).toBeGreaterThan(100);
      expect(result.text).toBeDefined();
      expect(result.subject).toBe('Layout Verification Issue');
    }
  });

  it('sends authenticated listNewsletters request with search and status params', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: {
          items: [
            {
              id: 'nl_1',
              title: 'Decentralized Bitcoin Digest',
              editionNumber: 1,
              status: 'ready',
              createdAt: 1700000000,
              updatedAt: 1700000000,
            },
          ],
          page: 1,
          limit: 10,
          total: 1,
        },
        timestamp: Date.now(),
      }),
    });

    const res = await client.listNewsletters({
      page: 1,
      limit: 10,
      status: 'ready',
      search: 'Bitcoin',
    });

    expect(res.success).toBe(true);
    expect(res.data?.items).toHaveLength(1);
    expect(res.data?.total).toBe(1);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/newsletters?page=1&limit=10&status=ready&search=Bitcoin',
      expect.objectContaining({
        method: 'GET',
      })
    );
  });

  it('sends authenticated deleteNewsletter request', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { id: 'nl_123' },
        message: 'Newsletter deleted successfully',
        timestamp: Date.now(),
      }),
    });

    const res = await client.deleteNewsletter('nl_123');
    expect(res.success).toBe(true);
    expect(res.data?.id).toBe('nl_123');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/newsletters/nl_123',
      expect.objectContaining({
        method: 'DELETE',
      })
    );
  });

  it('posts importContacts to /api/contacts/batch with worker-aligned payload and response shape (NOS-2)', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: {
          importedCount: 2,
          skippedCount: 0,
          suppressedCount: 0,
          totalProcessed: 2,
        },
        timestamp: Date.now(),
      }),
    });

    const res = await client.importContacts([
      { email: 'alice@example.com', firstName: 'Alice', lastName: 'Satoshi', timezone: 'Europe/London', tagIds: ['tag_1'] },
      { email: 'bob@example.com', name: 'Bob Builder', timezone: 'America/New_York' },
    ]);

    expect(res.success).toBe(true);
    expect(res.data).toEqual({
      importedCount: 2,
      skippedCount: 0,
      suppressedCount: 0,
      totalProcessed: 2,
    });
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/contacts/batch',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          contacts: [
            { email: 'alice@example.com', name: 'Alice Satoshi', timezone: 'Europe/London', tagIds: ['tag_1'] },
            { email: 'bob@example.com', name: 'Bob Builder', timezone: 'America/New_York' },
          ],
        }),
      })
    );
  });

  it('chunks importContacts requests larger than MAX_CONTACTS_PER_IMPORT and aggregates counts (NOS-2)', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    const total = MAX_CONTACTS_PER_IMPORT + 250;
    const contacts = Array.from({ length: total }, (_, i) => ({
      email: `user${i}@example.com`,
      firstName: `User${i}`,
      timezone: 'UTC',
    }));

    globalThis.fetch = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({
          success: true,
          data: {
            importedCount: 990,
            skippedCount: 10,
            suppressedCount: 2,
            totalProcessed: MAX_CONTACTS_PER_IMPORT,
          },
          timestamp: Date.now(),
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: vi.fn().mockResolvedValue({
          success: true,
          data: {
            importedCount: 245,
            skippedCount: 5,
            suppressedCount: 1,
            totalProcessed: 250,
          },
          timestamp: Date.now(),
        }),
      });

    const res = await client.importContacts(contacts);
    expect(res.success).toBe(true);
    expect(res.data).toEqual({
      importedCount: 1235,
      skippedCount: 15,
      suppressedCount: 3,
      totalProcessed: total,
    });
    expect(globalThis.fetch).toHaveBeenCalledTimes(2);

    const firstBody = JSON.parse((globalThis.fetch as any).mock.calls[0][1].body);
    const secondBody = JSON.parse((globalThis.fetch as any).mock.calls[1][1].body);
    expect(firstBody.contacts).toHaveLength(MAX_CONTACTS_PER_IMPORT);
    expect(secondBody.contacts).toHaveLength(250);
  });
});
