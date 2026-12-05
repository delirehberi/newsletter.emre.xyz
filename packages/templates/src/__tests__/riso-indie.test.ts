import { describe, it, expect } from 'vitest';
import { renderRisoIndie, RisoIndieTemplate } from '../templates/riso-indie';
import type { NewsletterRenderContext } from '../types';

describe('Riso Indie Template (Hallmark Playful Tactile Print Zine)', () => {
  const context: NewsletterRenderContext = {
    creatorName: 'Maya Studio',
    creatorAvatar: 'https://example.com/art.png',
    creatorNpub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
    lightningAddress: 'maya@zine.art',
    editionNumber: 7,
    dateFormatted: 'September 24, 2026',
    issueTitle: 'Zine Vol. 7: Color, Texture & Open Relays',
    issueSubtitle: 'A playful exploration of risograph aesthetics and decentralized art',
    unsubscribeUrl: 'https://example.com/unsub',
    currentYear: 2026,
    content: {
      issueTitle: 'Zine Vol. 7: Color, Texture & Open Relays',
      issueSubtitle: 'A playful exploration of risograph aesthetics and decentralized art',
      editorialIntro: 'Welcome indie creators! This issue is full of color swatches, tactile design tips, and community zaps.',
      featuredArticles: [
        {
          id: 'art-1',
          title: 'The Tactile Print Renaissance',
          summary: 'Why physical and digital zines are merging into high-character micro-publications.',
          keyTakeaways: ['Dither patterns over smooth gradients', 'High-vibrancy duotone palettes'],
          readTimeMinutes: 3,
          url: 'https://example.com/zine',
        },
      ],
      quickTakes: [
        {
          id: 'qt-1',
          category: 'INK',
          summary: 'Electric cobalt and vermilion coral make the happiest combination.',
        },
      ],
      mediaHighlights: [],
      topSupporters: [
        {
          pubkey: '0000000000000000000000000000000000000000000000000000000000000004',
          npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
          name: 'art_collector',
          totalSats: 30000,
          comment: 'Love the colors!',
        },
      ],
      closingThought: 'Keep printing, keep creating.',
    },
  };

  it('renders a full HTML document with playful tactile risograph styling', () => {
    const html = renderRisoIndie(context);

    expect(html).toContain('<!DOCTYPE html');
    expect(html).toContain('Zine Vol. 7: Color, Texture &amp; Open Relays');
    expect(html).toContain('Maya Studio');
    expect(html).toContain('The Tactile Print Renaissance');
    expect(html).toContain('maya@zine.art');
    expect(html).toContain('#fffdf5');
    expect(html).toContain('2px dashed #cbd5e1');
  });

  it('exposes correct template metadata', () => {
    expect(RisoIndieTemplate.meta.slug).toBe('riso-indie');
    expect(RisoIndieTemplate.meta.category).toBe('indie');
    expect(RisoIndieTemplate.meta.tags).toContain('zine');
    expect(RisoIndieTemplate.meta.tags).toContain('tactile');
  });
});
