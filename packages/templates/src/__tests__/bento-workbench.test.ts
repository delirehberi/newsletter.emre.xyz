import { describe, it, expect } from 'vitest';
import { renderBentoWorkbench, BentoWorkbenchTemplate } from '../templates/bento-workbench';
import type { NewsletterRenderContext } from '../types';

describe('Bento Workbench Template (Hallmark Modern-Minimal Modular Digest)', () => {
  const context: NewsletterRenderContext = {
    creatorName: 'Product Roundup',
    creatorAvatar: 'https://example.com/logo.png',
    creatorNpub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
    lightningAddress: 'tips@productroundup.com',
    editionNumber: 15,
    dateFormatted: 'September 24, 2026',
    issueTitle: 'Bento Weekly #15: Curated Tools & Frameworks',
    issueSubtitle: 'Modern web tooling, edge AI runtimes, and creator economy',
    unsubscribeUrl: 'https://example.com/unsub',
    currentYear: 2026,
    content: {
      issueTitle: 'Bento Weekly #15: Curated Tools & Frameworks',
      issueSubtitle: 'Modern web tooling, edge AI runtimes, and creator economy',
      editorialIntro: 'Welcome to this week’s curation of high-impact developer tools and creator products.',
      featuredArticles: [
        {
          id: 'art-1',
          title: 'Deploying Edge AI on Cloudflare Workers',
          summary: 'How Gemini Flash and Cloudflare Workers deliver sub-100ms structured inference.',
          keyTakeaways: ['Zero cold starts', 'Edge JSON streaming'],
          readTimeMinutes: 3,
          url: 'https://example.com/edge-ai',
        },
      ],
      quickTakes: [
        {
          id: 'qt-1',
          category: 'AI',
          summary: 'Gemini 2.5 Flash sets a new bar for speed and reasoning.',
        },
      ],
      mediaHighlights: [
        {
          id: 'med-1',
          title: 'Interactive Code Walkthrough',
          description: '10-minute demo building an edge newsletter compiler.',
          mediaUrl: 'https://example.com/demo',
          type: 'video',
        },
      ],
      topSupporters: [
        {
          pubkey: '0000000000000000000000000000000000000000000000000000000000000003',
          npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
          name: 'builder_joe',
          totalSats: 25000,
          comment: 'Great curation!',
        },
      ],
      closingThought: 'Ship early, iterate fast.',
    },
  };

  it('renders a full HTML document with modern bento modular card styling', () => {
    const html = renderBentoWorkbench(context);

    expect(html).toContain('<!DOCTYPE html');
    expect(html).toContain('Bento Weekly #15');
    expect(html).toContain('Product Roundup');
    expect(html).toContain('Deploying Edge AI on Cloudflare Workers');
    expect(html).toContain('tips@productroundup.com');
    expect(html).toContain('#f8fafc');
  });

  it('exposes correct template metadata', () => {
    expect(BentoWorkbenchTemplate.meta.slug).toBe('bento-workbench');
    expect(BentoWorkbenchTemplate.meta.category).toBe('bento');
    expect(BentoWorkbenchTemplate.meta.tags).toContain('bento');
    expect(BentoWorkbenchTemplate.meta.tags).toContain('hallmark');
  });
});
