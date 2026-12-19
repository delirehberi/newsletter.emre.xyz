import { describe, it, expect, vi, beforeEach } from 'vitest';
import {
  fetchEventsFromRelays,
  finalizeEvent,
  generateSecretKey,
  getPublicKey,
  MAX_SYNTHESIS_EVENTS,
  MAX_SYNTHESIS_CONTENT_CHARS,
} from '@nostr-newsletter/core';
import worker from '../src/index';
import {
  MAX_RELAYS_PER_REQUEST,
  MAX_PUBKEYS_PER_REQUEST,
  MAX_ACTIVITY_EVENTS,
  MAX_DISCOVERED_RELAYS,
  MAX_FETCH_WINDOW_DAYS,
} from '../src/routes/nostr';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, fetchEventsFromRelays: vi.fn() };
});

const mockedFetch = vi.mocked(fetchEventsFromRelays);
const DAY = 86_400;

type Harness = ReturnType<typeof createRouteHarness>;

function post(h: Harness, path: string, body: Record<string, unknown>) {
  return worker.fetch(signedJsonRequest(path, 'POST', h.secretKey, body), h.env, {} as ExecutionContext);
}

async function expect400(res: Response, message: RegExp) {
  expect(res.status).toBe(400);
  const json = (await res.json()) as { error: string };
  expect(json.error).toMatch(message);
  expect(mockedFetch).not.toHaveBeenCalled();
}

function pubkeyHex(i: number): string {
  return i.toString(16).padStart(64, '0');
}

function signEvent(
  secretKey: Uint8Array,
  kind: number,
  content: string,
  tags: string[][] = [],
  createdAt = Math.floor(Date.now() / 1000) - 60
) {
  return finalizeEvent({ kind, content, tags, created_at: createdAt }, secretKey);
}

describe('Security: SSRF relay validation on /api/nostr routes (T32)', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue([]);
  });

  it('SSRF: rejects private, loopback, and non-wss client relays before connecting', async () => {
    const h = createRouteHarness();
    for (const relay of ['wss://127.0.0.1', 'wss://169.254.169.254', 'ws://relay.example.com', 'wss://[::ffff:10.0.0.1]']) {
      await expect400(await post(h, '/api/nostr/fetch-activity', { relays: [relay] }), /Relay rejected/);
      await expect400(await post(h, '/api/nostr/resolve-relays', { pubkey: h.pubkey, relays: [relay] }), /Relay rejected/);
    }
  });

  it('SSRF: allows plain ws:// relays only when ENVIRONMENT=development, never to private hosts', async () => {
    const h = createRouteHarness({ env: { ENVIRONMENT: 'development' } });
    const ok = await post(h, '/api/nostr/fetch-activity', { relays: ['ws://relay.example.com'] });
    expect(ok.status).toBe(200);
    expect(mockedFetch.mock.calls[0]?.[0]).toContain('ws://relay.example.com');

    mockedFetch.mockClear();
    await expect400(await post(h, '/api/nostr/fetch-activity', { relays: ['ws://localhost:7777'] }), /Relay rejected/);
  });

  it('SSRF: discovered NIP-65 relays are validated and capped before the outbox query', async () => {
    const h = createRouteHarness();
    const publicRelays = Array.from({ length: MAX_DISCOVERED_RELAYS + 5 }, (_, i) => `wss://outbox${i}.example.com`);
    mockedFetch.mockResolvedValueOnce([
      signEvent(h.secretKey, 10002, '', [
        ['r', 'wss://127.0.0.1:4848', 'write'],
        ['r', 'ws://insecure.example.com', 'write'],
        ['r', 'wss://metadata.internal', 'write'],
        ['r', 'ftp://unsupported.example.com', 'write'],
        ...publicRelays.map((url) => ['r', url, 'write']),
      ]),
    ]);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    const outboxRelays = mockedFetch.mock.calls[1]?.[0] ?? [];
    expect(outboxRelays).toEqual(publicRelays.slice(0, MAX_DISCOVERED_RELAYS));
  });

  it('SSRF: ignores kind 10002 lists published by pubkeys that were not requested', async () => {
    const h = createRouteHarness();
    const strangerKey = generateSecretKey();
    mockedFetch.mockResolvedValueOnce([
      signEvent(strangerKey, 10002, '', [['r', 'wss://attacker-chosen.example.com', 'write']]),
    ]);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
  });

  it('SSRF: ignores forged kind 10002 lists and uses only the newest verified author relay list', async () => {
    const h = createRouteHarness();
    const now = Math.floor(Date.now() / 1000);
    const olderValid = signEvent(h.secretKey, 10002, '', [['r', 'wss://old.example.com', 'write']], now - 200);
    const newerValid = signEvent(h.secretKey, 10002, '', [['r', 'wss://new.example.com', 'write']], now - 100);
    const forgedNewest = {
      ...signEvent(h.secretKey, 10002, '', [['r', 'wss://forged.example.com', 'write']], now - 10),
      sig: '0'.repeat(128),
    };
    mockedFetch.mockResolvedValueOnce([olderValid, forgedNewest, newerValid]);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    expect(mockedFetch).toHaveBeenCalledTimes(2);
    expect(mockedFetch.mock.calls[1]?.[0]).toEqual(['wss://new.example.com']);
  });

  it('Security: /resolve-relays ignores forged and third-party kind 10002 events and uses newest verified list', async () => {
    const h = createRouteHarness();
    const strangerKey = generateSecretKey();
    const now = Math.floor(Date.now() / 1000);
    const olderValid = signEvent(h.secretKey, 10002, '', [['r', 'wss://old.example.com', 'write']], now - 200);
    const newerValid = signEvent(h.secretKey, 10002, '', [['r', 'wss://fresh.example.com', 'write']], now - 100);
    const strangerValid = signEvent(strangerKey, 10002, '', [['r', 'wss://stranger.example.com', 'write']], now - 50);
    const forged = { ...newerValid, created_at: now - 10, tags: [['r', 'wss://evil.example.com', 'write']] };
    mockedFetch.mockResolvedValueOnce([forged, strangerValid, olderValid, newerValid]);

    const res = await post(h, '/api/nostr/resolve-relays', { pubkey: h.pubkey });
    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { writeRelays: string[] } };
    expect(json.data.writeRelays).toEqual(['wss://fresh.example.com']);
  });
});

