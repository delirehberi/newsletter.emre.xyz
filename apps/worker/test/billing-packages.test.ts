import { describe, it, expect } from 'vitest';
import { CREDIT_PACKAGES, MAX_CUSTOM_CREDITS } from '@nostr-newsletter/core';
import worker from '../src/index';
import { signedJsonRequest } from './helpers/mock-env';
import { createRouteHarness } from './helpers/route-harness';
import { rows } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;

interface LedgerPackage {
  id: string;
  popular: boolean;
}

describe('billing packages (T26)', () => {
  it('/ledger marks only the growth package as popular', async () => {
    const h = createRouteHarness();
    const res = await worker.fetch(signedJsonRequest('/api/billing/ledger', 'GET', h.secretKey), h.env, ctx);

    expect(res.status).toBe(200);
    const json = (await res.json()) as { data: { packages: LedgerPackage[] } };
    expect(json.data.packages.map((p) => p.id)).toEqual(CREDIT_PACKAGES.map((p) => p.id));
    expect(json.data.packages.filter((p) => p.popular).map((p) => p.id)).toEqual(['growth']);
  });
});

describe('Security: invoice credit amounts are bounded integers (T26)', () => {
  for (const credits of [10.5, 1e9, MAX_CUSTOM_CREDITS + 1, -50, '500']) {
    it(`Security: POST /invoices rejects credits=${JSON.stringify(credits)} without creating an invoice`, async () => {
      const h = createRouteHarness();
      const res = await worker.fetch(
        signedJsonRequest('/api/billing/invoices', 'POST', h.secretKey, { credits }),
        h.env,
        ctx
      );

      expect(res.status).toBe(400);
      expect(rows(h.d1, 'SELECT id FROM lightning_invoices')).toEqual([]);
    });
  }
});
