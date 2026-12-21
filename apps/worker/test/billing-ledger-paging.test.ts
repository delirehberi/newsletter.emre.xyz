import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { insertRow, seedUser } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;
const LEDGER_BASE_TIMESTAMP = 1700000000;

interface LedgerTransactionRow {
  id: string;
}

describe('billing ledger paging (NOS-81)', () => {
  it('pages transactions deterministically when timestamps tie, with the total count', async () => {
    const h = createRouteHarness();
    const otherCreator = seedUser(h.d1, { id: 'other_creator' });
    insertRow(h.d1, 'credit_transactions', {
      id: 'other_transaction',
      user_id: otherCreator.id,
      type: 'bonus',
      amount: 1,
      balance_after: 1,
      description: 'Other creator transaction',
      created_at: LEDGER_BASE_TIMESTAMP,
    });
    for (let index = 1; index <= 5; index += 1) {
      insertRow(h.d1, 'credit_transactions', {
        id: `tx_${index}`,
        user_id: h.userId,
        type: 'bonus',
        amount: index,
        balance_after: index,
        description: `transaction ${index}`,
        created_at: LEDGER_BASE_TIMESTAMP,
      });
    }

    const res = await worker.fetch(
      signedJsonRequest('/api/billing/ledger?page=2&limit=2', 'GET', h.secretKey),
      h.env,
      ctx
    );

    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { transactions: LedgerTransactionRow[]; transactionTotal: number } };
    expect(json.data.transactionTotal).toBe(5);
    expect(json.data.transactions.map((transaction) => transaction.id)).toEqual(['tx_3', 'tx_2']);
  });
});