describe('Security: request bounds on /api/nostr/fetch-activity (T32)', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue([]);
  });

  it('Security: caps the relays, pubkeys, and events arrays', async () => {
    const h = createRouteHarness();
    const relays = Array.from({ length: MAX_RELAYS_PER_REQUEST + 1 }, (_, i) => `wss://r${i}.example.com`);
    await expect400(await post(h, '/api/nostr/fetch-activity', { relays }), /At most 10 relays/);

    const pubkeys = Array.from({ length: MAX_PUBKEYS_PER_REQUEST + 1 }, (_, i) => pubkeyHex(i + 1));
    await expect400(await post(h, '/api/nostr/fetch-activity', { pubkeys }), /At most 10 pubkeys/);

    const events = Array.from({ length: MAX_ACTIVITY_EVENTS + 1 }, () => ({}));
    await expect400(await post(h, '/api/nostr/fetch-activity', { events }), /events are accepted/);
  });

  it('Security: rejects malformed pubkeys with 400 instead of a server error', async () => {
    const h = createRouteHarness();
    await expect400(await post(h, '/api/nostr/fetch-activity', { pubkeys: ['not-a-key'] }), /Invalid pubkey/);
    await expect400(await post(h, '/api/nostr/fetch-activity', { pubkeys: 'npub1' }), /pubkeys must be an array/);
  });

  it('Security: bounds the since/until window', async () => {
    const h = createRouteHarness();
    const now = Math.floor(Date.now() / 1000);
    const maxWindow = MAX_FETCH_WINDOW_DAYS * DAY;

    await expect400(await post(h, '/api/nostr/fetch-activity', { since: now - maxWindow - DAY }), /may not exceed/);
    await expect400(await post(h, '/api/nostr/fetch-activity', { since: 0 }), /may not exceed/);
    await expect400(await post(h, '/api/nostr/fetch-activity', { sinceDays: 365 }), /sinceDays/);
    await expect400(await post(h, '/api/nostr/fetch-activity', { until: now + 30 * DAY }), /future/);
    await expect400(await post(h, '/api/nostr/fetch-activity', { since: now, until: now - DAY }), /after until/);
    await expect400(await post(h, '/api/nostr/fetch-activity', { since: 'yesterday' }), /since must be/);
  });

  it('Security: applies the maximum window as the default since and sets per-filter limits', async () => {
    const h = createRouteHarness();
    const until = Math.floor(Date.now() / 1000) - 60;

    const res = await post(h, '/api/nostr/fetch-activity', { until, contentTypes: ['notes', 'zaps'] });

    expect(res.status).toBe(200);
    const filters = mockedFetch.mock.calls[0]?.[1] as Array<{ since?: number; until?: number; limit?: number }>;
    expect(filters).toHaveLength(3);
    expect(filters[0]).toMatchObject({
      since: until - MAX_FETCH_WINDOW_DAYS * DAY,
      until,
      limit: MAX_SYNTHESIS_EVENTS,
    });
    expect(filters[1]).toMatchObject({ kinds: [0, 10002], limit: MAX_SYNTHESIS_EVENTS });
    expect(filters[2]).toMatchObject({
      kinds: [9735],
      since: until - MAX_FETCH_WINDOW_DAYS * DAY,
      until,
      limit: MAX_SYNTHESIS_EVENTS,
    });
  });

  it('Security: /fetch-activity drops forged, unrelated, and oversized relay events and enforces char budget', async () => {
    const h = createRouteHarness();
    const strangerKey = generateSecretKey();
    const zapSignerKey = generateSecretKey();
    const now = Math.floor(Date.now() / 1000) - 60;

    const validNote = signEvent(h.secretKey, 1, 'Legitimate note', [], now);
    const tamperedNote = { ...signEvent(h.secretKey, 1, 'Original', [], now + 1), content: 'Tampered' };
    const strangerNote = signEvent(strangerKey, 1, 'Unrelated author note', [], now + 2);
    const wrongRecipientZap = signEvent(zapSignerKey, 9735, '', [['p', getPublicKey(strangerKey)]], now + 3);
    const oversizedNote = signEvent(h.secretKey, 1, 'x'.repeat(MAX_SYNTHESIS_CONTENT_CHARS + 1), [], now + 4);

    mockedFetch.mockResolvedValueOnce([tamperedNote, strangerNote, wrongRecipientZap, oversizedNote, validNote]);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes', 'zaps'] });

    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { events: Array<{ id: string }>; totalEvents: number } };
    expect(json.data.totalEvents).toBe(1);
    expect(json.data.events.map((e) => e.id)).toEqual([validNote.id]);
  });

  it('Security: /fetch-activity caps high-volume relay batches to MAX_SYNTHESIS_EVENTS newest first', async () => {
    const h = createRouteHarness();
    const baseTime = Math.floor(Date.now() / 1000) - 2_000;
    const total = MAX_SYNTHESIS_EVENTS + 25;
    const allNotes = Array.from({ length: total }, (_, i) =>
      signEvent(h.secretKey, 1, `note-${i}`, [], baseTime + i)
    );
    mockedFetch.mockResolvedValueOnce(allNotes);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { events: Array<{ id: string; created_at: number }>; totalEvents: number } };
    expect(json.data.totalEvents).toBe(MAX_SYNTHESIS_EVENTS);
    expect(json.data.events[0]?.id).toBe(allNotes[total - 1]?.id);
    expect(json.data.events[MAX_SYNTHESIS_EVENTS - 1]?.id).toBe(allNotes[25]?.id);
  }, 30_000);

  it('Security: /fetch-activity verifies client-supplied events without clipping all-time batches by default window', async () => {
    const h = createRouteHarness();
    const strangerKey = generateSecretKey();
    const olderVerified = signEvent(h.secretKey, 1, 'Archive note from 2023', [], 1_700_000_000);
    const forgedClient = { ...signEvent(h.secretKey, 1, 'Fake', [], 1_700_000_001), content: 'Edited' };
    const strangerClient = signEvent(strangerKey, 1, 'Stranger note', [], 1_700_000_002);

    const res = await post(h, '/api/nostr/fetch-activity', {
      pubkey: h.pubkey,
      events: [olderVerified, forgedClient, strangerClient],
      contentTypes: ['notes'],
    });

    expect(res.status).toBe(200);
    expect(mockedFetch).not.toHaveBeenCalled();
    const json = (await res.json()) as { data: { events: Array<{ id: string }>; stats: { totalNotes: number } } };
    expect(json.data.events.map((e) => e.id)).toEqual([olderVerified.id]);
    expect(json.data.stats.totalNotes).toBe(1);
  });
});

