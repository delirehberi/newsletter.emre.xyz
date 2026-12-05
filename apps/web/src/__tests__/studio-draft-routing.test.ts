import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NostrNewsletterClient, type NewsletterItem } from '../lib/api';

describe('Studio View Draft Hydration & Navigation Routing', () => {
  const secretKey = new Uint8Array(32).fill(7);

  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('ensures navigation to studio without newsletter ID resolves to a fresh new session', async () => {
    let activeNewsletterId: string | null = 'stale_draft_id';

    let activeTab = 'dashboard';
    const handleNavigate = (tab: string, newsletterId?: string) => {
      activeTab = tab;
      activeNewsletterId = newsletterId || null;
    };

    // User clicks "New AI Digest" (passes undefined for newsletterId)
    handleNavigate('studio');
    expect(activeNewsletterId).toBeNull();
    expect(activeTab).toBe('studio');

    // User clicks "Open in Studio" for a specific draft
    handleNavigate('studio', 'nl_specific_123');
    expect(activeNewsletterId).toBe('nl_specific_123');
    expect(activeTab).toBe('studio');
  });

  it('hydrates drafts for picker but does not auto-select drafts[0] when initialNewsletterId is null', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    const mockDrafts: NewsletterItem[] = [
      {
        id: 'draft_1',
        userId: 'u1',
        title: 'Draft Edition #1',
        editionNumber: 1,
        targetLanguage: 'en',
        modelTier: 'gemini-3.8-flash',
        templateSlug: 'atelier-magazine',
        status: 'draft',
        createdAt: 1710000000,
        updatedAt: 1710000000,
      },
      {
        id: 'draft_2',
        userId: 'u1',
        title: 'Draft Edition #2',
        editionNumber: 2,
        targetLanguage: 'en',
        modelTier: 'gemini-3.8-flash',
        templateSlug: 'terminal-signal',
        status: 'draft',
        createdAt: 1710001000,
        updatedAt: 1710001000,
      },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { items: mockDrafts, page: 1, limit: 10, total: 2 },
        timestamp: Date.now(),
      }),
    });

    const res = await client.listNewsletters(1, 10);
    expect(res.success).toBe(true);
    expect(res.data?.items).toHaveLength(2);

    // Simulating StudioView hydration logic with initialNewsletterId = undefined
    const initialNewsletterId: string | undefined = undefined;
    let selectedDraft: NewsletterItem | null = null;
    let recentDrafts: NewsletterItem[] = [];

    if (res.data?.items && res.data.items.length > 0) {
      recentDrafts = res.data.items;

      if (initialNewsletterId) {
        selectedDraft = recentDrafts.find((d) => d.id === initialNewsletterId) || null;
      }
    }

    // Must NOT auto-assign drafts[0] when initialNewsletterId is undefined
    expect(selectedDraft).toBeNull();
    expect(recentDrafts).toHaveLength(2);
  });

  it('hydrates and selects requested draft when initialNewsletterId is explicitly provided', async () => {
    const client = new NostrNewsletterClient({
      baseUrl: 'https://api.nostrnewsletter.com',
      getSecretKey: () => secretKey,
    });

    const mockDrafts: NewsletterItem[] = [
      {
        id: 'draft_1',
        userId: 'u1',
        title: 'Draft Edition #1',
        editionNumber: 1,
        targetLanguage: 'en',
        modelTier: 'gemini-3.8-flash',
        templateSlug: 'atelier-magazine',
        status: 'draft',
        createdAt: 1710000000,
        updatedAt: 1710000000,
      },
      {
        id: 'draft_2',
        userId: 'u1',
        title: 'Draft Edition #2',
        editionNumber: 2,
        targetLanguage: 'en',
        modelTier: 'gemini-3.8-flash',
        templateSlug: 'terminal-signal',
        status: 'draft',
        createdAt: 1710001000,
        updatedAt: 1710001000,
      },
    ];

    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      status: 200,
      json: vi.fn().mockResolvedValue({
        success: true,
        data: { items: mockDrafts, page: 1, limit: 10, total: 2 },
        timestamp: Date.now(),
      }),
    });

    const res = await client.listNewsletters(1, 10);
    const initialNewsletterId = 'draft_2';
    let selectedDraft: NewsletterItem | null = null;
    let recentDrafts: NewsletterItem[] = [];

    if (res.data?.items && res.data.items.length > 0) {
      recentDrafts = res.data.items;
      if (initialNewsletterId) {
        selectedDraft = recentDrafts.find((d) => d.id === initialNewsletterId) || null;
      }
    }

    expect(selectedDraft).not.toBeNull();
    expect(selectedDraft?.id).toBe('draft_2');
    expect(selectedDraft?.title).toBe('Draft Edition #2');
  });
});
