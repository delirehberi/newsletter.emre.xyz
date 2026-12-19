import { describe, it, expect, vi, afterEach } from 'vitest';
import { STARTER_CREDITS, TURNSTILE_SITEVERIFY_URL } from '@nostr-newsletter/core';
import worker from '../src/index';
import { TEST_SEND_LIMIT_PER_CREATOR, SUBSCRIBE_LIMIT_PER_IP } from '../src/middleware/rate-limit';
import { SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR } from '../src/routes/public';
import { STARTER_CLAIMS_PER_DOMAIN_PER_DAY } from '../src/routes/billing';
import { signedJsonRequest, createTestIdentity } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { balanceOf, rows, insertRow, seedNewsletter, seedContact, seedUnsubscribe, seedUser } from './helpers/sqlite-d1';

function subscribeRequest(body: Record<string, unknown>, ip = '203.0.113.7') {
  return new Request('http://localhost/api/public/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Security: public subscribe rate limits (T12)', () => {
  /** Adds creators so one IP can stay under each form's own per-IP limit. */
  function seedCreators(h: ReturnType<typeof createRouteHarness>, count: number): string[] {
    const ids = [h.userId];
    for (let i = 1; i < count; i++) {
      const id = `user_extra_${i}`;
      insertRow(h.d1, 'users', {
        id,
        pubkey: `${i}`.padStart(64, 'e'),
        npub: `npub1extra${i}`,
        role: 'creator',
        created_at: 1700000000,
        updated_at: 1700000000,
      });
      ids.push(id);
    }
    return ids;
  }

  it('Security: the N+1th subscribe from the same IP inside the window returns 429', async () => {
    const h = createRouteHarness();
    const creators = seedCreators(h, Math.ceil(SUBSCRIBE_LIMIT_PER_IP.limit / SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR.limit));
    const statuses: number[] = [];
    for (let i = 0; i <= SUBSCRIBE_LIMIT_PER_IP.limit; i++) {
      const userId = creators[Math.floor(i / SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR.limit) % creators.length];
      const res = await worker.fetch(subscribeRequest({ userId, email: `reader${i}@example.com` }), h.env, {} as any);
      statuses.push(res.status);
    }

    expect(statuses.slice(0, SUBSCRIBE_LIMIT_PER_IP.limit).every((s) => s === 200)).toBe(true);
    expect(statuses[SUBSCRIBE_LIMIT_PER_IP.limit]).toBe(429);
    expect(h.env.EMAIL.send).toHaveBeenCalledTimes(SUBSCRIBE_LIMIT_PER_IP.limit);

    // Another IP is unaffected.
    const other = await worker.fetch(subscribeRequest({ userId: h.userId, email: 'x@example.com' }, '198.51.100.1'), h.env, {} as any);
    expect(other.status).toBe(200);
  });

  it('Security: one IP is throttled on one creator form while other IPs can still subscribe', async () => {
    const h = createRouteHarness();
    const statuses: number[] = [];
    for (let i = 0; i <= SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR.limit; i++) {
      const res = await worker.fetch(subscribeRequest({ userId: h.userId, email: `bot${i}@example.com` }), h.env, {} as any);
      statuses.push(res.status);
    }
    expect(statuses.slice(0, SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR.limit).every((s) => s === 200)).toBe(true);
    expect(statuses[SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR.limit]).toBe(429);

    // Exhausting every per-IP budget from 61 IPs (more than the old shared 300/hour creator
    // budget) never locks the form for a fresh visitor.
    for (let ip = 1; ip <= 61; ip++) {
      for (let i = 0; i < SUBSCRIBE_LIMIT_PER_IP_PER_CREATOR.limit; i++) {
        await worker.fetch(
          subscribeRequest({ userId: h.userId, email: `bot${ip}-${i}@example.com` }, `10.0.${ip}.1`),
          h.env,
          {} as any
        );
      }
    }
    const visitor = await worker.fetch(
      subscribeRequest({ userId: h.userId, email: 'visitor@example.com' }, '198.51.100.99'),
      h.env,
      {} as any
    );
    expect(visitor.status).toBe(200);
  });

  it('Security: one address cannot be sent more than 3 confirmation emails a day from rotating IPs', async () => {
    const h = createRouteHarness();
    const statuses: number[] = [];
    for (let i = 0; i < 4; i++) {
      const res = await worker.fetch(subscribeRequest({ userId: h.userId, email: 'victim@example.com' }, `198.51.100.${i}`), h.env, {} as any);
      statuses.push(res.status);
    }
    expect(statuses).toEqual([200, 200, 200, 429]);
    expect(h.env.EMAIL.send).toHaveBeenCalledTimes(3);
  });

  it('a 429 carries a Retry-After header', async () => {
    const h = createRouteHarness();
    let res: Response | undefined;
    for (let i = 0; i <= SUBSCRIBE_LIMIT_PER_IP.limit; i++) {
      res = await worker.fetch(subscribeRequest({ userId: h.userId, email: `r${i}@example.com` }), h.env, {} as any);
    }
    expect(res!.status).toBe(429);
    expect(Number(res!.headers.get('Retry-After'))).toBeGreaterThan(0);
  });
});

describe('Security: Turnstile on public subscribe (T12)', () => {
  function stubSiteverify(success: boolean) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(String(input)).toBe(TURNSTILE_SITEVERIFY_URL);
      const form = init!.body as URLSearchParams;
      expect(form.get('secret')).toBe('turnstile-secret');
      return new Response(JSON.stringify({ success, 'error-codes': success ? [] : ['invalid-input-response'] }));
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  const turnstileEnv = { TURNSTILE_SECRET_KEY: 'turnstile-secret', TURNSTILE_SITE_KEY: '0x4AAAAAAA' };

  it('Security: rejects a subscribe without a Turnstile token when Turnstile is configured', async () => {
    const h = createRouteHarness({ env: turnstileEnv });
    const fetchMock = stubSiteverify(true);

    const res = await worker.fetch(subscribeRequest({ userId: h.userId, email: 'a@example.com' }), h.env, {} as any);

    expect(res.status).toBe(403);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);
  });

  it('Security: rejects a subscribe whose Turnstile token fails Siteverify', async () => {
    const h = createRouteHarness({ env: turnstileEnv });
    stubSiteverify(false);

    const res = await worker.fetch(
      subscribeRequest({ userId: h.userId, email: 'a@example.com', 'cf-turnstile-response': 'bad-token' }),
      h.env,
      {} as any
    );
    expect(res.status).toBe(403);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
  });

  it('accepts a subscribe with a valid token', async () => {
    const h = createRouteHarness({ env: turnstileEnv });
    const fetchMock = stubSiteverify(true);

    const res = await worker.fetch(
      subscribeRequest({ userId: h.userId, email: 'a@example.com', turnstileToken: 'good-token' }),
      h.env,
      {} as any
    );
    expect(res.status).toBe(200);
    expect((fetchMock.mock.calls[0]![1]!.body as URLSearchParams).get('remoteip')).toBe('203.0.113.7');
  });

  it('serves the site key to the embed script and the dashboard config', async () => {
    const h = createRouteHarness({ env: turnstileEnv });
    const embed = await (await worker.fetch(new Request('http://localhost/api/public/embed.js'), h.env, {} as any)).text();
    expect(embed).toContain('var TURNSTILE_SITE_KEY = "0x4AAAAAAA";');
    const config = (await (await worker.fetch(new Request('http://localhost/api/public/config'), h.env, {} as any)).json()) as any;
    expect(config.data.turnstileSiteKey).toBe('0x4AAAAAAA');

    const plain = createRouteHarness();
    const plainEmbed = await (await worker.fetch(new Request('http://localhost/api/public/embed.js'), plain.env, {} as any)).text();
    expect(plainEmbed).toContain('var TURNSTILE_SITE_KEY = "";');
  });
});

