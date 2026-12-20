import { describe, it, expect, vi, beforeEach } from 'vitest';
import { fetchEventsFromRelays, finalizeEvent, MAX_SYNTHESIS_EVENTS } from '@nostr-newsletter/core';
import { relayEvents, relaySyncStates } from '@nostr-newsletter/db';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, fetchEventsFromRelays: vi.fn() };
});

const mockedFetch = vi.mocked(fetchEventsFromRelays);
const ARTICLE_KIND = 30023;
const STALE_AGE_SECONDS = 3_600;

type Harness = ReturnType<typeof createRouteHarness>;
type ActivityResponse = { data: { events: Array<{ id: string }>; totalEvents: number } };

function post(h: Harness, body: Record<string, unknown>) {
  return worker.fetch(signedJsonRequest('/api/nostr/fetch-activity', 'POST', h.secretKey, body), h.env, {} as ExecutionContext);
}

function sign(h: Harness, kind: number, content: string, createdAt: number, tags: string[][] = []) {
  return finalizeEvent({ kind, content, tags, created_at: createdAt }, h.secretKey);
}

async function ids(res: Response): Promise<string[]> {
  return ((await res.json()) as ActivityResponse).data.events.map((event) => event.id);
}

const NOW = () => Math.floor(Date.now() / 1000);

describe('Security: relay event cache on /api/nostr/fetch-activity', () => {
  beforeEach(() => {
    mockedFetch.mockReset();
    mockedFetch.mockResolvedValue([]);
  });

  it('Security: a fresh cache is served without calling upstream relays', async () => {
    const h = createRouteHarness();
    const note = sign(h, 1, 'cached note', NOW() - 60);
    mockedFetch.mockResolvedValueOnce([note]);

    expect(await ids(await post(h, { contentTypes: ['notes'] }))).toEqual([note.id]);
    const upstreamCalls = mockedFetch.mock.calls.length;

    expect(await ids(await post(h, { contentTypes: ['notes'] }))).toEqual([note.id]);
    expect(mockedFetch.mock.calls.length).toBe(upstreamCalls);
  });

  it('Security: a cache miss falls back to upstream relays and fills the cache', async () => {
    const h = createRouteHarness();
    const note = sign(h, 1, 'from relay', NOW() - 60);
    mockedFetch.mockResolvedValueOnce([note]);

    await post(h, { contentTypes: ['notes'] });

    expect(mockedFetch).toHaveBeenCalled();
    expect((await h.db.select().from(relayEvents)).map((row) => row.id)).toEqual([note.id]);
  });

  it('Security: refresh and stale caches query upstream, and cached events survive relay timeouts', async () => {
    const h = createRouteHarness();
    const first = sign(h, 1, 'first', NOW() - 120);
    const second = sign(h, 1, 'second', NOW() - 60);
    mockedFetch.mockResolvedValueOnce([first]);
    await post(h, { contentTypes: ['notes'] });

    const callsBefore = mockedFetch.mock.calls.length;
    mockedFetch.mockResolvedValueOnce([second]);
    const refreshed = await ids(await post(h, { contentTypes: ['notes'], refresh: true }));
    expect(mockedFetch.mock.calls.length).toBeGreaterThan(callsBefore);
    expect(refreshed.sort()).toEqual([first.id, second.id].sort());

    // Age the sync state past the TTL; every relay now times out (returns nothing).
    await h.db.update(relaySyncStates).set({ syncedAt: NOW() - STALE_AGE_SECONDS });
    const callsBeforeStale = mockedFetch.mock.calls.length;
    const afterTimeout = await ids(await post(h, { contentTypes: ['notes'] }));
    expect(mockedFetch.mock.calls.length).toBeGreaterThan(callsBeforeStale);
    expect(afterTimeout.sort()).toEqual([first.id, second.id].sort());
  });

  it('Security: forged events never enter the cache', async () => {
    const h = createRouteHarness();
    const valid = sign(h, 1, 'valid', NOW() - 60);
    const forged = { ...sign(h, 1, 'original', NOW() - 50), content: 'tampered' };
    mockedFetch.mockResolvedValueOnce([valid, forged]);

    await post(h, { contentTypes: ['notes'] });

    expect((await h.db.select().from(relayEvents)).map((row) => row.id)).toEqual([valid.id]);
  });

  it('Security: rows tampered with inside the cache are rejected when served', async () => {
    const h = createRouteHarness();
    const note = sign(h, 1, 'original', NOW() - 60);
    mockedFetch.mockResolvedValueOnce([note]);
    await post(h, { contentTypes: ['notes'] });
    await h.db.update(relayEvents).set({ eventJson: JSON.stringify({ ...note, content: 'poisoned' }) });

    expect(await ids(await post(h, { contentTypes: ['notes'] }))).toEqual([]);
  });

  it('Security: newer addressable versions replace older ones in the cache', async () => {
    const h = createRouteHarness();
    const v1 = sign(h, ARTICLE_KIND, 'v1', NOW() - 200, [['d', 'post']]);
    const v2 = sign(h, ARTICLE_KIND, 'v2', NOW() - 100, [['d', 'post']]);
    const other = sign(h, ARTICLE_KIND, 'other', NOW() - 150, [['d', 'other']]);
    mockedFetch.mockResolvedValueOnce([v1, other]);
    await post(h, { contentTypes: ['articles'] });
    mockedFetch.mockResolvedValueOnce([v2]);
    await post(h, { contentTypes: ['articles'], refresh: true });
    // An older version arriving later must not win.
    mockedFetch.mockResolvedValueOnce([v1]);
    await post(h, { contentTypes: ['articles'], refresh: true });

    const cached = (await h.db.select().from(relayEvents)).map((row) => row.id).sort();
    expect(cached).toEqual([v2.id, other.id].sort());
  });

  it('Security: caching MAX_SYNTHESIS_EVENTS events stays within D1 bound-parameter limits', async () => {
    const h = createRouteHarness();
    const base = NOW() - 5_000;
    const notes = Array.from({ length: MAX_SYNTHESIS_EVENTS + 20 }, (_, i) => sign(h, 1, `n-${i}`, base + i));
    mockedFetch.mockResolvedValueOnce(notes);

    const res = await post(h, { contentTypes: ['notes'] });

    expect(res.status).toBe(200);
    expect((await h.db.select().from(relayEvents)).length).toBe(MAX_SYNTHESIS_EVENTS);
  }, 60_000);

  it('Security: refresh must be a boolean', async () => {
    const h = createRouteHarness();
    const res = await post(h, { refresh: 'yes' });
    expect(res.status).toBe(400);
    expect(mockedFetch).not.toHaveBeenCalled();
  });
});
