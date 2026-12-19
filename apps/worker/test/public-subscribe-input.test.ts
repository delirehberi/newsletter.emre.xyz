import { describe, it, expect, vi, afterEach } from 'vitest';
import worker from '../src/index';
import { encryptWithAppSecret } from '../src/middleware/encryption';
import { TEST_APP_SECRET } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { rows, insertRow } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;

function subscribe(body: unknown, ip = '203.0.113.20'): Request {
  return new Request('http://localhost/api/public/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': ip },
    body: JSON.stringify(body),
  });
}

function confirm(token: string): Request {
  return new Request(`http://localhost/api/public/confirm-subscription?token=${token}`);
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Security: public subscribe input handling (T17)', () => {
  for (const userId of [42, { $ne: null }, ['user_owner']]) {
    it(`Security: a non-string userId (${JSON.stringify(userId)}) returns 400, not 500`, async () => {
      const h = createRouteHarness();
      const res = await worker.fetch(subscribe({ userId, email: 'reader@example.com' }), h.env, ctx);

      expect(res.status).toBe(400);
      expect(rows(h.d1, 'SELECT id FROM contacts')).toEqual([]);
    });
  }

  it('Security: non-string email and name values are rejected or ignored without a 500', async () => {
    const h = createRouteHarness();
    const badEmail = await worker.fetch(subscribe({ userId: h.userId, email: { x: 1 } }), h.env, ctx);
    expect(badEmail.status).toBe(400);

    const badName = await worker.fetch(
      subscribe({ userId: h.userId, email: 'reader@example.com', name: 7, source: ['x'], timezone: 3 }),
      h.env,
      ctx
    );
    expect(badName.status).toBe(200);
    expect(rows(h.d1, 'SELECT name, timezone FROM contacts')).toEqual([{ name: null, timezone: 'UTC' }]);
    expect(rows(h.d1, 'SELECT source FROM subscription_confirmations')).toEqual([{ source: 'web_form' }]);
  });

  it('Security: an over-long creator identifier returns 400', async () => {
    const h = createRouteHarness();
    const res = await worker.fetch(subscribe({ userId: 'x'.repeat(129), email: 'reader@example.com' }), h.env, ctx);

    expect(res.status).toBe(400);
  });

  it('an invalid timezone is stored as UTC and a valid one is kept', async () => {
    const h = createRouteHarness();
    await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com', timezone: 'Mars/Olympus' }), h.env, ctx);
    await worker.fetch(subscribe({ userId: h.userId, email: 'b@example.com', timezone: 'Europe/Istanbul' }), h.env, ctx);

    expect(rows(h.d1, 'SELECT email, timezone FROM contacts ORDER BY email')).toEqual([
      { email: 'a@example.com', timezone: 'UTC' },
      { email: 'b@example.com', timezone: 'Europe/Istanbul' },
    ]);
  });

  it('a resubscribe without a timezone keeps the contact timezone', async () => {
    const h = createRouteHarness();
    await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com', timezone: 'Asia/Tokyo' }), h.env, ctx);
    await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com' }), h.env, ctx);

    expect(rows(h.d1, 'SELECT timezone FROM contacts')).toEqual([{ timezone: 'Asia/Tokyo' }]);
  });

  it('the source label is truncated to 64 characters', async () => {
    const h = createRouteHarness();
    await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com', source: 's'.repeat(500) }), h.env, ctx);

    expect(rows(h.d1, 'SELECT source FROM subscription_confirmations')).toEqual([{ source: 's'.repeat(64) }]);
  });

  it('Security: a second subscribe expires the first confirmation link', async () => {
    const h = createRouteHarness();
    await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com' }), h.env, ctx);
    await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com' }), h.env, ctx);

    const tokens = rows<{ token: string }>(h.d1, 'SELECT token FROM subscription_confirmations ORDER BY rowid');
    expect(tokens).toHaveLength(2);

    const oldLink = await worker.fetch(confirm(tokens[0]!.token), h.env, ctx);
    expect(await oldLink.text()).toContain('Confirmation Link Expired');
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'pending' }]);

    const newLink = await worker.fetch(confirm(tokens[1]!.token), h.env, ctx);
    expect(newLink.status).toBe(200);
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'subscribed' }]);
  });

  it('sends the opt-in email through the default provider key, not an older non-default one', async () => {
    const h = createRouteHarness();
    for (const [id, fromEmail, isDefault, createdAt] of [
      ['key_old', 'old@creator.example', 0, 1700000000],
      ['key_default', 'default@creator.example', 1, 1700000100],
    ] as const) {
      const { encryptedPayload } = await encryptWithAppSecret(JSON.stringify({ apiKey: `re_${id}` }), TEST_APP_SECRET);
      insertRow(h.d1, 'provider_keys', {
        id,
        user_id: h.userId,
        provider: 'resend',
        from_email: fromEmail,
        encrypted_config: encryptedPayload,
        iv: 'x',
        auth_tag: 'x',
        is_default: isDefault,
        verified: 1,
        created_at: createdAt,
        updated_at: createdAt,
      });
    }
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ data: [{ id: 'msg_1' }] }), { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    const res = await worker.fetch(subscribe({ userId: h.userId, email: 'a@example.com' }), h.env, ctx);

    expect(res.status).toBe(200);
    expect(fetchMock).toHaveBeenCalled();
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(String(init.body)).toContain('default@creator.example');
    expect(String(init.body)).not.toContain('old@creator.example');
    expect((init.headers as Record<string, string>).Authorization).toBe('Bearer re_key_default');
  });
});
