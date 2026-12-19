import { describe, it, expect, vi, beforeEach } from 'vitest';
import { finalizeEvent, generateSecretKey, getPublicKey, type NostrEvent } from 'nostr-tools';
import { fetchAuthorEventsInBrowser } from '../browser-fetcher';
import { fetchEventsFromRelays } from '../fetcher';
import { DEFAULT_BOOTSTRAP_RELAYS } from '../nip65';
import { MAX_SYNTHESIS_EVENTS, SynthesizeRequestSchema } from '../../ai/schemas';
import { MAX_SYNTHESIS_CONTENT_CHARS, prepareSynthesisEvents } from '../../ai/synthesis-input';

vi.mock('../fetcher', () => ({
  fetchEventsFromRelays: vi.fn(),
}));

const mockedFetch = vi.mocked(fetchEventsFromRelays);

const authorKey = generateSecretKey();
const authorPubkey = getPublicKey(authorKey);
const strangerKey = generateSecretKey();
const strangerPubkey = getPublicKey(strangerKey);
const zapServerKey = generateSecretKey();

function sign(
  secretKey: Uint8Array,
  kind: number,
  content: string,
  tags: string[][] = [],
  createdAt = 1_760_000_000
): NostrEvent {
  return finalizeEvent({ kind, content, tags, created_at: createdAt }, secretKey);
}