describe('Security: test sends are capped and charged (T12)', () => {
  function testSend(h: ReturnType<typeof createRouteHarness>, i = 0) {
    return worker.fetch(
      signedJsonRequest('/api/newsletters/nl_1/test-send', 'POST', h.secretKey, { recipientEmail: `anyone${i}@example.com` }),
      h.env,
      {} as any
    );
  }

  it('Security: a platform-sender test send costs one credit', async () => {
    const h = createRouteHarness({ balanceCredits: 3 });
    seedNewsletter(h.d1, h.userId);

    expect((await testSend(h)).status).toBe(200);
    expect(balanceOf(h.d1, h.userId)).toBe(2);
    expect(rows(h.d1, 'SELECT type, amount FROM credit_transactions')).toEqual([{ type: 'email_delivery_fee', amount: -1 }]);
  });

  it('Security: test sends without credits return 402 and send nothing', async () => {
    const h = createRouteHarness({ balanceCredits: 0 });
    seedNewsletter(h.d1, h.userId);

    expect((await testSend(h)).status).toBe(402);
    expect(h.env.EMAIL.send).not.toHaveBeenCalled();
  });

  it('Security: the test send after the daily cap returns 429', async () => {
    const h = createRouteHarness({ balanceCredits: 100 });
    seedNewsletter(h.d1, h.userId);

    for (let i = 0; i < TEST_SEND_LIMIT_PER_CREATOR.limit; i++) {
      expect((await testSend(h, i)).status).toBe(200);
    }
    expect((await testSend(h, 99)).status).toBe(429);
    expect(h.env.EMAIL.send).toHaveBeenCalledTimes(TEST_SEND_LIMIT_PER_CREATOR.limit);
    expect(balanceOf(h.d1, h.userId)).toBe(100 - TEST_SEND_LIMIT_PER_CREATOR.limit);
  });

  it('refunds the credit when the send fails', async () => {
    const h = createRouteHarness({ balanceCredits: 3, env: { EMAIL: { send: vi.fn().mockRejectedValue(new Error('down')) } } });
    seedNewsletter(h.d1, h.userId);

    const res = await testSend(h);

    expect(res.status).toBeGreaterThanOrEqual(400);
    expect(balanceOf(h.d1, h.userId)).toBe(3);
  });
});

