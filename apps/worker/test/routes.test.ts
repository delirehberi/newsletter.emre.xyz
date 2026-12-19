import { describe, it, expect } from 'vitest';
import { createNip98Header, finalizeEvent } from '@nostr-newsletter/core';
import worker from '../src/index';
import { payloadHash } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';

describe('Worker REST Endpoints', () => {
  it('responds to /health endpoint with ok status', async () => {
    const req = new Request('http://localhost/health', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(200);
    const json = await res.json() as any;
    expect(json.status).toBe('ok');
    expect(json.service).toBe('nostr-newsletter-worker');
  });

  it('responds to root / endpoint with API info', async () => {
    const req = new Request('http://localhost/', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(200);
    const json = await res.json() as any;
    expect(json.message).toContain('Nostr Newsletter');
  });

  it('renders template preview on /api/templates/preview', async () => {
    const req = new Request('http://localhost/api/templates/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        slug: 'editorial-classic',
        context: {
          creatorName: 'Emre',
          editionNumber: 5,
          issueTitle: 'Test Issue',
        },
      }),
    });

    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(200);
    const json = await res.json() as any;
    expect(json.success).toBe(true);
    expect(json.data.html).toContain('Test Issue');
  });

  it('returns 404 with standard JSON format for unknown endpoints', async () => {
    const req = new Request('http://localhost/api/unknown-route', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);

    expect(res.status).toBe(404);
    const json = await res.json() as any;
    expect(json.success).toBe(false);
    expect(json.error).toContain('Endpoint not found');
  });

  it('rejects unauthenticated POST to /api/newsletters/:id/test-send with 401', async () => {
    const req = new Request('http://localhost/api/newsletters/test-uuid/test-send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recipientEmail: 'test@example.com' }),
    });

    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = await res.json() as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated POST to /api/newsletters/:id/compile with 401', async () => {
    const req = new Request('http://localhost/api/newsletters/test-uuid/compile', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ templateSlug: 'editorial-classic' }),
    });

    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = await res.json() as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated POST to /api/campaigns/estimate with 401', async () => {
    const req = new Request('http://localhost/api/campaigns/estimate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ newsletterId: 'test-uuid' }),
    });

    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = await res.json() as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated GET to /api/newsletters with 401', async () => {
    const req = new Request('http://localhost/api/newsletters', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = await res.json() as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated GET to /api/billing/balance with 401', async () => {
    const req = new Request('http://localhost/api/billing/balance', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated GET to /api/billing/ledger with 401', async () => {
    const req = new Request('http://localhost/api/billing/ledger', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated POST to /api/billing/invoices with 401', async () => {
    const req = new Request('http://localhost/api/billing/invoices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ packageId: 'starter' }),
    });
    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated GET to /api/billing/invoices/:id/poll with 401', async () => {
    const req = new Request('http://localhost/api/billing/invoices/inv-123/poll', { method: 'GET' });
    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('rejects unauthenticated POST to /api/billing/nwc/topup with 401', async () => {
    const req = new Request('http://localhost/api/billing/nwc/topup', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ amountCredits: 500 }),
    });
    const res = await worker.fetch(req, {} as any, {} as any);
    expect(res.status).toBe(401);
    const json = (await res.json()) as any;
    expect(json.success).toBe(false);
    expect(json.error).toMatch(/authorization header/i);
  });

  it('processes events on /api/nostr/fetch-activity and applies content type filters', async () => {
    const h = createRouteHarness();
    const { secretKey, pubkey } = h;
    const ctx = {} as ExecutionContext;
    const rawEvents = [
      finalizeEvent(
        {
          kind: 1,
          content: 'Kind 1 test note',
          tags: [],
          created_at: 1700000000,
        },
        secretKey
      ),
      finalizeEvent(
        {
          kind: 30023,
          content: '# Test Article\n\nNIP-23 article content.',
          tags: [['d', 'test-article'], ['title', 'Test Article']],
          created_at: 1700000001,
        },
        secretKey
      ),
    ];

    const fetchActivityUrl = 'http://localhost/api/nostr/fetch-activity';

    // Test 1: Fetch with articles only
    const bodyArticles = JSON.stringify({
      pubkey,
      events: rawEvents,
      contentTypes: ['articles'],
    });
    const authHeaderArticles = createNip98Header(fetchActivityUrl, 'POST', secretKey, payloadHash(bodyArticles));
    const reqArticles = new Request(fetchActivityUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeaderArticles,
      },
      body: bodyArticles,
    });

    const resArticles = await worker.fetch(reqArticles, h.env, ctx);
    expect(resArticles.status).toBe(200);
    const jsonArticles = (await resArticles.json()) as any;
    expect(jsonArticles.success).toBe(true);
    expect(jsonArticles.data.stats.totalArticles).toBe(1);
    expect(jsonArticles.data.stats.totalNotes).toBe(0);
    expect(jsonArticles.data.activities[0].articles.length).toBe(1);
    expect(jsonArticles.data.activities[0].notes.length).toBe(0);

    // Test 2: Fetch with notes only
    const bodyNotes = JSON.stringify({
      pubkey,
      events: rawEvents,
      contentTypes: ['notes'],
    });
    const authHeaderNotes = createNip98Header(fetchActivityUrl, 'POST', secretKey, payloadHash(bodyNotes));
    const reqNotes = new Request(fetchActivityUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: authHeaderNotes,
      },
      body: bodyNotes,
    });

    const resNotes = await worker.fetch(reqNotes, h.env, ctx);
    expect(resNotes.status).toBe(200);
    const jsonNotes = (await resNotes.json()) as any;
    expect(jsonNotes.success).toBe(true);
    expect(jsonNotes.data.stats.totalArticles).toBe(0);
    expect(jsonNotes.data.stats.totalNotes).toBe(1);
    expect(jsonNotes.data.activities[0].articles.length).toBe(0);
    expect(jsonNotes.data.activities[0].notes.length).toBe(1);
  });
});

