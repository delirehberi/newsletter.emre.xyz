import { describe, it, expect } from 'vitest';
import { createNip98Header, verifyNip98Header } from '@nostr-newsletter/core';
import worker from '../src/index';
import { D1ReplayStore } from '../src/middleware/replay-store';
import { resolveExpectedNip98Url, parseApiOrigins } from '../src/middleware/auth';
import { payloadHash } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { createSqliteTestDb, rows } from './helpers/sqlite-d1';

function request(url: string, method: string, authorization: string, body?: string, headers: Record<string, string> = {}) {
  return new Request(url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: authorization, ...headers },
    body,
  });
}

describe('NIP-98: replay protection shared across isolates (T13)', () => {
  it('NIP-98: the same token is rejected through a second, separate store backed by the shared database', async () => {
    const { db } = createSqliteTestDb();
    const { secretKey } = createRouteHarness();
    const url = 'https://api.example.com/api/auth/me';
    const header = createNip98Header(url, 'GET', secretKey);

    // Two isolates: two store instances, one shared D1 database.
    const first = await verifyNip98Header(header, url, 'GET', { replayStore: new D1ReplayStore(db) });
    const second = await verifyNip98Header(header, url, 'GET', { replayStore: new D1ReplayStore(db) });

    expect(first.valid).toBe(true);
    expect(second.valid).toBe(false);
    expect(second.error).toMatch(/Replay attack detected/);
  });

  it('NIP-98: concurrent use of one token is accepted exactly once', async () => {
    const { db } = createSqliteTestDb();
    const { secretKey } = createRouteHarness();
    const url = 'https://api.example.com/api/auth/me';
    const header = createNip98Header(url, 'GET', secretKey);

    const results = await Promise.all(
      Array.from({ length: 5 }, () => verifyNip98Header(header, url, 'GET', { replayStore: new D1ReplayStore(db) }))
    );
    expect(results.filter((r) => r.valid)).toHaveLength(1);
  });

  it('NIP-98: a replayed request is rejected by the worker and recorded with an expiry', async () => {
    const h = createRouteHarness();
    const url = 'http://localhost/api/auth/me';
    const header = createNip98Header(url, 'GET', h.secretKey);

    const first = await worker.fetch(request(url, 'GET', header), h.env, {} as any);
    const replay = await worker.fetch(request(url, 'GET', header), h.env, {} as any);

    expect(first.status).toBe(200);
    expect(replay.status).toBe(401);
    const [record] = rows<{ expires_at: number }>(h.d1, 'SELECT expires_at FROM nip98_replays');
    expect(record!.expires_at).toBeGreaterThan(Math.floor(Date.now() / 1000));
  });
});

describe('NIP-98: payload binding (T13)', () => {
  const url = 'http://localhost/api/contacts';
  const body = JSON.stringify({ email: 'reader@example.com' });

  it('NIP-98: a request with a body but no payload tag is rejected', async () => {
    const h = createRouteHarness();
    const res = await worker.fetch(request(url, 'POST', createNip98Header(url, 'POST', h.secretKey), body), h.env, {} as any);
    expect(res.status).toBe(401);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it('NIP-98: a token signed for a different body is rejected', async () => {
    const h = createRouteHarness();
    const signedFor = JSON.stringify({ email: 'other@example.com' });
    const header = createNip98Header(url, 'POST', h.secretKey, payloadHash(signedFor));
    const res = await worker.fetch(request(url, 'POST', header, body), h.env, {} as any);
    expect(res.status).toBe(401);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it('NIP-98: a token whose payload tag matches the body is accepted, and the handler still reads the body', async () => {
    const h = createRouteHarness();
    const header = createNip98Header(url, 'POST', h.secretKey, payloadHash(body));
    const res = await worker.fetch(request(url, 'POST', header, body), h.env, {} as any);
    expect(res.status).toBe(200);
    expect(rows(h.d1, 'SELECT email FROM contacts')).toEqual([{ email: 'reader@example.com' }]);
  });
});

describe('NIP-98: expected URL comes from the request or the API_ORIGINS allowlist (T14)', () => {
  it('NIP-98: a token whose u tag has a foreign host is rejected even when x-forwarded-host names that host', async () => {
    const h = createRouteHarness();
    const header = createNip98Header('https://other-service.example/api/auth/me', 'GET', h.secretKey);
    const res = await worker.fetch(
      request('https://newsletter.example.com/api/auth/me', 'GET', header, undefined, {
        'x-forwarded-host': 'other-service.example',
        'x-forwarded-proto': 'https',
      }),
      h.env,
      {} as any
    );
    expect(res.status).toBe(401);
  });

  it('NIP-98: a token signed for an allowlisted API origin is accepted for the same path', async () => {
    const h = createRouteHarness();
    h.env.API_ORIGINS = 'https://newsletter.example.com';
    const header = createNip98Header('https://newsletter.example.com/api/auth/me', 'GET', h.secretKey);
    const res = await worker.fetch(
      request('https://worker.internal.example/api/auth/me', 'GET', header),
      h.env,
      {} as any
    );
    expect(res.status).toBe(200);
  });

  it('NIP-98: an allowlisted origin does not allow a different path', async () => {
    const h = createRouteHarness();
    h.env.API_ORIGINS = 'https://newsletter.example.com';
    const header = createNip98Header('https://newsletter.example.com/api/billing/balance', 'GET', h.secretKey);
    const res = await worker.fetch(request('https://worker.internal.example/api/auth/me', 'GET', header), h.env, {} as any);
    expect(res.status).toBe(401);
  });

  it('resolveExpectedNip98Url only substitutes allowlisted origins', () => {
    const origins = parseApiOrigins(' https://a.example , not a url, https://b.example/ignored-path ');
    expect(origins).toEqual(['https://a.example', 'https://b.example']);

    const tokenFor = (u: string) => `Nostr ${btoa(JSON.stringify({ tags: [['u', u]] }))}`;
    expect(resolveExpectedNip98Url('https://worker.dev/api/x?y=1', tokenFor('https://a.example/api/x?y=1'), origins)).toBe(
      'https://a.example/api/x?y=1'
    );
    expect(resolveExpectedNip98Url('https://worker.dev/api/x', tokenFor('https://evil.example/api/x'), origins)).toBe(
      'https://worker.dev/api/x'
    );
    expect(resolveExpectedNip98Url('https://worker.dev/api/x', 'Nostr not-base64', origins)).toBe('https://worker.dev/api/x');
  });
});