describe('Security: starter credits require a verified NIP-05 (T12)', () => {
  function stubNip05(names: Record<string, string>) {
    const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      expect(init?.redirect).toBe('manual');
      const url = new URL(String(input));
      expect(url.pathname).toBe('/.well-known/nostr.json');
      return new Response(JSON.stringify({ names }), { status: 200 });
    });
    vi.stubGlobal('fetch', fetchMock);
    return fetchMock;
  }

  function claim(secretKey: Uint8Array, env: any, nip05?: string) {
    return worker.fetch(
      signedJsonRequest('/api/billing/starter-credits/claim', 'POST', secretKey, nip05 ? { nip05 } : {}),
      env,
      {} as any
    );
  }

  it('Security: a new account starts with zero credits', async () => {
    const h = createRouteHarness();
    const newcomer = createTestIdentity('ignored');
    const res = await worker.fetch(signedJsonRequest('/api/auth/me', 'GET', newcomer.secretKey), h.env, {} as any);
    expect(res.status).toBe(200);
    expect(((await res.json()) as any).data.balanceCredits).toBe(0);
  });

  it('Security: grants starter credits once for a NIP-05 that resolves to the pubkey', async () => {
    const h = createRouteHarness();
    stubNip05({ alice: h.pubkey });

    const first = await claim(h.secretKey, h.env, 'Alice@Example.com');
    expect(first.status).toBe(200);
    expect(((await first.json()) as any).data).toEqual({
      creditsAwarded: STARTER_CREDITS,
      newBalance: STARTER_CREDITS,
      nip05: 'alice@example.com',
    });

    expect((await claim(h.secretKey, h.env, 'alice@example.com')).status).toBe(409);
    expect(balanceOf(h.d1, h.userId)).toBe(STARTER_CREDITS);
  });

  it('Security: the same NIP-05 cannot fund a second account', async () => {
    const h = createRouteHarness();
    stubNip05({ alice: h.pubkey });
    expect((await claim(h.secretKey, h.env, 'alice@example.com')).status).toBe(200);

    const second = createTestIdentity('second');
    stubNip05({ alice: second.pubkey }); // the domain owner re-points the name
    const res = await claim(second.secretKey, h.env, 'alice@example.com');
    expect(res.status).toBe(409);
  });

  it('Security: a NIP-05 that points to another pubkey grants nothing', async () => {
    const h = createRouteHarness();
    stubNip05({ alice: 'f'.repeat(64) });

    const res = await claim(h.secretKey, h.env, 'alice@example.com');
    expect(res.status).toBe(400);
    expect(balanceOf(h.d1, h.userId)).toBe(0);
    expect(rows(h.d1, 'SELECT id FROM starter_credit_grants')).toHaveLength(0);
  });

  it('Security: NIP-05 lookups on private hosts are refused without fetching', async () => {
    const h = createRouteHarness();
    const fetchMock = stubNip05({});

    const res = await claim(h.secretKey, h.env, 'alice@metadata.google.internal');
    expect(res.status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  /** Records one grant made today to another account for each host, e.g. `user3@hosts[3]`. */
  function seedGrantsToday(h: ReturnType<typeof createRouteHarness>, hosts: string[]) {
    const now = Math.floor(Date.now() / 1000);
    hosts.forEach((host, i) => {
      const { id } = seedUser(h.d1, { id: `farm_${i}_${host}`, pubkey: `${i}:${host}` });
      insertRow(h.d1, 'starter_credit_grants', {
        id: `grant_${i}_${host}`,
        user_id: id,
        nip05: `user${i}@${host}`,
        credits: STARTER_CREDITS,
        granted_at: now,
      });
    });
  }

  /** `total` distinct hosts built by `host(i)`. */
  function hostsOf(total: number, host: (i: number) => string): string[] {
    return Array.from({ length: total }, (_, i) => host(i));
  }

  it('Security: concurrent claims cannot push a domain past its daily cap', async () => {
    const h = createRouteHarness();
    seedGrantsToday(h, hostsOf(STARTER_CLAIMS_PER_DOMAIN_PER_DAY - 1, () => 'example.com'));
    const racers = [createTestIdentity('racer_a'), createTestIdentity('racer_b')];
    const pubkeys: Record<string, string> = { racer0: racers[0]!.pubkey, racer1: racers[1]!.pubkey };

    // Hold every NIP-05 lookup until both claims have passed the cap pre-check, so they race on the insert.
    let releaseLookups!: () => void;
    const allClaimsPending = new Promise<void>((resolve) => (releaseLookups = resolve));
    let lookups = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL) => {
        const name = new URL(String(input)).searchParams.get('name')!;
        lookups += 1;
        if (lookups === racers.length) releaseLookups();
        await allClaimsPending;
        return new Response(JSON.stringify({ names: { [name]: pubkeys[name] } }), { status: 200 });
      })
    );

    const responses = await Promise.all(
      racers.map((racer, i) => claim(racer.secretKey, h.env, `racer${i}@node${i}.example.com`))
    );

    expect(responses.map((res) => res.status).sort()).toEqual([200, 429]);
    expect(rows(h.d1, 'SELECT id FROM starter_credit_grants')).toHaveLength(STARTER_CLAIMS_PER_DOMAIN_PER_DAY);
  });

  it('Security: rotating subdomains cannot exceed the registrable domain daily cap', async () => {
    const h = createRouteHarness();
    seedGrantsToday(
      h,
      hostsOf(STARTER_CLAIMS_PER_DOMAIN_PER_DAY, (i) => (i % 2 === 0 ? `x${i}.evil.com` : `a.b${i}.evil.com`))
    );
    const fetchMock = stubNip05({ alice: h.pubkey, _: h.pubkey });

    for (const nip05 of ['alice@x999.evil.com', 'alice@deep.x999.evil.com', 'evil.com']) {
      const res = await claim(h.secretKey, h.env, nip05);
      expect(res.status).toBe(429);
      expect(((await res.json()) as any).error).toContain('evil.com');
    }
    expect(fetchMock).not.toHaveBeenCalled();
    expect(balanceOf(h.d1, h.userId)).toBe(0);
    expect(rows(h.d1, 'SELECT id FROM starter_credit_grants WHERE user_id = ?', h.userId)).toHaveLength(0);
  });

  it('Security: a full domain cap does not block other registrable domains', async () => {
    const h = createRouteHarness();
    seedGrantsToday(h, [
      ...hostsOf(STARTER_CLAIMS_PER_DOMAIN_PER_DAY, (i) => `x${i}.evil.com`),
      // Distinct registrable domains under one multi-label public suffix do not share a cap.
      ...hostsOf(STARTER_CLAIMS_PER_DOMAIN_PER_DAY, (i) => `shop${i}.co.uk`),
    ]);
    stubNip05({ alice: h.pubkey });
    expect((await claim(h.secretKey, h.env, 'alice@notevil.com')).status).toBe(200);

    const second = createTestIdentity('second');
    stubNip05({ alice: second.pubkey });
    expect((await claim(second.secretKey, h.env, 'alice@bakery.co.uk')).status).toBe(200);
  });

  it('Security: free-subdomain hosts under a private suffix (github.io) share one cap', async () => {
    const h = createRouteHarness();
    seedGrantsToday(h, hostsOf(STARTER_CLAIMS_PER_DOMAIN_PER_DAY, (i) => `user${i}.github.io`));
    stubNip05({ alice: h.pubkey });
    expect((await claim(h.secretKey, h.env, 'alice@mine.github.io')).status).toBe(429);
  });

  it('uses the NIP-05 from the synced profile when none is given', async () => {
    const h = createRouteHarness();
    insertRow(h.d1, 'nostr_profiles', {
      id: 'p1',
      user_id: h.userId,
      pubkey: h.pubkey,
      nip05: 'bob@example.org',
      synced_at: 1700000000,
    });
    stubNip05({ bob: h.pubkey });

    expect((await claim(h.secretKey, h.env)).status).toBe(200);
    expect(rows(h.d1, 'SELECT nip05 FROM starter_credit_grants')).toEqual([{ nip05: 'bob@example.org' }]);
  });
});

