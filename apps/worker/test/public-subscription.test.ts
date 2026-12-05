import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { createRouteHarness } from './helpers/route-harness';
import { rows } from './helpers/sqlite-d1';

function subscribe(body: Record<string, unknown>, headers: Record<string, string> = {}) {
  return new Request('http://localhost/api/public/subscribe', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', ...headers },
    body: JSON.stringify(body),
  });
}

describe('Public Newsletter Subscription Flow', () => {
  it('serves the embed.js Web Component script', async () => {
    const req = new Request('http://localhost/api/public/embed.js', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/javascript');
    const js = await res.text();
    expect(js).toContain('nostr-newsletter-signup');
    expect(js).toContain('customElements.define');
  });

  it('rejects POST /api/public/subscribe when creator identifier is missing', async () => {
    const h = createRouteHarness();
    const res = await worker.fetch(subscribe({ email: 'user@example.com' }), h.env, {} as any);
    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/creator identifier/i);
  });

  it('rejects POST /api/public/subscribe with invalid email format', async () => {
    const h = createRouteHarness();
    const res = await worker.fetch(subscribe({ userId: h.userId, email: 'not-an-email' }), h.env, {} as any);
    expect(res.status).toBe(400);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/valid email/i);
  });

  it('rejects GET /api/public/confirm-subscription with malformed token', async () => {
    const req = new Request('http://localhost/api/public/confirm-subscription?token=short_invalid', {
      method: 'GET',
    });

    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Invalid Confirmation Link');
  });

  it('processes a subscription and confirms it through the double opt-in link', async () => {
    const h = createRouteHarness();

    const subscribeRes = await worker.fetch(
      subscribe({ userId: h.userId, email: 'Reader@Example.com', name: 'Bob' }),
      h.env,
      {} as any
    );
    expect(subscribeRes.status).toBe(200);
    expect(((await subscribeRes.json()) as any).success).toBe(true);
    expect(rows(h.d1, 'SELECT email, status FROM contacts')).toEqual([{ email: 'reader@example.com', status: 'pending' }]);
    expect(h.env.EMAIL.send).toHaveBeenCalledTimes(1);

    const [confirmation] = rows<{ token: string }>(h.d1, 'SELECT token FROM subscription_confirmations');
    expect(confirmation!.token).toHaveLength(64);

    const confirmRes = await worker.fetch(
      new Request(`http://localhost/api/public/confirm-subscription?token=${confirmation!.token}`),
      h.env,
      {} as any
    );
    expect(confirmRes.status).toBe(200);
    expect(await confirmRes.text()).toContain('Subscription Confirmed!');
    expect(rows(h.d1, 'SELECT status FROM contacts')).toEqual([{ status: 'subscribed' }]);
  });

  it('enforces creator allowed_origins and blocks unauthorized website origins with 403', async () => {
    const h = createRouteHarness();
    h.d1.sqlite
      .prepare('UPDATE users SET allowed_origins = ? WHERE id = ?')
      .run(JSON.stringify(['https://myauthorizedblog.com']), h.userId);

    const blockedRes = await worker.fetch(
      subscribe({ userId: h.userId, email: 'spam@attacker.com' }, { Origin: 'https://malicious-spam-site.com' }),
      h.env,
      {} as any
    );
    expect(blockedRes.status).toBe(403);
    const blockedJson = (await blockedRes.json()) as any;
    expect(blockedJson.success).toBe(false);
    expect(blockedJson.error).toMatch(/not authorized/i);
    expect(rows(h.d1, 'SELECT id FROM contacts')).toHaveLength(0);

    const allowedRes = await worker.fetch(
      subscribe({ userId: h.userId, email: 'reader@goodsite.com' }, { Origin: 'https://myauthorizedblog.com' }),
      h.env,
      {} as any
    );
    expect(allowedRes.status).toBe(200);
    expect(allowedRes.headers.get('Access-Control-Allow-Origin')).toBe('https://myauthorizedblog.com');
  });
});
