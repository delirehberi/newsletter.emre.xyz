import { creditLedger, lightningInvoices, eq, and, inArray } from '@nostr-newsletter/db';
import type { Database, LightningInvoice } from '@nostr-newsletter/db';
import { createLightningInvoiceForCredits } from '@nostr-newsletter/core';
import { creditCredits } from './ledger';

export interface CreatedCreditInvoice {
  invoiceId: string;
  paymentRequest: string;
  paymentHash: string;
  amountSats: number;
  credits: number;
  expiresAt: number;
  verifyUrl?: string;
}

export interface SettlementResult {
  /** True only for the call that transitioned the invoice to `paid` and awarded credits. */
  settled: boolean;
  newBalance: number;
}

/**
 * Requests a BOLT-11 invoice from the platform Lightning Address and stores it as pending.
 */
export async function createCreditInvoice(
  db: Database,
  userId: string,
  credits: number,
  priceSats: number,
  fetchFn: typeof fetch = fetch
): Promise<CreatedCreditInvoice> {
  const invoiceResult = await createLightningInvoiceForCredits(
    priceSats,
    `Nostr Newsletter: ${credits} Credits Top-up`,
    undefined,
    fetchFn
  );

  const invoiceId = crypto.randomUUID();
  await db.insert(lightningInvoices).values({
    id: invoiceId,
    userId,
    paymentRequest: invoiceResult.paymentRequest,
    paymentHash: invoiceResult.paymentHash,
    amountSats: priceSats,
    creditsAwarded: credits,
    status: 'pending',
    expiresAt: invoiceResult.expiresAt,
    verifyUrl: invoiceResult.verifyUrl ?? null,
    createdAt: Math.floor(Date.now() / 1000),
  });

  return {
    invoiceId,
    paymentRequest: invoiceResult.paymentRequest,
    paymentHash: invoiceResult.paymentHash,
    amountSats: priceSats,
    credits,
    expiresAt: invoiceResult.expiresAt,
    verifyUrl: invoiceResult.verifyUrl,
  };
}

/**
 * Marks an invoice paid and awards its credits exactly once.
 *
 * Callers must have proven payment (a preimage matching the payment hash) before calling.
 * The conditional status update makes concurrent or repeated settlement attempts idempotent:
 * only the request whose update changes a row credits the ledger.
 */
export async function settleInvoice(
  db: Database,
  invoice: Pick<LightningInvoice, 'id' | 'userId' | 'amountSats' | 'creditsAwarded'>,
  preimage: string,
  description: string
): Promise<SettlementResult> {
  const now = Math.floor(Date.now() / 1000);

  const claimed = await db
    .update(lightningInvoices)
    .set({ status: 'paid', paidAt: now, nwcPreimage: preimage })
    .where(
      and(
        eq(lightningInvoices.id, invoice.id),
        inArray(lightningInvoices.status, ['pending', 'expired'])
      )
    )
    .returning({ id: lightningInvoices.id });

  if (claimed.length === 0) {
    const ledger = await db.query.creditLedger.findFirst({
      where: eq(creditLedger.userId, invoice.userId),
    });
    return { settled: false, newBalance: ledger?.balanceCredits ?? 0 };
  }

  const newBalance = await creditCredits(
    db,
    invoice.userId,
    { type: 'purchase', amount: invoice.creditsAwarded, description, referenceId: invoice.id },
    'purchase',
    now
  );

  return { settled: true, newBalance };
}
