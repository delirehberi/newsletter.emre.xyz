import { describe, it, expect } from 'vitest';
import worker from '../src/index';

describe('Worker Routes Security & Authorization Audit', () => {
  const protectedEndpoints = [
    { path: '/api/newsletters', method: 'GET' },
    { path: '/api/newsletters', method: 'POST' },
    { path: '/api/newsletters/nl-123/compile', method: 'POST' },
    { path: '/api/newsletters/nl-123/test-send', method: 'POST' },
    { path: '/api/contacts', method: 'GET' },
    { path: '/api/contacts', method: 'POST' },
    { path: '/api/campaigns', method: 'GET' },
    { path: '/api/campaigns', method: 'POST' },
    { path: '/api/billing/balance', method: 'GET' },
    { path: '/api/billing/invoices', method: 'POST' },
    { path: '/api/webhooks', method: 'GET' },
    { path: '/api/webhooks', method: 'POST' },
    { path: '/api/providers', method: 'GET' },
  ];

  for (const { path, method } of protectedEndpoints) {
    it(`rejects unauthenticated ${method} ${path} with 401 status`, async () => {
      const req = new Request(`http://localhost${path}`, { method });
      const res = await worker.fetch(req, {} as any, {} as any);

      expect(res.status).toBe(401);
      const json = (await res.json()) as any;
      expect(json.success).toBe(false);
      expect(json.error).toMatch(/authorization header/i);
    });
  }

  it('rejects malformed Bearer/Nostr token', async () => {
    const req = new Request('http://localhost/api/contacts', {
      method: 'GET',
      headers: {
        Authorization: 'Nostr not_a_valid_base64_json',
      },
    });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
  });

  it('rejects unsupported authorization scheme', async () => {
    const req = new Request('http://localhost/api/contacts', {
      method: 'GET',
      headers: {
        Authorization: 'Basic dXNlcjpwYXNz',
      },
    });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/must be nostr or bearer/i);
  });

  it('attaches standard HTTP security headers to all responses', async () => {
    const req = new Request('http://localhost/health', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(200);
    expect(res.headers.get('x-content-type-options')).toBe('nosniff');
    expect(res.headers.get('x-frame-options')).toBe('DENY');
    expect(res.headers.get('referrer-policy')).toBe('strict-origin-when-cross-origin');
    expect(res.headers.get('permissions-policy')).toBe('accelerometer=(), camera=(), microphone=(), geolocation=()');
    expect(res.headers.get('strict-transport-security')).toContain('max-age=31536000');
  });

  it('rejects malformed contactId on public unsubscribe endpoint', async () => {
    const req = new Request('http://localhost/api/public/unsubscribe?id=malformed%20id%20with%20spaces%20<script>', {
      method: 'GET',
    });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(400);
    const html = await res.text();
    expect(html).toContain('Invalid Unsubscribe Link');
  });
});

