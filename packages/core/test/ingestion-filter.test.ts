import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools';
import {
  resolveFilterFlags,
  processNostrAuthorEvents,
  NOSTR_CONTENT_KINDS,
} from '../src/nostr/ingestion';
import { parseZapEvent } from '../src/nostr/parsers/zaps';
import type { NostrEvent } from '../src/nostr/types';

describe('Ingestion Content Filter Logic', () => {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);

  describe('NOSTR_CONTENT_KINDS and resolveFilterFlags()', () => {
    it('defines accurate Nostr kinds for each content type category', () => {
      expect(NOSTR_CONTENT_KINDS.articles).toEqual([30023]);
      expect(NOSTR_CONTENT_KINDS.notes).toEqual([1, 6, 16]);
      expect(NOSTR_CONTENT_KINDS.videos).toEqual([34235, 34236, 1063]);
      expect(NOSTR_CONTENT_KINDS.zaps).toEqual([9735]);
      expect(NOSTR_CONTENT_KINDS.highlights).toEqual([9802]);
      expect(NOSTR_CONTENT_KINDS.reading).toEqual([30004]);
      expect(NOSTR_CONTENT_KINDS.watching).toEqual([30005]);
      expect(NOSTR_CONTENT_KINDS.bookmarks).toEqual([10003, 30001, 30003]);
      expect(NOSTR_CONTENT_KINDS.events).toEqual([31922, 31923, 31924]);
      expect(NOSTR_CONTENT_KINDS.livestreams).toEqual([30311]);
      expect(NOSTR_CONTENT_KINDS.audio).toEqual([31337, 30007]);
      expect(NOSTR_CONTENT_KINDS.polls).toEqual([1068]);
      expect(NOSTR_CONTENT_KINDS.git).toEqual([30617, 1617, 1621]);
    });

    it('defaults to all content types enabled when no filter is provided', () => {
      const flags = resolveFilterFlags();
      expect(flags.includeArticles).toBe(true);
      expect(flags.includeNotes).toBe(true);
      expect(flags.includeVideos).toBe(true);
      expect(flags.includeZaps).toBe(true);
      expect(flags.includeHighlights).toBe(true);
      expect(flags.includeReading).toBe(true);
      expect(flags.includeWatching).toBe(true);
      expect(flags.includeBookmarks).toBe(true);
      expect(flags.includeEvents).toBe(true);
      expect(flags.includeLiveStreams).toBe(true);
      expect(flags.includeAudio).toBe(true);
      expect(flags.includePolls).toBe(true);
      expect(flags.includeGit).toBe(true);
    });

    it('defaults to all content types enabled when empty object is passed', () => {
      const flags = resolveFilterFlags({});
      expect(flags.includeArticles).toBe(true);
      expect(flags.includeNotes).toBe(true);
      expect(flags.includeVideos).toBe(true);
      expect(flags.includeZaps).toBe(true);
      expect(flags.includeHighlights).toBe(true);
      expect(flags.includeReading).toBe(true);
      expect(flags.includeWatching).toBe(true);
      expect(flags.includeBookmarks).toBe(true);
      expect(flags.includeEvents).toBe(true);
      expect(flags.includeLiveStreams).toBe(true);
      expect(flags.includeAudio).toBe(true);
      expect(flags.includePolls).toBe(true);
      expect(flags.includeGit).toBe(true);
    });

    it('correctly maps contentTypes array for articles only', () => {
      const flags = resolveFilterFlags({ contentTypes: ['articles'] });
      expect(flags.includeArticles).toBe(true);
      expect(flags.includeNotes).toBe(false);
      expect(flags.includeVideos).toBe(false);
      expect(flags.includeZaps).toBe(false);
      expect(flags.includeHighlights).toBe(false);
      expect(flags.includeReading).toBe(false);
      expect(flags.includeEvents).toBe(false);
    });

    it('correctly maps contentTypes array for notes only', () => {
      const flags = resolveFilterFlags({ contentTypes: ['notes'] });
      expect(flags.includeArticles).toBe(false);
      expect(flags.includeNotes).toBe(true);
      expect(flags.includeVideos).toBe(false);
      expect(flags.includeZaps).toBe(false);
    });

    it('correctly maps contentTypes array for articles + notes', () => {
      const flags = resolveFilterFlags({ contentTypes: ['articles', 'notes'] });
      expect(flags.includeArticles).toBe(true);
      expect(flags.includeNotes).toBe(true);
      expect(flags.includeVideos).toBe(false);
      expect(flags.includeZaps).toBe(false);
    });

    it('correctly maps contentTypes array for highlights + events + reading', () => {
      const flags = resolveFilterFlags({ contentTypes: ['highlights', 'events', 'reading'] });
      expect(flags.includeHighlights).toBe(true);
      expect(flags.includeEvents).toBe(true);
      expect(flags.includeReading).toBe(true);
      expect(flags.includeArticles).toBe(false);
      expect(flags.includeNotes).toBe(false);
      expect(flags.includeVideos).toBe(false);
    });

    it('respects explicit boolean overrides over contentTypes array', () => {
      const flags = resolveFilterFlags({
        contentTypes: ['articles'],
        includeNotes: true,
        includeArticles: false,
      });
      expect(flags.includeArticles).toBe(false);
      expect(flags.includeNotes).toBe(true);
      expect(flags.includeVideos).toBe(false);
      expect(flags.includeZaps).toBe(false);
    });
  });

  describe('processNostrAuthorEvents() with Ingestion Filter', () => {
    const createEvent = (kind: number, content: string, tags: string[][] = []): NostrEvent => {
      const template = {
        kind,
        content,
        tags,
        created_at: Math.floor(Date.now() / 1000),
      };
      return finalizeEvent(template, secretKey) as NostrEvent;
    };

    // 1. Profile Event (Kind 0)
    const profileEvent = createEvent(0, JSON.stringify({
      name: 'alice',
      display_name: 'Alice in Wonderland',
      about: 'Writing decentralized long-form articles',
      nip05: 'alice@nostr.com',
    }));

    // 2. Note Event (Kind 1)
    const noteEvent = createEvent(1, 'Short thought on open protocols #nostr');

    // 3. Article Event (Kind 30023)
    const articleEvent = createEvent(
      30023,
      '# Sovereign Publishing\n\nNostr enables censorship-resistant newsletters without intermediaries.',
      [
        ['d', 'sovereign-publishing'],
        ['title', 'Sovereign Publishing on Nostr'],
        ['summary', 'How decentralized relays power modern newsletters.'],
        ['t', 'nostr'],
        ['t', 'publishing'],
      ]
    );

    // 4. Video Event (Kind 34235)
    const videoEvent = createEvent(
      34235,
      'Video demonstration of Nostr client relays',
      [
        ['d', 'nostr-video-demo'],
        ['title', 'Nostr Relay Demonstration'],
        ['url', 'https://cdn.nostr.build/demo.mp4'],
      ]
    );

    // 5. Zap Event (Kind 9735)
    const zapReceipt = createEvent(
      9735,
      '',
      [
        ['p', pubkey],
        ['bolt11', 'lnbc210u1pj...'],
        ['description', JSON.stringify({
          pubkey: '1111111111111111111111111111111111111111111111111111111111111111',
          content: 'Great newsletter!',
          tags: [['p', pubkey], ['amount', '21000000']],
        })],
      ]
    );

    const allEvents: NostrEvent[] = [profileEvent, noteEvent, articleEvent, videoEvent, zapReceipt];

    it('processes all event types when no filter is specified', () => {
      const result = processNostrAuthorEvents(pubkey, allEvents);

      expect(result.pubkey).toBe(pubkey);
      expect(result.profile).not.toBeNull();
      expect(result.profile?.displayName).toBe('Alice in Wonderland');
      expect(result.notes.length).toBe(1);
      expect(result.articles.length).toBe(1);
      expect(result.articles[0].title).toBe('Sovereign Publishing on Nostr');
      expect(result.videos.length).toBe(1);
      // No LNURL signer is supplied, so this unsigned receipt is not counted (see zap-receipt-verification.test.ts).
      expect(result.zaps.length).toBe(0);
      expect(result.stats.totalNotes).toBe(1);
      expect(result.stats.totalArticles).toBe(1);
      expect(result.stats.totalVideos).toBe(1);
      expect(result.stats.totalZapsReceived).toBe(0);
      expect(result.stats.totalSatsReceived).toBe(0);
    });

    it('filters down to articles only when contentTypes is ["articles"]', () => {
      const result = processNostrAuthorEvents(pubkey, allEvents, {
        contentTypes: ['articles'],
      });

      // Author profile is always preserved for newsletter header branding
      expect(result.profile?.displayName).toBe('Alice in Wonderland');
      // Only articles should be parsed
      expect(result.articles.length).toBe(1);
      expect(result.articles[0].title).toBe('Sovereign Publishing on Nostr');
      // Notes, videos, and zaps should be excluded
      expect(result.notes).toEqual([]);
      expect(result.videos).toEqual([]);
      expect(result.zaps).toEqual([]);
      // Stats should reflect filtered output
      expect(result.stats.totalArticles).toBe(1);
      expect(result.stats.totalNotes).toBe(0);
      expect(result.stats.totalVideos).toBe(0);
      expect(result.stats.totalZapsReceived).toBe(0);
      expect(result.stats.totalSatsReceived).toBe(0);
    });

    it('filters down to notes only when contentTypes is ["notes"]', () => {
      const result = processNostrAuthorEvents(pubkey, allEvents, {
        contentTypes: ['notes'],
      });

      expect(result.profile?.displayName).toBe('Alice in Wonderland');
      expect(result.notes.length).toBe(1);
      expect(result.notes[0].content).toContain('Short thought');
      expect(result.articles).toEqual([]);
      expect(result.videos).toEqual([]);
      expect(result.zaps).toEqual([]);
      expect(result.stats.totalNotes).toBe(1);
      expect(result.stats.totalArticles).toBe(0);
    });

    it('filters down to articles and notes when contentTypes is ["articles", "notes"]', () => {
      const result = processNostrAuthorEvents(pubkey, allEvents, {
        contentTypes: ['articles', 'notes'],
      });

      expect(result.articles.length).toBe(1);
      expect(result.notes.length).toBe(1);
      expect(result.videos).toEqual([]);
      expect(result.zaps).toEqual([]);
      expect(result.stats.totalArticles).toBe(1);
      expect(result.stats.totalNotes).toBe(1);
      expect(result.stats.totalVideos).toBe(0);
      expect(result.stats.totalZapsReceived).toBe(0);
    });

    it('filters down to videos only when contentTypes is ["videos"]', () => {
      const result = processNostrAuthorEvents(pubkey, allEvents, {
        contentTypes: ['videos'],
      });

      expect(result.videos.length).toBe(1);
      expect(result.articles).toEqual([]);
      expect(result.notes).toEqual([]);
      expect(result.zaps).toEqual([]);
      expect(result.stats.totalVideos).toBe(1);
    });

    it('filters down to zaps only when contentTypes is ["zaps"]', () => {
      const result = processNostrAuthorEvents(pubkey, allEvents, {
        contentTypes: ['zaps'],
      });

      expect(result.zaps.length).toBe(0);
      expect(result.articles).toEqual([]);
      expect(result.notes).toEqual([]);
      expect(result.videos).toEqual([]);
      expect(result.stats.totalZapsReceived).toBe(0);
      expect(result.stats.totalSatsReceived).toBe(0);
    });
  });
});
