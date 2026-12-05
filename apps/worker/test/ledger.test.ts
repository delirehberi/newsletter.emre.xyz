import { describe, it, expect } from 'vitest';
import { debitCredits, creditCredits } from '../src/billing/ledger';
import { createSqliteTestDb, seedUser, balanceOf, rows } from './helpers/sqlite-d1';

describe('Security: credit ledger debits are atomic', () => {
  it('Security: two parallel debits against a balance that covers one: exactly one succeeds', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1, { balanceCredits: 10 });

    const charge = [{ type: 'ai_generation_fee' as const, amount: 7, description: 'synthesis' }];
    const results = await Promise.all([debitCredits(db, id, charge), debitCredits(db, id, charge)]);

    expect(results.filter((r) => r.ok)).toHaveLength(1);
    expect(results.filter((r) => !r.ok)).toEqual([{ ok: false, balance: 3 }]);
    expect(balanceOf(d1, id)).toBe(3);
    const txs = rows<{ amount: number; balance_after: number }>(
      d1,
      'SELECT amount, balance_after FROM credit_transactions WHERE user_id = ?',
      id
    );
    expect(txs).toEqual([{ amount: -7, balance_after: 3 }]);
  });

  it('Security: many parallel debits never overdraw the balance', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1, { balanceCredits: 50 });

    const results = await Promise.all(
      Array.from({ length: 20 }, () =>
        debitCredits(db, id, [{ type: 'platform_service_fee', amount: 5, description: 'campaign' }])
      )
    );

    expect(results.filter((r) => r.ok)).toHaveLength(10);
    expect(balanceOf(d1, id)).toBe(0);
    const [ledger] = rows<{ total_consumed: number }>(d1, 'SELECT total_consumed FROM credit_ledger WHERE user_id = ?', id);
    expect(ledger!.total_consumed).toBe(50);
  });

  it('writes one transaction row per charge with running balances, and nothing when the total is not covered', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1, { balanceCredits: 20 });

    const charges = [
      { type: 'platform_service_fee' as const, amount: 5, description: 'fee', referenceId: 'camp_1' },
      { type: 'email_delivery_fee' as const, amount: 10, description: 'delivery', referenceId: 'camp_1' },
    ];
    expect(await debitCredits(db, id, charges)).toEqual({ ok: true, newBalance: 5 });
    expect(await debitCredits(db, id, charges)).toEqual({ ok: false, balance: 5 });

    const txs = rows(d1, 'SELECT type, amount, balance_after, reference_id FROM credit_transactions ORDER BY balance_after DESC');
    expect(txs).toEqual([
      { type: 'platform_service_fee', amount: -5, balance_after: 15, reference_id: 'camp_1' },
      { type: 'email_delivery_fee', amount: -10, balance_after: 5, reference_id: 'camp_1' },
    ]);
  });

  it('skips zero-amount charges and rejects non-integer amounts', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1, { balanceCredits: 20 });

    expect(await debitCredits(db, id, [{ type: 'email_delivery_fee', amount: 0, description: 'byop' }])).toEqual({
      ok: true,
      newBalance: 20,
    });
    await expect(debitCredits(db, id, [{ type: 'refund', amount: 1.5, description: 'x' }])).rejects.toThrow(
      /positive integers/
    );
    expect(rows(d1, 'SELECT * FROM credit_transactions')).toHaveLength(0);
  });
});

describe('creditCredits', () => {
  it('parallel credits are all applied (no lost writes)', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1, { balanceCredits: 0 });

    await Promise.all(
      Array.from({ length: 5 }, (_, i) =>
        creditCredits(db, id, { type: 'purchase', amount: 100, description: `top-up ${i}` }, 'purchase')
      )
    );

    expect(balanceOf(d1, id)).toBe(500);
    const balances = rows<{ balance_after: number }>(
      d1,
      'SELECT balance_after FROM credit_transactions ORDER BY balance_after'
    ).map((r) => r.balance_after);
    expect(balances).toEqual([100, 200, 300, 400, 500]);
  });

  it('creates the ledger row when it is missing', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1);
    d1.sqlite.prepare('DELETE FROM credit_ledger WHERE user_id = ?').run(id);

    expect(await creditCredits(db, id, { type: 'bonus', amount: 50, description: 'starter' }, 'bonus')).toBe(50);
    const [ledger] = rows(d1, 'SELECT balance_credits, total_purchased, total_consumed FROM credit_ledger');
    expect(ledger).toEqual({ balance_credits: 50, total_purchased: 0, total_consumed: 0 });
  });

  it('a refund reverses consumption', async () => {
    const { d1, db } = createSqliteTestDb();
    const { id } = seedUser(d1, { balanceCredits: 10 });

    await debitCredits(db, id, [{ type: 'ai_generation_fee', amount: 5, description: 'synthesis' }]);
    expect(await creditCredits(db, id, { type: 'refund', amount: 5, description: 'failed' }, 'refund')).toBe(10);
    const [ledger] = rows(d1, 'SELECT total_purchased, total_consumed FROM credit_ledger');
    expect(ledger).toEqual({ total_purchased: 10, total_consumed: 0 });
  });
});