describe('Security: double opt-in confirmation links', () => {
  function seedConfirmation(h: ReturnType<typeof createRouteHarness>, contactId: string, createdAt: number) {
    const token = 'a'.repeat(64);
    insertRow(h.d1, 'subscription_confirmations', {
      id: 'conf_1',
      user_id: h.userId,
      contact_id: contactId,
      token,
      expires_at: Math.floor(Date.now() / 1000) + 3600,
      created_at: createdAt,
    });
    return `http://localhost/api/public/confirm-subscription?token=${token}`;
  }

  it('Security: a used confirmation link does not re-subscribe a contact who later unsubscribed', async () => {
    const h = createRouteHarness();
    const contact = seedContact(h.d1, h.userId, { email: 'reader@example.com', status: 'pending' });
    const link = seedConfirmation(h, contact.id, Math.floor(Date.now() / 1000) - 60);

    expect((await worker.fetch(new Request(link), h.env, {} as any)).status).toBe(200);
    h.d1.sqlite.prepare("UPDATE contacts SET status = 'unsubscribed'").run();
    seedUnsubscribe(h.d1, h.userId, 'reader@example.com', Math.floor(Date.now() / 1000));

    const reuse = await worker.fetch(new Request(link), h.env, {} as any);
    expect(await reuse.text()).toContain('Already Confirmed');
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'unsubscribed' }]);
    expect(rows(h.d1, 'SELECT id FROM unsubscribes')).toHaveLength(1);
  });

  it('Security: a link issued before the latest unsubscribe is refused', async () => {
    const h = createRouteHarness();
    const now = Math.floor(Date.now() / 1000);
    const contact = seedContact(h.d1, h.userId, { email: 'reader@example.com', status: 'unsubscribed' });
    const link = seedConfirmation(h, contact.id, now - 600);
    seedUnsubscribe(h.d1, h.userId, 'reader@example.com', now - 60);

    const res = await worker.fetch(new Request(link), h.env, {} as any);
    expect(res.status).toBe(400);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'unsubscribed' }]);
  });

  it('confirming a fresh opt-in re-subscribes the address and clears its old unsubscribe record', async () => {
    const h = createRouteHarness();
    const now = Math.floor(Date.now() / 1000);
    const contact = seedContact(h.d1, h.userId, { email: 'reader@example.com', status: 'pending' });
    seedUnsubscribe(h.d1, h.userId, 'reader@example.com', now - 600);
    const link = seedConfirmation(h, contact.id, now - 60);

    expect((await worker.fetch(new Request(link), h.env, {} as any)).status).toBe(200);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'subscribed' }]);
    expect(rows(h.d1, 'SELECT id FROM unsubscribes')).toHaveLength(0);
  });
});
