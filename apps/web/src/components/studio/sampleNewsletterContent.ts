import type { NewsletterContent } from '@nostr-newsletter/templates';

/**
 * Placeholder content used only by the layout preview shown before a real
 * edition exists (see `compileStudioNewsletter` in `studioCompile`). It is never
 * persisted or sent to recipients.
 */
export const SAMPLE_NEWSLETTER_CONTENT: NewsletterContent = {
  issueTitle: 'Nostr Creator Weekly #42',
  issueSubtitle: 'Decentralized media, lightning micro-zaps, and open protocols',
  editorialIntro:
    'Welcome to this week’s curation across the Nostr ecosystem! From breakthroughs in decentralized media to instant lightning micropayments and sovereign identity, open protocols are accelerating.\n\nIn this edition, we explore new relay architectures, censorship-resistant publishing tools, and top highlights from the community.',
  featuredArticles: [
    {
      id: 'sample-art-1',
      title: 'Building Sovereign Publishing on Open Relays',
      summary:
        'A comprehensive guide to leveraging NIP-23 long-form content, NIP-07 web signers, and encrypted relays for censorship-resistant publishing without centralized gatekeepers.',
      keyTakeaways: [
        'NIP-23 long-form markdown articles are natively distributed across decentralized relay networks.',
        'Cryptographic signatures guarantee author authenticity with zero third-party platform control.',
      ],
      readTimeMinutes: 4,
      url: 'https://primal.net/e/naddr1sample1',
      imageUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
    },
    {
      id: 'sample-art-2',
      title: 'Lightning Micro-Zaps and the Creator Economy',
      summary:
        'Exploring how direct value-for-value micropayments through Nostr Wallet Connect (NWC) and WebLN transform creator monetization with zero platform fees.',
      keyTakeaways: [
        'Sub-second settlement directly to creator lightning addresses.',
        'Audience support without intermediary payment processors or platform cuts.',
      ],
      readTimeMinutes: 3,
      url: 'https://primal.net/e/naddr1sample2',
    },
  ],
  quickTakes: [
    {
      id: 'sample-qt-1',
      category: 'Sovereignty',
      summary: 'NIP-46 remote signing paired with hardware enclaves brings seamless UX without compromising private key custody.',
      authorName: 'Alice @ Sovereign',
      originalNoteId: 'nevent1sample1',
      url: 'https://primal.net/e/nevent1sample1',
    },
    {
      id: 'sample-qt-2',
      category: 'Lightning',
      summary: 'Over 10,000 zap receipts settled in under 400ms today across distributed relays. Value-for-value is scaling.',
      authorName: 'Bob @ Relays',
      originalNoteId: 'nevent1sample2',
      url: 'https://primal.net/e/nevent1sample2',
    },
  ],
  mediaHighlights: [
    {
      id: 'sample-med-1',
      title: 'Deep Dive into Open Protocols & Zero Trust Edge',
      description: 'A 15-minute walkthrough demonstrating how open relays and Cloudflare Workers coordinate global content delivery.',
      mediaUrl: 'https://youtube.com',
      noteUrl: 'https://primal.net/e/nevent1samplemedialink',
      thumbnailUrl: 'https://images.unsplash.com/photo-1618005182384-a83a8bd57fbe?w=600&auto=format&fit=crop&q=80',
      type: 'video',
      duration: '14:20',
    },
  ],
  topSupporters: [
    {
      pubkey: 'samplepubkey1',
      npub: 'npub1satoshi_fan...',
      name: 'satoshi@bitcoin.org',
      nip05: 'satoshi@bitcoin.org',
      totalSats: 21000,
      comment: 'Keep building sovereign tools for creators!',
    },
    {
      pubkey: 'samplepubkey2',
      npub: 'npub1lightning_node...',
      name: 'Lightning Pioneer',
      nip05: 'pioneer@getalby.com',
      totalSats: 10000,
      comment: '⚡⚡ Great digest as always.',
    },
  ],
  highlights: [
    {
      id: 'sample-hl-1',
      quote: 'Cryptography is the ultimate form of non-violent direct action.',
      comment: 'Essential reminder of why open standards and decentralized relays matter.',
      sourceTitle: 'The Sovereign Engineer Manifesto',
      sourceUrl: 'https://primal.net/e/naddr1sample1',
      author: 'Cypherpunk Thinker',
    },
  ],
  readingList: [
    {
      id: 'sample-read-1',
      title: 'Decentralized Micro-Newsletters Architecture Guide',
      summary: 'Deep dive into NIP-23 markdown distribution across censorship-resistant relay topologies.',
      url: 'https://primal.net/e/naddr1sample1',
    },
  ],
  upcomingEvents: [
    {
      id: 'sample-event-1',
      title: 'Global Nostr Dev Roundtable',
      date: '2026-10-15T18:00:00Z',
      location: 'Virtual Voice Relay',
      description: 'Monthly round table discussing open protocol standards and AI agent tooling.',
    },
  ],
  liveStreams: [],
  communityPolls: [],
  codeReleases: [],
  closingThought:
    'The future of the web belongs to open protocols where creators own their identity, data, and direct relationship with their audience. See you in the next edition!',
};
