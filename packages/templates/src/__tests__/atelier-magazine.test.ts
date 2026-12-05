import { describe, it, expect } from 'vitest';
import { renderAtelierMagazine, AtelierMagazineTemplate } from '../templates/atelier-magazine';
import type { NewsletterRenderContext } from '../types';

describe('Atelier Magazine Template (Hallmark Editorial Luxury)', () => {
  const context: NewsletterRenderContext = {
    creatorName: 'Emre Yılmaz',
    creatorAvatar: 'https://example.com/avatar.jpg',
    creatorNpub: 'npub1delirehberisample0000000000000000000000000000000000000000000000',
    lightningAddress: 'delirehberi@emre.xyz',
    editionNumber: 42,
    dateFormatted: 'September 24, 2026',
    issueTitle: 'The Architecture of Sovereign Protocols',
    issueSubtitle: 'On cryptographic identity, open relays, and the tactile web',
    unsubscribeUrl: 'https://example.com/unsubscribe?token=xyz',
    currentYear: 2026,
    content: {
      issueTitle: 'The Architecture of Sovereign Protocols',
      issueSubtitle: 'On cryptographic identity, open relays, and the tactile web',
      editorialIntro: 'In this essay, we explore how decentralized relays enable long-form digital publishing without intermediary gatekeepers.',
      featuredArticles: [
        {
          id: 'art-1',
          title: 'Decentralized Curation at Scale',
          summary: 'Why open social graphs and relay sets outperform algorithmic feed monopolies.',
          keyTakeaways: ['Censorship resistance by mathematical design', 'Direct creator-to-reader relationship'],
          readTimeMinutes: 5,
          url: 'https://njump.me/nevent1article',
          imageUrl: 'https://example.com/article.jpg',
        },
      ],
      quickTakes: [
        {
          id: 'qt-1',
          category: 'NIP-23',
          summary: 'Long-form markdown events are seeing record indexing across major clients.',
          authorName: 'Alice',
        },
      ],
      mediaHighlights: [
        {
          id: 'med-1',
          title: 'Relay Architecture Workshop',
          description: 'A 20-minute lecture on high-throughput WebSocket handling.',
          mediaUrl: 'https://example.com/lecture',
          type: 'video',
          duration: '21:40',
        },
      ],
      topSupporters: [
        {
          pubkey: '0000000000000000000000000000000000000000000000000000000000000001',
          npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
          name: 'SatoshiFan',
          totalSats: 50000,
          comment: 'Outstanding writing!',
        },
      ],
      closingThought: 'The web is returning to its written, thoughtful roots.',
    },
  };

  it('renders a full HTML document with editorial luxury serif styling', () => {
    const html = renderAtelierMagazine(context);

    expect(html).toContain('<!DOCTYPE html');
    expect(html).toContain('The Architecture of Sovereign Protocols');
    expect(html).toContain('Emre Yılmaz');
    expect(html).toContain('Decentralized Curation at Scale');
    expect(html).toContain('delirehberi@emre.xyz');
    expect(html).toContain('https://example.com/unsubscribe?token=xyz');
    expect(html).toContain('Georgia');
  });

  it('exposes correct template metadata', () => {
    expect(AtelierMagazineTemplate.meta.slug).toBe('atelier-magazine');
    expect(AtelierMagazineTemplate.meta.category).toBe('editorial');
    expect(AtelierMagazineTemplate.meta.tags).toContain('hallmark');
    expect(AtelierMagazineTemplate.meta.tags).toContain('serif');
  });
});
