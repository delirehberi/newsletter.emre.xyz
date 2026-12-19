import { describe, it, expect } from 'vitest';
import { settleInvoice } from '../src/billing/invoices';
import { createSqliteTestDb, seedUser, insertRow, balanceOf, rows, type SqliteD1 } from './helpers/sqlite-d1';

const STARTING_BALANCE = 50;
const INVOICE = { id: 'inv_1', userId: 'user_owner', amountSats: 160_000, creditsAwarded: 2000 };
const PREIMAGE = 'a'.repeat(64);
const DESCRIPTION = 'Lightning Top-Up';

function seedInvoice(d1: SqliteD1, overrides: Record<string, unknown> = {}) {
  insertRow(d1, 'lightning_invoices', {
    id: INVOICE.id,
    user_id: INVOICE.userId,
    payment_request: 'lnbc...',
    payment_hash: 'b'.repeat(64),
    amount_sats: INVOICE.amountSats,
    credits_awarded: INVOICE.creditsAwarded,
    status: 'pending',
    expires_at: 1700003600,
    created_at: 1700000000,
    ...overrides,
  });
}

function invoiceState(d1: SqliteD1) {
  return rows(d1, 'SELECT status, paid_at IS NOT NULL AS has_paid_at, nwc_preimage FROM lightning_invoices');
}

function purchaseRows(d1: SqliteD1) {
  return rows(d1, "SELECT amount, balance_after, reference_id FROM credit_transactions WHERE type = 'purchase'");
}

describe('Security: Lightning invoice settlement is atomic with the credit award', () => {
  it.each([
    ['the transaction log insert', 'BEFORE INSERT ON credit_transactions'],
    ['the balance update', 'BEFORE UPDATE ON credit_ledger'],
  ])('Security: a failure in %s rolls back the claim, and a retry settles once', async (_label, timing) => {
    const { d1, db } = createSqliteTestDb();
    seedUser(d1, { id: INVOICE.userId, balanceCredits: STARTING_BALANCE });
    seedInvoice(d1);

    d1.sqlite.exec(`CREATE TRIGGER inject_failure ${timing} BEGIN SELECT RAISE(ABORT, 'injected failure'); END`);
    await expect(settleInvoice(db, INVOICE, PREIMAGE, DESCRIPTION)).rejects.toThrow(/injected failure/);

    expect(invoiceState(d1)).toEqual([{ status: 'pending', has_paid_at: 0, nwc_preimage: null }]);
    expect(balanceOf(d1, INVOICE.userId)).toBe(STARTING_BALANCE);
    expect(purchaseRows(d1)).toEqual([]);

    d1.sqlite.exec('DROP TRIGGER inject_failure');
    expect(await settleInvoice(db, INVOICE, PREIMAGE, DESCRIPTION)).toEqual({ settled: true, newBalance: 2050 });
    expect(await settleInvoice(db, INVOICE, PREIMAGE, DESCRIPTION)).toEqual({ settled: false, newBalance: 2050 });

    expect(invoiceState(d1)).toEqual([{ status: 'paid', has_paid_at: 1, nwc_preimage: PREIMAGE }]);
    expect(purchaseRows(d1)).toEqual([{ amount: 2000, balance_after: 2050, reference_id: INVOICE.id }]);
  });

  it('Security: credits an invoice left paid without credits only with its stored preimage', async () => {
    const { d1, db } = createSqliteTestDb();
    seedUser(d1, { id: INVOICE.userId, balanceCredits: STARTING_BALANCE });
    seedInvoice(d1, { status: 'paid', paid_at: 1700000100, nwc_preimage: PREIMAGE });

    expect(await settleInvoice(db, INVOICE, 'c'.repeat(64), DESCRIPTION)).toEqual({
      settled: false,
      newBalance: STARTING_BALANCE,
    });
    expect(await settleInvoice(db, INVOICE, PREIMAGE, DESCRIPTION)).toEqual({ settled: true, newBalance: 2050 });
    expect(purchaseRows(d1)).toHaveLength(1);
  });

  it('Security: never credits an invoice to a user who does not own it', async () => {
    const { d1, db } = createSqliteTestDb();
    seedUser(d1, { id: INVOICE.userId, balanceCredits: STARTING_BALANCE });
    seedUser(d1, { id: 'user_other' });
    seedInvoice(d1);

    expect(await settleInvoice(db, { ...INVOICE, userId: 'user_other' }, PREIMAGE, DESCRIPTION)).toEqual({
      settled: false,
      newBalance: 0,
    });
    expect(invoiceState(d1)).toEqual([{ status: 'pending', has_paid_at: 0, nwc_preimage: null }]);
    expect(balanceOf(d1, 'user_other')).toBe(0);
  });

  it('Security: the database rejects a second purchase row for the same invoice', () => {
    const { d1 } = createSqliteTestDb();
    seedUser(d1, { id: INVOICE.userId });
    const transaction = (id: string, type: string) => ({
      id,
      user_id: INVOICE.userId,
      type,
      amount: 10,
      balance_after: 10,
      reference_id: INVOICE.id,
      description: DESCRIPTION,
      created_at: 1700000000,
    });

    insertRow(d1, 'credit_transactions', transaction('tx_1', 'purchase'));
    expect(() => insertRow(d1, 'credit_transactions', transaction('tx_2', 'purchase'))).toThrow(/UNIQUE constraint failed/);

    // Other transaction types may repeat a reference, e.g. several refunds for one campaign.
    insertRow(d1, 'credit_transactions', transaction('tx_3', 'refund'));
    insertRow(d1, 'credit_transactions', transaction('tx_4', 'refund'));
    expect(rows(d1, 'SELECT id FROM credit_transactions')).toHaveLength(3);
  });
});
