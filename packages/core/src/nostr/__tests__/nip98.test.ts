import { afterEach, describe, expect, it, vi } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { MemoryReplayStore, createNip98Header, verifyNip98Header } from '../nip98';

const TEST_URL = 'https://api.example.com/api/newsletters';
const TEST_METHOD = 'GET';
const TOLERANCE_SECONDS = 120;
const NIP98_KIND = 27235;

function headerFor(payload: unknown): string {
  return `Nostr ${btoa(JSON.stringify(payload))}`;
}

function signedEventFields(): Record<string, unknown> {
  const header = createNip98Header(TEST_URL, TEST_METHOD, generateSecretKey());
  return JSON.parse(atob(header.split(' ')[1]!)) as Record<string, unknown>;
}

function verify(header: string, replayStore: MemoryReplayStore | null = null) {
  return verifyNip98Header(header, TEST_URL, TEST_METHOD, {
    toleranceSeconds: TOLERANCE_SECONDS,
    replayStore,
  });
}

describe('NIP-98 malformed event shape', () => {
  it.each([
    ['null', null],
    ['a number', 42],
    ['a string', 'event'],
    ['an array', []],
  ])('rejects a payload that decodes to %s', async (_label, payload) => {
    const result = await verify(headerFor(payload));
    expect(result).toEqual({ valid: false, error: 'Malformed NIP-98 event' });
  });

  it.each<[string, Record<string, unknown>]>([
    ['missing tags', { tags: undefined }],
    ['non-array tags', { tags: 'u' }],
    ['a non-array tag', { tags: ['u'] }],
    ['a tag with a non-string item', { tags: [['u', 42]] }],
    ['a string created_at', { created_at: 'now' }],
    ['a fractional created_at', { created_at: 1.5 }],
    ['a missing created_at', { created_at: undefined }],
    ['a string kind', { kind: String(NIP98_KIND) }],
    ['non-string content', { content: null }],
    ['a short id', { id: 'ab' }],
    ['an uppercase id', { id: 'A'.repeat(64) }],
    ['a non-hex pubkey', { pubkey: 'z'.repeat(64) }],
    ['a short sig', { sig: 'f'.repeat(64) }],
    ['a missing sig', { sig: undefined }],
  ])('rejects an event with %s', async (_label, override) => {
    const result = await verify(headerFor({ ...signedEventFields(), ...override }));
    expect(result).toEqual({ valid: false, error: 'Malformed NIP-98 event' });
  });

  it('still accepts a well-formed signed event', async () => {
    const result = await verify(createNip98Header(TEST_URL, TEST_METHOD, generateSecretKey()));
    expect(result.valid).toBe(true);
  });
});

describe('NIP-98 MemoryReplayStore expiry', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('rejects a replay of a future-dated event while it is still inside the tolerance window', async () => {
    const startSeconds = 1_800_000_000;
    const futureOffsetSeconds = 100;
    const replayDelaySeconds = 130;
    vi.useFakeTimers();
    vi.setSystemTime(startSeconds * 1000);

    const event = finalizeEvent(
      {
        kind: NIP98_KIND,
        created_at: startSeconds + futureOffsetSeconds,
        tags: [
          ['u', TEST_URL],
          ['method', TEST_METHOD],
        ],
        content: '',
      },
      generateSecretKey()
    );
    const header = headerFor(event);
    const replayStore = new MemoryReplayStore();

    expect((await verify(header, replayStore)).valid).toBe(true);

    // Past now + ttl, but still within created_at + ttl, so the event is fresh again.
    vi.setSystemTime((startSeconds + replayDelaySeconds) * 1000);
    const replay = await verify(header, replayStore);
    expect(replay.valid).toBe(false);
    expect(replay.error).toMatch(/replay/i);
  });
});
