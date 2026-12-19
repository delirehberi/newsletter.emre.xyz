import type { Database, NwcConfig } from '@nostr-newsletter/db';
import {
  payInvoiceViaNwc,
  lookupInvoiceViaNwc,
  verifyPreimage,
  NwcNoReplyError,
  type NwcConnectionConfig,
} from '@nostr-newsletter/core';
import { decryptWithAppSecret } from '../middleware/encryption';
import { createCreditInvoice, settleInvoice, type CreatedCreditInvoice } from './invoices';
import { reserveNwcBudget, releaseNwcBudget } from './nwc-budget';

/** How long to wait for the wallet's `lookup_invoice` reply after `pay_invoice` got none. */
export const NWC_LOOKUP_TIMEOUT_MS = 10_000;

export interface NwcTopupRequest {
  userId: string;
  config: Pick<NwcConfig, 'id' | 'walletPubkey' | 'encryptedSecret'>;
  /** The stored relay URL after the SSRF check. */
  relayUrl: string;
  purchase: { credits: number; priceSats: number };
  appSecret: string | undefined;
  environment: string | undefined;
}

export type NwcTopupResult =
  | { status: 'over_budget' }
  | { status: 'invoice_failed' }
  /** The wallet refused the payment or never received the request; the budget was released. */
  | { status: 'payment_failed'; invoiceId: string }
  /** The wallet claimed payment with a preimage that does not match the invoice. */
  | { status: 'invalid_proof'; invoiceId: string }
  /** No reply and no proof from lookup_invoice; the payment may still land, so the budget stays reserved. */
  | { status: 'unconfirmed'; invoiceId: string }
  | { status: 'settled'; invoiceId: string; creditsAwarded: number; newBalance: number };

type PaymentOutcome = { status: 'paid'; preimage: string } | { status: 'failed' | 'invalid_proof' | 'unconfirmed' };

/**
 * A `pay_invoice` that got no reply may still have been paid. Ask the wallet for the invoice and
 * accept only a settled lookup whose preimage matches the payment hash.
 */
async function reconcileByLookup(
  wallet: NwcConnectionConfig,
  invoice: CreatedCreditInvoice,
  allowInsecureRelay: boolean
): Promise<PaymentOutcome> {
  try {
    const lookup = await lookupInvoiceViaNwc(wallet, invoice.paymentHash, {
      allowInsecureRelay,
      timeoutMs: NWC_LOOKUP_TIMEOUT_MS,
    });
    if (lookup.preimage && (await verifyPreimage(lookup.preimage, invoice.paymentHash))) {
      return { status: 'paid', preimage: lookup.preimage };
    }
  } catch (error) {
    console.warn(`[Billing] NWC lookup_invoice failed for invoice ${invoice.invoiceId}:`, (error as Error).message);
  }
  return { status: 'unconfirmed' };
}

async function payWithReconciliation(request: NwcTopupRequest, invoice: CreatedCreditInvoice): Promise<PaymentOutcome> {
  const allowInsecureRelay = request.environment === 'development';
  let wallet: NwcConnectionConfig;
  try {
    const secret = await decryptWithAppSecret(request.config.encryptedSecret, request.appSecret, request.environment);
    wallet = { walletPubkey: request.config.walletPubkey, relayUrl: request.relayUrl, secret };
  } catch (error) {
    console.error('[Billing] NWC wallet secret could not be decrypted:', (error as Error).message);
    return { status: 'failed' };
  }

  try {
    const payment = await payInvoiceViaNwc(wallet, invoice.paymentRequest, { allowInsecureRelay });
    const valid = await verifyPreimage(payment.preimage, invoice.paymentHash);
    return valid ? { status: 'paid', preimage: payment.preimage } : { status: 'invalid_proof' };
  } catch (error) {
    if (!(error instanceof NwcNoReplyError)) {
      console.error('[Billing] NWC payment failed:', (error as Error).message);
      return { status: 'failed' };
    }
    console.warn(`[Billing] NWC payment for invoice ${invoice.invoiceId} got no reply; reconciling`);
  }
  return reconcileByLookup(wallet, invoice, allowInsecureRelay);
}

/**
 * Buys credits from the creator's NWC wallet: reserves the sats against the wallet's budget,
 * pays a fresh platform invoice and credits it only on a preimage matching its payment hash.
 * The reservation is returned only when no money can have moved.
 */
export async function runNwcTopup(db: Database, request: NwcTopupRequest): Promise<NwcTopupResult> {
  const { credits, priceSats } = request.purchase;
  const reservation = await reserveNwcBudget(db, request.config.id, priceSats);
  if (!reservation) return { status: 'over_budget' };

  let invoice: CreatedCreditInvoice;
  try {
    invoice = await createCreditInvoice(db, request.userId, credits, priceSats);
  } catch (error) {
    console.error('[Billing] NWC top-up invoice generation failed:', (error as Error).message);
    await releaseNwcBudget(db, reservation);
    return { status: 'invoice_failed' };
  }

  const payment = await payWithReconciliation(request, invoice);
  if (payment.status === 'failed') {
    await releaseNwcBudget(db, reservation);
    return { status: 'payment_failed', invoiceId: invoice.invoiceId };
  }
  if (payment.status !== 'paid') {
    if (payment.status === 'invalid_proof') {
      console.error(`[Billing] NWC wallet returned a preimage that does not match invoice ${invoice.invoiceId}`);
    }
    return { status: payment.status, invoiceId: invoice.invoiceId };
  }

  const result = await settleInvoice(
    db,
    { id: invoice.invoiceId, userId: request.userId, amountSats: invoice.amountSats, creditsAwarded: credits },
    payment.preimage,
    `NWC Top-Up (${invoice.amountSats} sats -> ${credits} credits)`
  );
  return {
    status: 'settled',
    invoiceId: invoice.invoiceId,
    creditsAwarded: result.settled ? credits : 0,
    newBalance: result.newBalance,
  };
}
