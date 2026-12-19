import { describe, it, expect } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import {
  createInMemoryEventCacheStore, readRelayCache, writeRelayCache, mergeEvents,
  RELAY_CACHE_TTL_SECONDS,
} from '../src';

const key = generateSecretKey();
const NOW = 1_800_000_000;
const sign = (kind: number, content: string, created_at: number, tags: string[][] = []) =>
  finalizeEvent({ kind, content, tags, created_at }, key);

describe('Security: relay event cache', () => {
  const note = sign(1, 'hello', NOW - 10);
  const scoped = [{ authors: [note.pubkey], kinds: [1, 30023] }];

  it('drops forged events on write and serves valid ones fresh until the TTL passes', async () => {
    const store = createInMemoryEventCacheStore();
    const forged = { ...sign(1, 'x', NOW - 5), content: 'tampered' };
    await writeRelayCache(store, [note.pubkey], scoped, [note, forged], { now: NOW, synced: true });

    const fresh = await readRelayCache(store, [note.pubkey], scoped, { now: NOW + 1 });
    expect(fresh).toEqual({ events: [note], fresh: true });
    const stale = await readRelayCache(store, [note.pubkey], scoped, { now: NOW + RELAY_CACHE_TTL_SECONDS });
    expect(stale.fresh).toBe(false);
    expect(stale.events).toEqual([note]);
  });

  it('is never fresh on refresh, for an unsynced author, or for a wider window than was fetched', async () => {
    const store = createInMemoryEventCacheStore();
    const windowed = [{ authors: [note.pubkey], kinds: [1], since: NOW - 100 }];
    await writeRelayCache(store, [note.pubkey], windowed, [note], { now: NOW, synced: true });

    expect((await readRelayCache(store, [note.pubkey], windowed, { now: NOW, refresh: true })).fresh).toBe(false);
    expect((await readRelayCache(store, [note.pubkey], [{ authors: [note.pubkey], kinds: [1], since: NOW - 500 }], { now: NOW })).fresh).toBe(false);
    expect((await readRelayCache(store, [note.pubkey], [{ authors: [note.pubkey], kinds: [1] }], { now: NOW })).fresh).toBe(false);
    const empty = createInMemoryEventCacheStore();
    expect((await readRelayCache(empty, [note.pubkey], windowed, { now: NOW })).fresh).toBe(false);
  });

  it('keeps the newest addressable version and breaks created_at ties by lowest id', async () => {
    const store = createInMemoryEventCacheStore();
    const old = sign(30023, 'old', NOW - 100, [['d', 'a']]);
    const newer = sign(30023, 'new', NOW - 50, [['d', 'a']]);
    await writeRelayCache(store, [old.pubkey], scoped, [newer, old], { now: NOW, synced: false });
    expect((await readRelayCache(store, [old.pubkey], scoped, { now: NOW })).events).toEqual([newer]);

    const tieA = sign(30023, 'tie-a', NOW - 20, [['d', 'b']]);
    const tieB = sign(30023, 'tie-b', NOW - 20, [['d', 'b']]);
    const [lowest] = [tieA, tieB].sort((a, b) => a.id.localeCompare(b.id));
    expect(mergeEvents([tieA], [tieB])).toEqual([lowest]);
  });

  it('does not serve events outside the requested filters even if the store holds them', async () => {
    const store = createInMemoryEventCacheStore();
    const article = sign(30023, 'a', NOW - 10, [['d', 'x']]);
    await store.put([note, article], NOW);
    const notesOnly = [{ authors: [note.pubkey], kinds: [1] }];
    expect((await readRelayCache(store, [note.pubkey], notesOnly, { now: NOW })).events).toEqual([note]);
  });
});
