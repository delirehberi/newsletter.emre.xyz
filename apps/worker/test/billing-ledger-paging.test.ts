import { describe, it, expect } from 'vitest';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { insertRow } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;
const LEDGER_BASE_TIMESTAMP = 1700000000;

interface LedgerTransactionRow {
  id: string;
}

describe('billing ledger paging (NOS-81)', () => {
  it('returns the requested page of transactions, newest first, with the total count', async () => {
    const h = createRouteHarness();
    for (let index = 1; index <= 5; index += 1) {
      insertRow(h.d1, 'credit_transactions', {
        id: `tx_${index}`,
        user_id: h.userId,
        type: 'bonus',
        amount: index,
        balance_after: index,
        description: `transaction ${index}`,
        created_at: LEDGER_BASE_TIMESTAMP + index,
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
