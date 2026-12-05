import { describe, it, expect } from 'vitest';
import { htmlToPlainText, generatePlainText } from '../compiler/text';
import type { NewsletterRenderContext } from '../types';

describe('Plain Text Generator', () => {
  describe('htmlToPlainText', () => {
    it('converts basic HTML to readable plain text', () => {
      const html = `
        <h1>Issue Title</h1>
        <p>This is a paragraph with a <a href="https://nostr.com">Nostr link</a>.</p>
        <ul>
          <li>Point 1</li>
          <li>Point 2</li>
        </ul>
      `;

      const text = htmlToPlainText(html);
      expect(text).toContain('# Issue Title');
      expect(text).toContain('Nostr link (https://nostr.com)');
      expect(text).toContain('* Point 1');
      expect(text).toContain('* Point 2');
    });
  });

  describe('generatePlainText', () => {
    const sampleContext: NewsletterRenderContext = {
      creatorName: 'Satoshi',
      creatorNpub: 'npub1test1234567890',
      lightningAddress: 'satoshi@emre.xyz',
      editionNumber: 10,
      dateFormatted: 'September 20, 2026',
      issueTitle: 'The Decentralized Future',
      issueSubtitle: 'Exploring Nostr relays and lightning payments',
      unsubscribeUrl: 'https://example.com/unsub',
      currentYear: 2026,
      content: {
        issueTitle: 'The Decentralized Future',
        issueSubtitle: 'Exploring Nostr relays and lightning payments',
        editorialIntro: 'Welcome to this week’s newsletter edition.',
        featuredArticles: [
          {
            id: 'art-1',
            title: 'NIP-01 and Beyond',
            summary: 'A comprehensive review of Nostr event schemas.',
            keyTakeaways: ['Simple JSON', 'Cryptographic signatures', 'Multi-relay propagation'],
            readTimeMinutes: 4,
            url: 'https://njump.me/nevent123',
          },
        ],
        quickTakes: [
          {
            id: 'qt-1',
            category: 'Nostr',
            summary: 'Client growth hits new ATH.',
            authorName: 'Fiatjaf',
          },
        ],
        mediaHighlights: [
          {
            id: 'med-1',
            title: 'Nostr Podcast #5',
            description: 'Discussion on decentralization.',
            mediaUrl: 'https://example.com/podcast.mp3',
            type: 'audio',
            duration: '45:10',
          },
        ],
        topSupporters: [
          {
            pubkey: 'hex123',
            npub: 'npub1supporter',
            name: 'Alice',
            totalSats: 21000,
            comment: 'Keep building!',
          },
        ],
        closingThought: 'Stay sovereign and keep zapping.',
      },
    };

    it('generates a full ASCII plaintext document with structured sections', () => {
      const text = generatePlainText(sampleContext);

      expect(text).toContain('The Decentralized Future');
      expect(text).toContain('Edition 03/09/26 | September 20, 2026 | By Satoshi');
      expect(text).toContain('Welcome to this week’s newsletter edition.');
      expect(text).toContain('FEATURED STORIES');
      expect(text).toContain('## NIP-01 and Beyond');
      expect(text).toContain('⏱️ 4 min read');
      expect(text).toContain('• Simple JSON');
      expect(text).toContain('Read Article: https://njump.me/nevent123');
      expect(text).toContain('QUICK TAKES & DISCUSSIONS');
      expect(text).toContain('[NOSTR] Client growth hits new ATH. (Fiatjaf)');
      expect(text).toContain('MEDIA & HIGHLIGHTS');
      expect(text).toContain('Nostr Podcast #5 [45:10]');
      expect(text).toContain('Read Note: https://example.com/podcast.mp3');
      expect(text).toContain('TOP ZAP SUPPORTERS ⚡');
      expect(text).toContain('Alice: 21,000 sats — "Keep building!"');
      expect(text).toContain('CLOSING REFLECTION');
      expect(text).toContain('Stay sovereign and keep zapping.');
      expect(text).toContain('⚡ Zap the author: satoshi@emre.xyz');
      expect(text).toContain('Unsubscribe: https://example.com/unsub');
    });
  });
});
