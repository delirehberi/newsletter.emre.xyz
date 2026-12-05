import { describe, it, expect, vi, beforeEach } from 'vitest';
import { finalizeEvent, generateSecretKey } from 'nostr-tools';
import { synthesizeNewsletter, GEMINI_MODELS, MAX_SYNTHESIS_CONTENT_CHARS } from '@nostr-newsletter/core';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { balanceOf, rows } from './helpers/sqlite-d1';

vi.mock('@nostr-newsletter/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@nostr-newsletter/core')>();
  return { ...actual, synthesizeNewsletter: vi.fn() };
});

const mockedSynthesize = vi.mocked(synthesizeNewsletter);

const SYNTHESIS = {
  content: {
    issueTitle: 'Weekly Digest',
    issueSubtitle: 'Notes from the week',
    introduction: 'Hello',
    sections: [],
  },
  tokensUsed: 100,
} as any;

function synthesize(h: ReturnType<typeof createRouteHarness>) {
  return worker.fetch(
    signedJsonRequest('/api/newsletters/synthesize', 'POST', h.secretKey, {
      modelTier: 'gemini-3.8-flash',
      rawEvents: [],
    }),
    h.env,
    {} as any
  );
}

describe('Security: AI synthesis credits (T7)', () => {
  beforeEach(() => {
    mockedSynthesize.mockReset();
  });

  it('Security: charges before calling Gemini and refunds when synthesis fails', async () => {
    const h = createRouteHarness({ balanceCredits: 20, env: { GEMINI_API_KEY: 'test-key' } });
    let balanceDuringCall = -1;
    mockedSynthesize.mockImplementation(async () => {
      balanceDuringCall = balanceOf(h.d1, h.userId);
      throw new Error('503 UNAVAILABLE');
    });

    const res = await synthesize(h);

    expect(res.status).toBe(500);
    expect(balanceDuringCall).toBe(15);
    expect(balanceOf(h.d1, h.userId)).toBe(20);
    const txs = rows(h.d1, 'SELECT type, amount FROM credit_transactions ORDER BY created_at, amount');
    expect(txs).toEqual([
      { type: 'ai_generation_fee', amount: -5 },
      { type: 'refund', amount: 5 },
    ]);
    expect(rows(h.d1, 'SELECT total_consumed FROM credit_ledger')).toEqual([{ total_consumed: 0 }]);
  });

  it('Security: insufficient credits return 402 without calling Gemini', async () => {
    const h = createRouteHarness({ balanceCredits: 4, env: { GEMINI_API_KEY: 'test-key' } });

    const res = await synthesize(h);

    expect(res.status).toBe(402);
    expect(mockedSynthesize).not.toHaveBeenCalled();
    expect(balanceOf(h.d1, h.userId)).toBe(4);
  });

  it('Security: parallel syntheses against a balance that covers one: exactly one is charged and runs', async () => {
    const h = createRouteHarness({ balanceCredits: 7, env: { GEMINI_API_KEY: 'test-key' } });
    mockedSynthesize.mockResolvedValue(SYNTHESIS);

    const statuses = (await Promise.all([synthesize(h), synthesize(h)])).map((r) => r.status).sort();

    expect(statuses).toEqual([200, 402]);
    expect(mockedSynthesize).toHaveBeenCalledTimes(1);
    expect(balanceOf(h.d1, h.userId)).toBe(2);
    expect(rows(h.d1, 'SELECT id FROM newsletters')).toHaveLength(1);
  });
});

describe('Security: AI synthesis input validation (T25)', () => {
  beforeEach(() => {
    mockedSynthesize.mockReset();
    mockedSynthesize.mockResolvedValue(SYNTHESIS);
  });

  function post(h: ReturnType<typeof createRouteHarness>, body: Record<string, unknown>) {
    return worker.fetch(
      signedJsonRequest('/api/newsletters/synthesize', 'POST', h.secretKey, body),
      h.env,
      {} as any
    );
  }

  async function expectRejectedWithoutCharge(
    h: ReturnType<typeof createRouteHarness>,
    body: Record<string, unknown>,
    message: RegExp
  ) {
    const res = await post(h, body);
    expect(res.status).toBe(400);
    const json = (await res.json()) as { error: string };
    expect(json.error).toMatch(message);
    expect(mockedSynthesize).not.toHaveBeenCalled();
    expect(balanceOf(h.d1, h.userId)).toBe(50);
    expect(rows(h.d1, 'SELECT id FROM credit_transactions')).toHaveLength(0);
  }

  it('Security: unknown models are rejected with 400 before any debit', async () => {
    const h = createRouteHarness({ balanceCredits: 50, env: { GEMINI_API_KEY: 'test-key' } });
    await expectRejectedWithoutCharge(h, { modelTier: 'gemini-free-forever' }, /modelTier/);
  });

  it('Security: client-built authorActivity is rejected with 400', async () => {
    const h = createRouteHarness({ balanceCredits: 50, env: { GEMINI_API_KEY: 'test-key' } });
    await expectRejectedWithoutCharge(h, { authorActivity: { notes: [] } }, /authorActivity/);
  });

  it('Security: unknown template slugs are rejected with 400', async () => {
    const h = createRouteHarness({ balanceCredits: 50, env: { GEMINI_API_KEY: 'test-key' } });
    await expectRejectedWithoutCharge(h, { templateSlug: '../../etc/passwd' }, /templateSlug/);
  });

  it('Security: forged events are rejected with 400', async () => {
    const h = createRouteHarness({ balanceCredits: 50, env: { GEMINI_API_KEY: 'test-key' } });
    const forged = { ...finalizeEvent({ kind: 1, content: 'real', tags: [], created_at: 1 }, h.secretKey), content: 'fake' };
    await expectRejectedWithoutCharge(h, { rawEvents: [forged] }, /invalid id or signature/);
  });

  it('Security: oversized event payloads are rejected with 400', async () => {
    const h = createRouteHarness({ balanceCredits: 50, env: { GEMINI_API_KEY: 'test-key' } });
    const big = finalizeEvent(
      { kind: 1, content: 'x'.repeat(MAX_SYNTHESIS_CONTENT_CHARS + 1), tags: [], created_at: 1 },
      h.secretKey
    );
    await expectRejectedWithoutCharge(h, { rawEvents: [big] }, /too large/);
  });

  it('Security: premium model is billed at its registry price and only author events reach Gemini', async () => {
    const h = createRouteHarness({ balanceCredits: 50, env: { GEMINI_API_KEY: 'test-key' } });
    const own = finalizeEvent({ kind: 1, content: 'mine', tags: [], created_at: 1_760_000_000 }, h.secretKey);
    const stranger = finalizeEvent({ kind: 1, content: 'theirs', tags: [], created_at: 1_760_000_000 }, generateSecretKey());

    const res = await post(h, { modelTier: 'gemini-3.1-pro-preview', rawEvents: [own, stranger] });

    expect(res.status).toBe(200);
    expect(balanceOf(h.d1, h.userId)).toBe(50 - GEMINI_MODELS['gemini-3.1-pro-preview'].creditCost);
    const activity = mockedSynthesize.mock.calls[0]?.[0];
    expect(activity?.notes.map((n) => n.content)).toEqual(['mine']);
  });
});
