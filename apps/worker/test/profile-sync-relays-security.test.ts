import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { NostrEvent } from 'nostr-tools';
import worker from '../src/index';
import { DEFAULT_BOOTSTRAP_RELAYS } from '@nostr-newsletter/core';
import { MAX_DISCOVERED_RELAYS } from '../src/routes/nostr';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';

const { querySyncMock, closeMock } = vi.hoisted(() => ({
  querySyncMock: vi.fn(),
  closeMock: vi.fn(),
}));

vi.mock('nostr-tools', async (importOriginal) => {
  const actual = await importOriginal<typeof import('nostr-tools')>();
  class MockSimplePool {
    querySync = querySyncMock;
    close = closeMock;
  }
  return { ...actual, SimplePool: MockSimplePool };
});

const ctx = {} as ExecutionContext;

function nip65Event(pubkey: string, relayTags: string[][]): NostrEvent {
  return {
    id: 'a'.repeat(64),
    pubkey,
    sig: 'b'.repeat(128),
    kind: 10002,
    created_at: 1_760_000_000,
    content: '',
    tags: relayTags,
  };
}

/** Returns the NIP-65 list on the bootstrap query and no kind 0 on the profile query. */
function mockNip65Relays(pubkey: string, relayTags: string[][]) {
  querySyncMock.mockReset();
  closeMock.mockReset();
  querySyncMock.mockResolvedValueOnce([nip65Event(pubkey, relayTags)]).mockResolvedValueOnce([]);
}

function syncProfile(h: ReturnType<typeof createRouteHarness>) {
  return worker.fetch(signedJsonRequest('/api/auth/profile/sync', 'POST', h.secretKey, {}), h.env, ctx);
}

function profileQueryRelays(): string[] {
  const call = querySyncMock.mock.calls[1];
  return (call?.[0] ?? []) as string[];
}

describe('Security: SSRF relay validation on /api/auth/profile/sync', () => {
  beforeEach(() => {
    querySyncMock.mockReset();
    closeMock.mockReset();
  });

  it('SSRF: never connects to private, insecure, or non-wss NIP-65 write relays', async () => {
    const h = createRouteHarness();
    mockNip65Relays(h.pubkey, [
      ['r', 'wss://127.0.0.1:4848', 'write'],
      ['r', 'ws://internal-host.example.com', 'write'],
      ['r', 'wss://169.254.169.254', 'write'],
      ['r', 'wss://user:pass@relay.example.com', 'write'],
      ['r', 'wss://relay.safe.example.com', 'write'],
    ]);

    const res = await syncProfile(h);

    expect(res.status).toBe(404);
    expect(profileQueryRelays()).toEqual(['wss://relay.safe.example.com']);
    const everyRelayQueried = querySyncMock.mock.calls.flatMap((call) => call[0] as string[]);
    for (const relay of everyRelayQueried) {
      expect(relay).not.toMatch(/127\.0\.0\.1|169\.254|internal-host|^ws:|user:pass/);
    }
  });

  it('Security: caps discovered NIP-65 write relays at MAX_DISCOVERED_RELAYS', async () => {
    const h = createRouteHarness();
    const publicRelays = Array.from({ length: MAX_DISCOVERED_RELAYS + 20 }, (_, i) => `wss://outbox${i}.example.com`);
    mockNip65Relays(
      h.pubkey,
      publicRelays.map((url) => ['r', url, 'write'])
    );

    await syncProfile(h);

    expect(profileQueryRelays()).toEqual(publicRelays.slice(0, MAX_DISCOVERED_RELAYS));
  });

  it('Security: falls back to bootstrap relays when every discovered write relay is rejected', async () => {
    const h = createRouteHarness();
    mockNip65Relays(h.pubkey, [['r', 'wss://127.0.0.1', 'write']]);

    await syncProfile(h);

    expect(profileQueryRelays()).toEqual([...DEFAULT_BOOTSTRAP_RELAYS]);
  });

  it('Security: closes the bootstrap sockets and every discovered relay socket', async () => {
    const h = createRouteHarness();
    mockNip65Relays(h.pubkey, [['r', 'wss://relay.safe.example.com', 'write']]);

    await syncProfile(h);

    expect(closeMock).toHaveBeenCalledTimes(1);
    const closed = closeMock.mock.calls[0]?.[0] as string[];
    expect(closed).toEqual(expect.arrayContaining([...DEFAULT_BOOTSTRAP_RELAYS, 'wss://relay.safe.example.com']));
  });

  it('Security: closes all sockets even when a relay query fails', async () => {
    const h = createRouteHarness();
    querySyncMock.mockReset();
    closeMock.mockReset();
    querySyncMock.mockRejectedValueOnce(new Error('relay unreachable'));

    const res = await syncProfile(h);

    expect(res.status).toBe(500);
    expect(closeMock).toHaveBeenCalledTimes(1);
    expect(closeMock.mock.calls[0]?.[0]).toEqual([...DEFAULT_BOOTSTRAP_RELAYS]);
  });
});
