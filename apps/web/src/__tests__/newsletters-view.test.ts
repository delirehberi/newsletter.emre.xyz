import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NostrNewsletterClient, type NewsletterItem } from '../lib/api';

describe('Newsletters Management and Draft Deletion API Suite', () => {
  const secretKey = new Uint8Array(32).fill(9);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('correctly constructs pagination, search, and status query parameters', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    const mockResponse = {
      success: true,
      data: {
        items: [
          {
            id: 'nl_draft_1',
            userId: 'user_1',
            title: 'Sovereign Publishing Draft',
            subtitle: 'Exploring NIP-23 and Lightning',
            editionNumber: 2,
            targetLanguage: 'en',
            modelTier: 'gemini-3.8-flash',
            templateSlug: 'atelier-magazine',
            status: 'draft',
            createdAt: 1710000000,
            updatedAt: 1710000000,
          },
        ] as NewsletterItem[],
        page: 2,
        limit: 10,
        total: 15,
      },
      timestamp: Date.now(),
    };

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue(mockResponse),
    });

    const result = await client.listNewsletters({
      page: 2,
      limit: 10,
      status: 'draft',
      search: 'Sovereign',
    });

    expect(result.success).toBe(true);
    expect(result.data?.items).toHaveLength(1);
    expect(result.data?.items[0]?.status).toBe('draft');
    expect(result.data?.total).toBe(15);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/newsletters?page=2&limit=10&status=draft&search=Sovereign',
      expect.objectContaining({
        method: 'GET',
      })
    );
  });

  it('supports legacy positional arguments for listNewsletters seamlessly', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { items: [], page: 1, limit: 5, total: 0 },
        timestamp: Date.now(),
      }),
    });

    const res = await client.listNewsletters(1, 5, 'ready');
    expect(res.success).toBe(true);
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/newsletters?page=1&limit=5&status=ready',
      expect.objectContaining({ method: 'GET' })
    );
  });

  it('deletes draft newsletter and returns deleted identifier', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { id: 'nl_to_delete' },
        message: 'Newsletter deleted successfully',
        timestamp: Date.now(),
      }),
    });

    const res = await client.deleteNewsletter('nl_to_delete');
    expect(res.success).toBe(true);
    expect(res.data?.id).toBe('nl_to_delete');
    expect(globalThis.fetch).toHaveBeenCalledWith(
      'https://api.nostrnewsletter.com/api/newsletters/nl_to_delete',
      expect.objectContaining({ method: 'DELETE' })
    );
  });

  it('handles foreign key campaign conflict error gracefully when deleting newsletter', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: false,
      status: 409,
      json: vi.fn().mockResolvedValue({
        success: false,
        error: 'Cannot delete newsletter because it is linked to campaign "Weekly Dispatch #1". Please delete or reassign the campaign first.',
        timestamp: Date.now(),
      }),
    });

    const res = await client.deleteNewsletter('nl_in_campaign');
    expect(res.success).toBe(false);
    expect(res.error).toContain('linked to campaign');
  });
});
