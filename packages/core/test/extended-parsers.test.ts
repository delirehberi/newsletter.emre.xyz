import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey, finalizeEvent } from 'nostr-tools';
import { parseHighlightEvent } from '../src/nostr/parsers/highlight';
import { parseCalendarEvent } from '../src/nostr/parsers/calendar';
import { parseLiveStreamEvent } from '../src/nostr/parsers/livestream';
import { parseCuratedSetEvent } from '../src/nostr/parsers/sets';
import { parsePollEvent } from '../src/nostr/parsers/poll';
import { parseGitRepoEvent, parseGitPatchEvent } from '../src/nostr/parsers/git';
import type { NostrEvent } from '../src/nostr/types';

describe('Extended Nostr Content Parsers', () => {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);

  const makeEvent = (kind: number, content: string, tags: string[][] = []): NostrEvent => {
    return finalizeEvent(
      {
        kind,
        content,
        tags,
        created_at: Math.floor(Date.now() / 1000),
      },
      secretKey
    ) as NostrEvent;
  };

  describe('NIP-84: Highlights Parser (Kind 9802)', () => {
    it('parses content quote, source context, author, and source URL correctly', () => {
      const event = makeEvent(
        9802,
        'Cryptography is the ultimate form of non-violent direct action.',
        [
          ['r', 'https://sovereignty.guide/manifesto'],
          ['p', pubkey],
          ['context', 'Chapter 4: The Economics of Cryptography'],
          ['comment', 'Essential reading for sovereign systems engineers.'],
          ['alt', 'Highlight quote from manifesto'],
        ]
      );

      const parsed = parseHighlightEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.content).toBe('Cryptography is the ultimate form of non-violent direct action.');
      expect(parsed.sourceUrl).toBe('https://sovereignty.guide/manifesto');
      expect(parsed.context).toBe('Chapter 4: The Economics of Cryptography');
      expect(parsed.comment).toBe('Essential reading for sovereign systems engineers.');
      expect(parsed.sourceAuthorPubkey).toBe(pubkey);
    });

    it('throws error for wrong event kinds', () => {
      const event = makeEvent(1, 'Regular note');
      expect(() => parseHighlightEvent(event)).toThrow();
    });
  });

  describe('NIP-52: Calendar Events Parser (Kinds 31922, 31923, 31924)', () => {
    it('parses time-based calendar event (Kind 31923)', () => {
      const startSec = 1758600000;
      const endSec = 1758607200;
      const event = makeEvent(
        31923,
        'Join us for our global Nostr developer round table discussion on edge computing.',
        [
          ['d', 'nostr-dev-roundtable-2026'],
          ['name', 'Global Nostr Dev Roundtable'],
          ['start', String(startSec)],
          ['end', String(endSec)],
          ['location', 'Virtual / Decentralized Voice Relay'],
          ['start_tzid', 'UTC'],
          ['t', 'nostr'],
          ['t', 'engineering'],
        ]
      );

      const parsed = parseCalendarEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.title).toBe('Global Nostr Dev Roundtable');
      expect(parsed.description).toContain('Nostr developer round table');
      expect(parsed.startTimestamp).toBe(startSec);
      expect(parsed.endTimestamp).toBe(endSec);
      expect(parsed.location).toBe('Virtual / Decentralized Voice Relay');
      expect(parsed.timezone).toBe('UTC');
      expect(parsed.isAllDay).toBe(false);
      expect(parsed.hashtags).toEqual(['nostr', 'engineering']);
    });

    it('parses date-based calendar event (Kind 31922)', () => {
      const event = makeEvent(
        31922,
        'Annual Bitcoin & Freedom Tech Conference',
        [
          ['d', 'freedom-conf-2026'],
          ['name', 'Freedom Tech Summit'],
          ['start', '2026-10-15'],
          ['end', '2026-10-17'],
          ['location', 'Lisbon, Portugal'],
        ]
      );

      const parsed = parseCalendarEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.title).toBe('Freedom Tech Summit');
      expect(parsed.isAllDay).toBe(true);
      expect(parsed.location).toBe('Lisbon, Portugal');
    });
  });

  describe('NIP-53: Live Streams Parser (Kind 30311)', () => {
    it('parses active live stream with participants and stream URL', () => {
      const event = makeEvent(
        30311,
        'Live coding session building edge-native Nostr newsletter delivery worker.',
        [
          ['d', 'live-stream-edge-worker'],
          ['title', 'Building Decentralized Newsletters on Cloudflare Workers'],
          ['summary', 'Live build of the Nostr Newsletter engine.'],
          ['streaming', 'https://live.nostr.build/hls/stream.m3u8'],
          ['recording', 'https://vod.nostr.build/recordings/stream-1.mp4'],
          ['status', 'live'],
          ['image', 'https://cdn.nostr.build/live-thumb.jpg'],
          ['p', pubkey, 'wss://relay.damus.io', 'Host'],
        ]
      );

      const parsed = parseLiveStreamEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.title).toBe('Building Decentralized Newsletters on Cloudflare Workers');
      expect(parsed.status).toBe('live');
      expect(parsed.streamingUrl).toBe('https://live.nostr.build/hls/stream.m3u8');
      expect(parsed.recordingUrl).toBe('https://vod.nostr.build/recordings/stream-1.mp4');
      expect(parsed.participants.length).toBe(1);
      expect(parsed.participants[0].pubkey).toBe(pubkey);
      expect(parsed.participants[0].role).toBe('Host');
    });
  });

  describe('NIP-51: Curated Sets Parser (Reading, Watching, Audio, Bookmarks)', () => {
    it('parses reading list set (Kind 30004)', () => {
      const event = makeEvent(
        30004,
        'Must-read cryptography papers for distributed systems engineers',
        [
          ['d', 'crypto-reading-list'],
          ['title', 'Cryptography Foundations'],
          ['description', 'Curated reading list of essential distributed cryptography papers.'],
          ['r', 'https://bitcoin.org/bitcoin.pdf', 'Bitcoin Whitepaper'],
          ['r', 'https://noiseprotocol.org/', 'Noise Protocol Framework'],
          ['t', 'crypto'],
          ['t', 'p2p'],
        ]
      );

      const parsed = parseCuratedSetEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.setType).toBe('reading');
      expect(parsed.title).toBe('Cryptography Foundations');
      expect(parsed.items.length).toBe(2);
      expect(parsed.items[0].value).toBe('https://bitcoin.org/bitcoin.pdf');
      expect(parsed.items[0].label).toBe('Bitcoin Whitepaper');
    });

    it('parses watching list set (Kind 30005)', () => {
      const event = makeEvent(
        30005,
        'Recommended documentaries and talks',
        [
          ['d', 'watch-list'],
          ['title', 'FOSS & Cypherpunk Documentaries'],
          ['r', 'https://youtube.com/watch?v=sample1', '', 'Banking on Bitcoin'],
        ]
      );

      const parsed = parseCuratedSetEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.setType).toBe('watching');
      expect(parsed.title).toBe('FOSS & Cypherpunk Documentaries');
    });
  });

  describe('NIP-69: Polls Parser (Kind 1068)', () => {
    it('parses poll event with multiple options and closing time', () => {
      const endsAt = Math.floor(Date.now() / 1000) + 86400;
      const event = makeEvent(
        1068,
        'What should be the default AI model for the next edition?',
        [
          ['poll_option', '0', 'Gemini 2.5 Flash (Fastest)'],
          ['poll_option', '1', 'Gemini 2.5 Pro (Deep reasoning)'],
          ['poll_option', '2', 'Gemini 1.5 Flash-8B (Lightweight)'],
          ['endsAt', String(endsAt)],
        ]
      );

      const parsed = parsePollEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.question).toBe('What should be the default AI model for the next edition?');
      expect(parsed.options.length).toBe(3);
      expect(parsed.options[0]).toEqual({ index: 0, label: 'Gemini 2.5 Flash (Fastest)' });
      expect(parsed.options[1]).toEqual({ index: 1, label: 'Gemini 2.5 Pro (Deep reasoning)' });
      expect(parsed.isClosed).toBe(false);
    });
  });

  describe('NIP-34: Git Repositories and Patches (Kinds 30617, 1617)', () => {
    it('parses git repository announcement (Kind 30617)', () => {
      const event = makeEvent(
        30617,
        'Open-source edge-native Nostr newsletter delivery and AI synthesis engine.',
        [
          ['d', 'nostr-newsletter'],
          ['name', 'nostr-newsletter'],
          ['description', 'Decentralized newsletter platform built on Nostr.'],
          ['clone', 'https://github.com/delirehberi/nostr-newsletter.git'],
          ['web', 'https://github.com/delirehberi/nostr-newsletter'],
          ['maintainers', pubkey],
        ]
      );

      const parsed = parseGitRepoEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.identifier).toBe('nostr-newsletter');
      expect(parsed.name).toBe('nostr-newsletter');
      expect(parsed.cloneUrls).toContain('https://github.com/delirehberi/nostr-newsletter.git');
      expect(parsed.webUrls).toContain('https://github.com/delirehberi/nostr-newsletter');
    });

    it('parses git patch event (Kind 1617)', () => {
      const patchContent = 'From: Alice <alice@example.com>\nSubject: [PATCH] feat: add NIP-84 highlight support\n\n--- a/packages/core/src/nostr/ingestion.ts\n+++ b/packages/core/src/nostr/ingestion.ts\n';
      const event = makeEvent(
        1617,
        patchContent,
        [
          ['a', `30617:${pubkey}:nostr-newsletter`],
          ['commit', 'commit-sha-1234567890'],
        ]
      );

      const parsed = parseGitPatchEvent(event);
      expect(parsed).not.toBeNull();
      expect(parsed.commitHash).toBe('commit-sha-1234567890');
      expect(parsed.content).toContain('feat: add NIP-84 highlight support');
    });
  });
});