describe('Security: browser fetcher bounds, verification, and relay discovery (NOS-38)', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue([]);
  });

  it('caps high-volume authors at MAX_SYNTHESIS_EVENTS (newest first) and passes synthesis checks', async () => {
    const total = MAX_SYNTHESIS_EVENTS + 40;
    const notes = Array.from({ length: total }, (_, i) =>
      sign(authorKey, 1, `author-note-${i}`, [], 1_760_000_000 + i)
    );
    mockedFetch.mockResolvedValueOnce(notes);

    const result = await fetchAuthorEventsInBrowser(authorPubkey, {
      relays: ['wss://author.example.com'],
      contentTypes: ['notes'],
      since: 1_759_000_000,
      until: 1_760_010_000,
    });

    // Verify per-filter limits were requested
    const sentFilters = mockedFetch.mock.calls[0]?.[1] as Array<{ limit?: number }>;
    expect(sentFilters.length).toBeGreaterThan(0);
    for (const filter of sentFilters) {
      expect(filter.limit).toBe(MAX_SYNTHESIS_EVENTS);
    }

    expect(result.events).toHaveLength(MAX_SYNTHESIS_EVENTS);
    expect(result.events[0]?.id).toBe(notes[total - 1]?.id);
    expect(result.events[MAX_SYNTHESIS_EVENTS - 1]?.id).toBe(notes[40]?.id);
    expect(SynthesizeRequestSchema.safeParse({ rawEvents: result.events }).success).toBe(true);
    expect(prepareSynthesisEvents(authorPubkey, result.events).ok).toBe(true);
  }, 30_000);

  it('drops forged, unrelated, and oversized events from a hostile relay so synthesis still succeeds', async () => {
    const goodNote = sign(authorKey, 1, 'Valid post', [], 1_760_000_100);
    const goodZap = sign(zapServerKey, 9735, '', [['p', authorPubkey]], 1_760_000_200);
    const tamperedNote = { ...sign(authorKey, 1, 'Before', [], 1_760_000_300), content: 'After' };
    const forgedNote = { ...sign(authorKey, 1, 'Forged', [], 1_760_000_350), sig: '0'.repeat(128) };
    const wrongAuthor = sign(strangerKey, 1, 'Stranger post', [], 1_760_000_250);
    const wrongZap = sign(zapServerKey, 9735, '', [['p', strangerPubkey]], 1_760_000_260);
    const hugeNote = sign(authorKey, 1, 'x'.repeat(MAX_SYNTHESIS_CONTENT_CHARS + 10), [], 1_760_000_400);

    mockedFetch.mockResolvedValueOnce([
      tamperedNote,
      forgedNote,
      wrongAuthor,
      wrongZap,
      hugeNote,
      goodNote,
      goodZap,
    ]);

    const result = await fetchAuthorEventsInBrowser(authorPubkey, {
      relays: ['wss://junk.example.com'],
      contentTypes: ['notes', 'zaps'],
      since: 1_760_000_000,
      until: 1_760_001_000,
    });

    expect(result.events.map((e) => e.id)).toEqual([goodZap.id, goodNote.id]);
    expect(SynthesizeRequestSchema.safeParse({ rawEvents: result.events }).success).toBe(true);
    expect(prepareSynthesisEvents(authorPubkey, result.events).ok).toBe(true);
  });

  it('enforces the total character budget across multiple large events', async () => {
    const first = sign(authorKey, 1, 'a'.repeat(300_000), [], 1_760_000_300);
    const second = sign(authorKey, 1, 'b'.repeat(300_000), [], 1_760_000_200);
    const third = sign(authorKey, 1, 'small note', [], 1_760_000_100);
    mockedFetch.mockResolvedValueOnce([third, second, first]);

    const result = await fetchAuthorEventsInBrowser(authorPubkey, {
      relays: ['wss://author.example.com'],
      contentTypes: ['notes'],
      until: 1_760_001_000,
    });

    expect(result.events.map((e) => e.id)).toEqual([first.id, third.id]);
    expect(prepareSynthesisEvents(authorPubkey, result.events).ok).toBe(true);
  });

  it('uses only the newest verified author NIP-65 relay list and ignores forged, stranger, and older lists', async () => {
    const olderNip65 = sign(authorKey, 10002, '', [['r', 'wss://old.example.com', 'write']], 1_760_000_100);
    const newestNip65 = sign(authorKey, 10002, '', [['r', 'wss://newest.example.com', 'write']], 1_760_000_200);
    const newerEmptyKind3 = sign(authorKey, 3, '', [], 1_760_000_250);
    const strangerNip65 = sign(strangerKey, 10002, '', [['r', 'wss://attacker.example.com', 'write']], 1_760_000_300);
    const forgedNip65 = {
      ...sign(authorKey, 10002, '', [['r', 'wss://forged.example.com', 'write']], 1_760_000_400),
      sig: 'f'.repeat(128),
    };

    mockedFetch
      .mockResolvedValueOnce([forgedNip65, strangerNip65, olderNip65, newestNip65, newerEmptyKind3])
      .mockResolvedValueOnce([]);

    const result = await fetchAuthorEventsInBrowser(authorPubkey, {
      contentTypes: ['notes'],
      until: 1_760_001_000,
    });

    expect(result.relaysQueried[0]).toBe('wss://newest.example.com');
    expect(result.relaysQueried).not.toContain('wss://old.example.com');
    expect(result.relaysQueried).not.toContain('wss://attacker.example.com');
    expect(result.relaysQueried).not.toContain('wss://forged.example.com');
  });

  it('falls back to the newest verified kind 3 contact list and safely skips invalid relay URLs', async () => {
    const legacyContact = sign(
      authorKey,
      3,
      JSON.stringify({
        'ftp://unsupported.example.com': { write: true },
        'http://[bad-url': { write: true },
        'wss://readonly.example.com': { read: true, write: false },
        'wss://legacy-write.example.com/': { read: true, write: true },
      }),
      [],
      1_760_000_100
    );

    mockedFetch.mockResolvedValueOnce([legacyContact]).mockResolvedValueOnce([]);

    const result = await fetchAuthorEventsInBrowser(authorPubkey, {
      relays: ['ftp://invalid-user-relay.example.com', 'http://[broken'],
      extraRelays: ['mailto:bad@example.com', 'wss://extra.example.com/'],
      contentTypes: ['notes'],
      until: 1_760_001_000,
    });

    expect(result.relaysQueried).toContain('wss://legacy-write.example.com');
    expect(result.relaysQueried).toContain('wss://extra.example.com');
    expect(result.relaysQueried).not.toContain('wss://readonly.example.com');
    for (const bootstrap of DEFAULT_BOOTSTRAP_RELAYS) {
      expect(result.relaysQueried).toContain(bootstrap);
    }
  });
});
