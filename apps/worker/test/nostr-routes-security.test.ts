import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchEventsFromRelays } from '@nostr-newsletter/core';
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
      {
        id: 'a'.repeat(64),
        pubkey: h.pubkey,
        sig: 'b'.repeat(128),
        kind: 10002,
        created_at: 1_760_000_000,
        content: '',
        tags: [
          ['r', 'wss://127.0.0.1:4848', 'write'],
          ['r', 'ws://insecure.example.com', 'write'],
          ['r', 'wss://metadata.internal', 'write'],
          ...publicRelays.map((url) => ['r', url, 'write']),
        ],
      },
    ]);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    const outboxRelays = mockedFetch.mock.calls[1]?.[0] ?? [];
    expect(outboxRelays).toEqual(publicRelays.slice(0, MAX_DISCOVERED_RELAYS));
  });

  it('SSRF: ignores kind 10002 lists published by pubkeys that were not requested', async () => {
    const h = createRouteHarness();
    mockedFetch.mockResolvedValueOnce([
      {
        id: 'c'.repeat(64),
        pubkey: pubkeyHex(7),
        sig: 'd'.repeat(128),
        kind: 10002,
        created_at: 1_760_000_000,
        content: '',
        tags: [['r', 'wss://attacker-chosen.example.com', 'write']],
      },
    ]);

    const res = await post(h, '/api/nostr/fetch-activity', { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    expect(mockedFetch).toHaveBeenCalledTimes(1);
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

  it('Security: applies the maximum window as the default since', async () => {
    const h = createRouteHarness();
    const until = Math.floor(Date.now() / 1000) - 60;

    const res = await post(h, '/api/nostr/fetch-activity', { until, contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    const filters = mockedFetch.mock.calls[0]?.[1] as Array<{ since?: number; until?: number }>;
    expect(filters[0]).toMatchObject({ since: until - MAX_FETCH_WINDOW_DAYS * DAY, until });
  });
});

