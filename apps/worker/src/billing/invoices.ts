import {
  creditLedger,
  creditTransactions,
  lightningInvoices,
  eq,
  and,
  inArray,
  exists,
  notExists,
} from '@nostr-newsletter/db';
import type { Database, LightningInvoice } from '@nostr-newsletter/db';
import { createLightningInvoiceForCredits } from '@nostr-newsletter/core';
import { creditStatements } from './ledger';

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
  /** True only for the call that awarded the invoice's credits. */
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
 * The claim and the ledger writes run in one D1 batch (a single transaction), so an invoice is
 * never left `paid` without its credits: if any statement fails, the claim rolls back with it and
 * a later verify can settle the invoice again.
 *
 * The ledger writes only fire while the invoice is paid with this preimage and no purchase row
 * references it yet. That keeps repeated or concurrent settlements idempotent, and lets a retry
 * credit an invoice that an earlier, non-atomic settlement left `paid` without credits. The
 * partial unique index on `credit_transactions(reference_id, type)` backs this up.
 */
export async function settleInvoice(
  db: Database,
  invoice: Pick<LightningInvoice, 'id' | 'userId' | 'amountSats' | 'creditsAwarded'>,
  preimage: string,
  description: string
): Promise<SettlementResult> {
  const now = Math.floor(Date.now() / 1000);
  const ownInvoice = and(eq(lightningInvoices.id, invoice.id), eq(lightningInvoices.userId, invoice.userId));

  const claim = db
    .update(lightningInvoices)
    .set({ status: 'paid', paidAt: now, nwcPreimage: preimage })
    .where(and(ownInvoice, inArray(lightningInvoices.status, ['pending', 'expired'])));

  const paidWithThisPreimage = exists(
    db
      .select({ id: lightningInvoices.id })
      .from(lightningInvoices)
      .where(and(ownInvoice, eq(lightningInvoices.status, 'paid'), eq(lightningInvoices.nwcPreimage, preimage)))
  );
  const notYetCredited = notExists(
    db
      .select({ id: creditTransactions.id })
      .from(creditTransactions)
      .where(and(eq(creditTransactions.referenceId, invoice.id), eq(creditTransactions.type, 'purchase')))
  );

  const [ensureLedger, credit, logRow] = creditStatements(
    db,
    invoice.userId,
    { type: 'purchase', amount: invoice.creditsAwarded, description, referenceId: invoice.id },
    'purchase',
    now,
    and(paidWithThisPreimage, notYetCredited)
  );

  const [, , credited] = await db.batch([claim, ensureLedger, credit, logRow]);
  if (credited[0]) {
    return { settled: true, newBalance: credited[0].balanceCredits };
  }

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, invoice.userId),
  });
  return { settled: false, newBalance: ledger?.balanceCredits ?? 0 };
}
