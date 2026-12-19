import { describe, it, expect, vi, afterEach } from 'vitest';
import { creditLedger, creditTransactions, lightningInvoices } from '@nostr-newsletter/db';
import worker from '../src/index';
import { createPreimagePair } from '../../../packages/core/test/helpers/bolt11';
import {
  createMockDb,
  createTestEnv,
  createTestIdentity,
  signedJsonRequest,
} from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { insertRow, balanceOf, rows } from './helpers/sqlite-d1';

function pendingInvoice(paymentHash: string, overrides: Record<string, unknown> = {}) {
  return {
    id: 'inv_1',
    userId: 'user_owner',
    paymentRequest: 'lnbc...',
    paymentHash,
    amountSats: 160_000,
    creditsAwarded: 2000,
    status: 'pending',
    expiresAt: Math.floor(Date.now() / 1000) + 3600,
    paidAt: null,
    nwcPreimage: null,
    verifyUrl: null,
    createdAt: Math.floor(Date.now() / 1000),
    ...overrides,
  };
}

function ledgerWrites(writes: ReturnType<typeof createMockDb>['writes']) {
  return {
    ledgerUpdates: writes.updates.filter((w) => w.table === creditLedger),
    ledgerInserts: writes.inserts.filter((w) => w.table === creditLedger),
    transactions: writes.inserts.filter((w) => w.table === creditTransactions),
    invoicePaid: writes.updates.filter((w) => w.table === lightningInvoices && (w.set as any)?.status === 'paid'),
  };
}

function seedInvoice(h: ReturnType<typeof createRouteHarness>, paymentHash: string, overrides: Record<string, unknown> = {}) {
  insertRow(h.d1, 'lightning_invoices', {
    id: 'inv_1',
    user_id: h.userId,
    payment_request: 'lnbc...',
    payment_hash: paymentHash,
    amount_sats: 160_000,
    credits_awarded: 2000,
    status: 'pending',
    expires_at: Math.floor(Date.now() / 1000) + 3600,
    created_at: Math.floor(Date.now() / 1000),
    ...overrides,
  });
}

describe('Security: Lightning invoice verification requires proof of payment', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  async function verify(invoice: Record<string, unknown>, body: unknown) {
    const { secretKey, user } = createTestIdentity();
    const mock = createMockDb({
      users: { findFirst: vi.fn().mockResolvedValue(user) },
      lightningInvoices: { findFirst: vi.fn().mockResolvedValue(invoice) },
      creditLedger: { findFirst: vi.fn().mockResolvedValue({ userId: user.id, balanceCredits: 50 }) },
    });
    const res = await worker.fetch(
      signedJsonRequest('/api/billing/invoices/inv_1/verify', 'POST', secretKey, body),
      createTestEnv(mock.db),
      {} as any
    );
    return { res, ...mock };
  }

  it('Security: verify without a preimage or settled status returns 402 and leaves balance unchanged', async () => {
    const { paymentHash } = await createPreimagePair();
    const { res, writes } = await verify(pendingInvoice(paymentHash), {});

    expect(res.status).toBe(402);
    const w = ledgerWrites(writes);
    expect(w.invoicePaid).toHaveLength(0);
    expect(w.ledgerUpdates).toHaveLength(0);
    expect(w.ledgerInserts).toHaveLength(0);
    expect(w.transactions).toHaveLength(0);
  });

  it('Security: verify with a wrong preimage returns 400 and leaves balance unchanged', async () => {
    const { paymentHash } = await createPreimagePair();
    const { res, writes } = await verify(pendingInvoice(paymentHash), { preimage: '00'.repeat(32) });

    expect(res.status).toBe(400);
    const w = ledgerWrites(writes);
    expect(w.invoicePaid).toHaveLength(0);
    expect(w.ledgerUpdates).toHaveLength(0);
    expect(w.transactions).toHaveLength(0);
  });

  it('Security: verify returns 402 when the LUD-21 endpoint reports the invoice unsettled', async () => {
    const { paymentHash } = await createPreimagePair();
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ status: 'OK', settled: false, preimage: null }), { status: 200 })
    );
    vi.stubGlobal('fetch', fetchMock);

    const { res, writes } = await verify(
      pendingInvoice(paymentHash, { verifyUrl: 'https://emre.xyz/lnurlp/verify/inv_1' }),
      {}
    );

    expect(fetchMock).toHaveBeenCalled();
    expect(res.status).toBe(402);
    expect(ledgerWrites(writes).transactions).toHaveLength(0);
  });

  it('settles once when the LUD-21 endpoint reports settled with a valid preimage', async () => {
    const { preimage, paymentHash } = await createPreimagePair();
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response(JSON.stringify({ status: 'OK', settled: true, preimage }), { status: 200 }))
    );

    const h = createRouteHarness({ balanceCredits: 50 });
    seedInvoice(h, paymentHash, { verify_url: 'https://emre.xyz/lnurlp/verify/inv_1' });

    for (let i = 0; i < 2; i++) {
      const res = await worker.fetch(signedJsonRequest('/api/billing/invoices/inv_1/poll', 'GET', h.secretKey), h.env, {} as any);
      expect(res.status).toBe(200);
      expect(((await res.json()) as any).data).toEqual({ status: 'settled', balanceCredits: 2050 });
    }
    expect(balanceOf(h.d1, h.userId)).toBe(2050);
    expect(rows(h.d1, "SELECT id FROM credit_transactions WHERE type = 'purchase'")).toHaveLength(1);
  });

  it('credits a valid preimage exactly once (repeat verify does not double-credit)', async () => {
    const { preimage, paymentHash } = await createPreimagePair();
    const h = createRouteHarness({ balanceCredits: 50 });
    seedInvoice(h, paymentHash);

    const verifyOnce = () =>
      worker.fetch(
        signedJsonRequest('/api/billing/invoices/inv_1/verify', 'POST', h.secretKey, { preimage }),
        h.env,
        {} as any
      );

    // Concurrent and repeated verifications: the conditional status update lets only one credit.
    const results = await Promise.all([verifyOnce(), verifyOnce()]);
    const repeat = await verifyOnce();
    const bodies = await Promise.all([...results, repeat].map(async (r) => ((await r.json()) as any).data));

    expect(bodies.map((b) => b.creditsAwarded ?? 0).sort()).toEqual([0, 0, 2000]);
    expect(balanceOf(h.d1, h.userId)).toBe(2050);
    expect(rows(h.d1, "SELECT id FROM credit_transactions WHERE type = 'purchase'")).toHaveLength(1);
    expect(rows(h.d1, 'SELECT status FROM lightning_invoices')).toEqual([{ status: 'paid' }]);
  });
});
