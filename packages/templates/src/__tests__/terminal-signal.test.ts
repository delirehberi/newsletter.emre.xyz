import { describe, it, expect } from 'vitest';
import { renderTerminalSignal, TerminalSignalTemplate } from '../templates/terminal-signal';
import type { NewsletterRenderContext } from '../types';

describe('Terminal Signal Template (Hallmark Atmospheric Sovereign)', () => {
  const context: NewsletterRenderContext = {
    creatorName: 'CoreDev_42',
    creatorNpub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
    lightningAddress: 'node@lightning.network',
    editionNumber: 99,
    dateFormatted: 'September 24, 2026',
    issueTitle: 'Nostr Relay Ingestion Engine v2.0',
    issueSubtitle: 'High-concurrency event pipelines and zero-allocation parsing',
    unsubscribeUrl: 'https://example.com/unsub',
    currentYear: 2026,
    content: {
      issueTitle: 'Nostr Relay Ingestion Engine v2.0',
      issueSubtitle: 'High-concurrency event pipelines and zero-allocation parsing',
      editorialIntro: 'Relay throughput benchmark reached 45,000 signature verifications per second.',
      featuredArticles: [
        {
          id: 'art-1',
          title: 'Schnorr Signature SIMD Batching',
          summary: 'Accelerating secp256k1 verification via AVX-512 primitives.',
          keyTakeaways: ['4x lower latency on busy edge nodes'],
          readTimeMinutes: 4,
          url: 'https://github.com/nostr',
        },
      ],
      quickTakes: [
        {
          id: 'qt-1',
          category: 'BENCH',
          summary: 'Memory footprint reduced to 12MB on Cloudflare Workers.',
          authorName: 'hacker1',
        },
      ],
      mediaHighlights: [],
      topSupporters: [
        {
          pubkey: '0000000000000000000000000000000000000000000000000000000000000002',
          npub: 'npub1qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq3wndx8',
          name: 'node_runner',
          totalSats: 100000,
          comment: 'Keep up the blazing speeds',
        },
      ],
      closingThought: 'Protocol sovereignty is non-negotiable.',
    },
  };

  it('renders a full HTML document with atmospheric dark monospace styling', () => {
    const html = renderTerminalSignal(context);

    expect(html).toContain('<!DOCTYPE html');
    expect(html).toContain('Nostr Relay Ingestion Engine v2.0');
    expect(html).toContain('CoreDev_42');
    expect(html).toContain('Schnorr Signature SIMD Batching');
    expect(html).toContain('node@lightning.network');
    expect(html).toContain('#090d16');
    expect(html).toContain('ui-monospace');
  });

  it('exposes correct template metadata', () => {
    expect(TerminalSignalTemplate.meta.slug).toBe('terminal-signal');
    expect(TerminalSignalTemplate.meta.category).toBe('terminal');
    expect(TerminalSignalTemplate.meta.tags).toContain('dark-mode');
    expect(TerminalSignalTemplate.meta.tags).toContain('monospace');
  });
});
