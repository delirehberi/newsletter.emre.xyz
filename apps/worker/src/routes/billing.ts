import { Hono } from 'hono';
import { getDomain } from 'tldts';
import { nip98AuthMiddleware } from '../middleware/auth';
import {
  creditLedger,
  creditTransactions,
  lightningInvoices,
  nwcConfigs,
  nostrProfiles,
  starterCreditGrants,
  users,
  eq,
  and,
  or,
  desc,
  gte,
  like,
  count,
  sql,
} from '@nostr-newsletter/db';
import type { LightningInvoice } from '@nostr-newsletter/db';
import {
  CREDIT_PACKAGES,
  parseNwcUri,
  resolveCreditPurchase,
  verifyPreimage,
  checkLud21Settlement,
  parseNip05Identifier,
  verifyNip05,
  STARTER_CREDITS,
  validateRelayUrl,
} from '@nostr-newsletter/core';
import { encryptWithAppSecret } from '../middleware/encryption';
import { createCreditInvoice, settleInvoice } from '../billing/invoices';
import { creditCredits } from '../billing/ledger';
import { runNwcTopup } from '../billing/nwc-topup';
import {
  consumeRateLimit,
  rateLimitedResponse,
  STARTER_CLAIM_ATTEMPTS_PER_CREATOR,
} from '../middleware/rate-limit';
import type { Bindings, Variables, ApiResponse } from '../types';

export const billingRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

billingRouter.use('*', nip98AuthMiddleware);

const DEFAULT_NWC_MAX_BUDGET_SATS = 100_000;
/** Successful starter credit claims allowed per registrable NIP-05 domain (eTLD+1, subdomains included) per day. */
export const STARTER_CLAIMS_PER_DOMAIN_PER_DAY = 20;
const SECONDS_PER_DAY = 86_400;
const MAX_NWC_BUDGET_SATS = 10_000_000;
const NWC_TOPUP_FAILURES = {
  over_budget: { httpStatus: 400, error: 'Top-up exceeds the remaining NWC wallet budget for the current 30-day window' },
  invoice_failed: { httpStatus: 502, error: 'Invoice generation failed. Please try again later.' },
  payment_failed: { httpStatus: 402, error: 'Wallet payment was not completed. No credits were added.' },
  invalid_proof: { httpStatus: 402, error: 'Wallet payment proof is invalid. No credits were added.' },
} as const;

function lightningTopUpDescription(invoice: Pick<LightningInvoice, 'amountSats' | 'creditsAwarded'>): string {
  return `Lightning Top-Up (${invoice.amountSats} sats -> ${invoice.creditsAwarded} credits)`;
}

/**
 * Asks the invoice's LUD-21 verify endpoint whether it was paid.
 * Returns the proven preimage when settled, or `error: true` when the endpoint could not be reached.
 */
async function confirmInvoicePayment(
  invoice: Pick<LightningInvoice, 'id' | 'paymentHash' | 'verifyUrl'>
): Promise<{ preimage: string | null; error: boolean }> {
  if (!invoice.verifyUrl) {
    return { preimage: null, error: false };
  }
  try {
    const status = await checkLud21Settlement(invoice.verifyUrl, invoice.paymentHash);
    return { preimage: status.settled && status.preimage ? status.preimage : null, error: false };
  } catch (error) {
    console.error(`[Billing] LUD-21 verification failed for invoice ${invoice.id}:`, (error as Error).message);
    return { preimage: null, error: true };
  }
}

/**
 * GET /api/billing/balance
 * Returns creator's current credit balance.
 */
billingRouter.get('/balance', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, user.id),
  });

  return c.json<ApiResponse<{ balanceCredits: number }>>({
    success: true,
    data: {
      balanceCredits: ledger?.balanceCredits ?? 0,
    },
    timestamp: Date.now(),
  });
});

const LEDGER_DEFAULT_PAGE_SIZE = 50;
const LEDGER_MAX_PAGE_SIZE = 100;

/**
 * GET /api/billing/ledger?page=&limit=
 * Returns creator's credit balance, lifetime usage, packages, and one page of the transaction log
 * (newest first) together with the total transaction count.
 */
billingRouter.get('/ledger', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const parsedPage = parseInt(c.req.query('page') || '1', 10);
  const page = Number.isFinite(parsedPage) ? Math.max(1, parsedPage) : 1;
  const parsedLimit = parseInt(c.req.query('limit') || String(LEDGER_DEFAULT_PAGE_SIZE), 10);
  const limit = Number.isFinite(parsedLimit)
    ? Math.min(LEDGER_MAX_PAGE_SIZE, Math.max(1, parsedLimit))
    : LEDGER_DEFAULT_PAGE_SIZE;

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, user.id),
  });

  const [transactionCount] = await db
    .select({ total: count() })
    .from(creditTransactions)
    .where(eq(creditTransactions.userId, user.id));

  const transactions = await db.query.creditTransactions.findMany({
    where: eq(creditTransactions.userId, user.id),
    orderBy: [desc(creditTransactions.createdAt), desc(creditTransactions.id)],
    limit,
    offset: (page - 1) * limit,
  });

  const nwcConfig = await db.query.nwcConfigs.findFirst({
    where: eq(nwcConfigs.userId, user.id),
  });

  const formattedTransactions = transactions.map((tx) => ({
    ...tx,
    amountCredits: tx.amount,
  }));

  const packages = CREDIT_PACKAGES.map((pkg) => ({
    ...pkg,
    sats: pkg.priceSats,
    description: `${pkg.credits} Credits (${pkg.priceSats.toLocaleString()} Sats)`,
  }));

  return c.json<ApiResponse>({
    success: true,
    data: {
      balanceCredits: ledger?.balanceCredits ?? 0,
      totalPurchased: ledger?.totalPurchased ?? 0,
      totalConsumed: ledger?.totalConsumed ?? 0,
      packages,
      transactions: formattedTransactions,
      transactionTotal: transactionCount?.total ?? 0,
      nwcConnected: !!nwcConfig && nwcConfig.status === 'active',
      nwcWalletPubkey: nwcConfig?.walletPubkey,
    },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/billing/invoices
 * Generates a BOLT-11 Lightning invoice to purchase credits.
 */
billingRouter.post('/invoices', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    packageId?: unknown;
    customCredits?: unknown;
    credits?: unknown;
  };

  let purchase;
  try {
    purchase = resolveCreditPurchase({
      packageId: body.packageId,
      credits: body.credits ?? body.customCredits,
    });
  } catch (error) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: (error as Error).message,
        timestamp: Date.now(),
      },
      400
    );
  }

  try {
    const invoice = await createCreditInvoice(db, user.id, purchase.credits, purchase.priceSats);

    return c.json<ApiResponse>({
      success: true,
      data: {
        invoiceId: invoice.invoiceId,
        pr: invoice.paymentRequest,
        paymentRequest: invoice.paymentRequest,
        paymentHash: invoice.paymentHash,
        amountSats: invoice.amountSats,
        credits: invoice.credits,
        creditsAwarded: invoice.credits,
        expiresAt: invoice.expiresAt,
      },
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error('[Billing] Invoice generation failed:', (error as Error).message);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Invoice generation failed. Please try again later.',
        timestamp: Date.now(),
      },
      502
    );
  }
});

/**
 * GET /api/billing/invoices/:id/poll
 * Polls payment and settlement status of an invoice by id or paymentHash.
 */
billingRouter.get('/invoices/:id/poll', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const idOrHash = c.req.param('id');

  const invoice = await db.query.lightningInvoices.findFirst({
    where: and(
      or(eq(lightningInvoices.id, idOrHash), eq(lightningInvoices.paymentHash, idOrHash)),
      eq(lightningInvoices.userId, user.id)
    ),
  });

  if (!invoice) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Invoice not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, user.id),
  });

  const now = Math.floor(Date.now() / 1000);
  let status: 'pending' | 'settled' | 'expired' = 'pending';
  let balanceCredits = ledger?.balanceCredits ?? 0;

  if (invoice.status === 'paid') {
    status = 'settled';
  } else {
    // Settle through LUD-21 when the LNURL server confirms payment with a valid preimage.
    const confirmation = await confirmInvoicePayment(invoice);
    if (confirmation.preimage) {
      const result = await settleInvoice(db, invoice, confirmation.preimage, lightningTopUpDescription(invoice));
      status = 'settled';
      balanceCredits = result.newBalance;
    } else if (invoice.status === 'expired' || invoice.expiresAt < now) {
      status = 'expired';
      if (invoice.status !== 'expired') {
        await db
          .update(lightningInvoices)
          .set({ status: 'expired' })
          .where(and(eq(lightningInvoices.id, invoice.id), eq(lightningInvoices.status, 'pending')));
      }
    }
  }

  return c.json<ApiResponse<{ status: 'pending' | 'settled' | 'expired'; balanceCredits: number }>>({
    success: true,
    data: {
      status,
      balanceCredits,
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/billing/invoices/:hash
 * Checks invoice status.
 */
billingRouter.get('/invoices/:hash', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const hash = c.req.param('hash');

  const invoice = await db.query.lightningInvoices.findFirst({
    where: and(
      or(eq(lightningInvoices.paymentHash, hash), eq(lightningInvoices.id, hash)),
      eq(lightningInvoices.userId, user.id)
    ),
  });

  if (!invoice) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Invoice not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  return c.json<ApiResponse>({
    success: true,
    data: invoice,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/billing/invoices/:hash/verify
 * Settles an invoice only with proof of payment: a preimage whose sha256 equals the payment hash,
 * or a LUD-21 verify response reporting the invoice settled with a valid preimage.
 */
billingRouter.post('/invoices/:hash/verify', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const hash = c.req.param('hash');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as { preimage?: unknown };

  const invoice = await db.query.lightningInvoices.findFirst({
    where: and(
      or(eq(lightningInvoices.paymentHash, hash), eq(lightningInvoices.id, hash)),
      eq(lightningInvoices.userId, user.id)
    ),
  });

  if (!invoice) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Invoice not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  if (invoice.status === 'paid') {
    return c.json<ApiResponse>({
      success: true,
      data: { invoiceStatus: 'paid', message: 'Invoice already credited' },
      timestamp: Date.now(),
    });
  }

  let preimage: string | null = null;

  if (body.preimage !== undefined && body.preimage !== null && body.preimage !== '') {
    if (typeof body.preimage !== 'string' || !(await verifyPreimage(body.preimage, invoice.paymentHash))) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Preimage does not match the invoice payment hash',
          timestamp: Date.now(),
        },
        400
      );
    }
    preimage = body.preimage.toLowerCase();
  } else {
    const confirmation = await confirmInvoicePayment(invoice);
    if (confirmation.error) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Could not confirm payment status. Please try again shortly.',
          timestamp: Date.now(),
        },
        502
      );
    }
    preimage = confirmation.preimage;
  }

  if (!preimage) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Payment not confirmed',
        timestamp: Date.now(),
      },
      402
    );
  }

  const result = await settleInvoice(db, invoice, preimage, lightningTopUpDescription(invoice));

  return c.json<ApiResponse>({
    success: true,
    data: {
      invoiceStatus: 'paid',
      creditsAwarded: result.settled ? invoice.creditsAwarded : 0,
      newBalance: result.newBalance,
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/billing/starter-credits
 * Whether the creator can still claim the one-time starter credits.
 */
billingRouter.get('/starter-credits', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const grant = await db.query.starterCreditGrants.findFirst({
    where: eq(starterCreditGrants.userId, user.id),
  });

  return c.json<ApiResponse<{ claimed: boolean; credits: number; nip05: string | null }>>({
    success: true,
    data: { claimed: !!grant, credits: STARTER_CREDITS, nip05: grant?.nip05 ?? null },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/billing/starter-credits/claim
 * Grants STARTER_CREDITS once per account and once per NIP-05 identifier, after verifying that the
 * identifier (from the body or the synced profile) resolves to the creator's pubkey.
 */
billingRouter.post('/starter-credits/claim', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as { nip05?: unknown };

  const alreadyClaimed = () =>
    c.json<ApiResponse>(
      { success: false, error: 'Starter credits were already claimed for this account or NIP-05 identifier.', timestamp: Date.now() },
      409
    );

  const existingGrant = await db.query.starterCreditGrants.findFirst({
    where: eq(starterCreditGrants.userId, user.id),
  });
  if (existingGrant) {
    return alreadyClaimed();
  }

  const profile = await db.query.nostrProfiles.findFirst({
    where: eq(nostrProfiles.userId, user.id),
  });
  const identifier = parseNip05Identifier(body.nip05 ?? profile?.nip05);
  if (!identifier) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'A valid NIP-05 identifier (name@domain) is required. Add one to your Nostr profile and sync it.',
        timestamp: Date.now(),
      },
      400
    );
  }

  const attempts = await consumeRateLimit(db, {
    key: `starter-claim:user:${user.id}`,
    ...STARTER_CLAIM_ATTEMPTS_PER_CREATOR,
  });
  if (!attempts.allowed) {
    return rateLimitedResponse(c, attempts, 'Too many claim attempts. Please try again later.');
  }

  // The cap counts the registrable domain and every subdomain under it, so wildcard DNS
  // (x1.evil.com, x2.evil.com, ...) shares evil.com's cap. Only ICANN suffixes count as public
  // (tldts' default): private suffixes such as github.io or duckdns.org hand out subdomains for
  // free, so they share one cap too. A host that is itself a public suffix caps on its own.
  const capDomain = getDomain(identifier.domain) ?? identifier.domain;
  const domainCapReached = () =>
    c.json<ApiResponse>(
      {
        success: false,
        error: `Starter credits for ${capDomain} identifiers are temporarily unavailable. Please try again tomorrow.`,
        timestamp: Date.now(),
      },
      429
    );

  const now = Math.floor(Date.now() / 1000);
  // nip05 is "name@host" and hosts only hold [a-z0-9.-], so these suffix patterns need no LIKE escaping.
  const domainGrantsToday = and(
    or(like(starterCreditGrants.nip05, `%@${capDomain}`), like(starterCreditGrants.nip05, `%.${capDomain}`)),
    gte(starterCreditGrants.grantedAt, now - SECONDS_PER_DAY)
  );

  // Fail fast before the outbound NIP-05 lookup; the conditional insert below is what enforces the cap.
  const [domainGrants] = await db.select({ total: count() }).from(starterCreditGrants).where(domainGrantsToday);
  if ((domainGrants?.total ?? 0) >= STARTER_CLAIMS_PER_DOMAIN_PER_DAY) {
    return domainCapReached();
  }

  const verification = await verifyNip05(identifier.normalized, user.pubkey);
  if (!verification.valid) {
    return c.json<ApiResponse>({ success: false, error: verification.error, timestamp: Date.now() }, 400);
  }

  // One INSERT ... SELECT counts the domain's grants and writes the new one, so concurrent claims
  // cannot all pass the cap: SQLite runs the statement atomically and D1 serializes writes.
  // The unique indexes on user_id and nip05 reject repeated claims for the same account or identifier.
  const grantId = crypto.randomUUID();
  let granted: Array<{ id: string }>;
  try {
    granted = await db
      .insert(starterCreditGrants)
      .select((qb) =>
        qb
          .select({
            id: sql<string>`${grantId}`.as('id'),
            userId: users.id,
            nip05: sql<string>`${identifier.normalized}`.as('nip05'),
            credits: sql<number>`${STARTER_CREDITS}`.as('credits'),
            grantedAt: sql<number>`${now}`.as('granted_at'),
          })
          .from(users)
          .where(
            and(
              eq(users.id, user.id),
              sql`(select count(*) from ${starterCreditGrants} where ${domainGrantsToday}) < ${STARTER_CLAIMS_PER_DOMAIN_PER_DAY}`
            )
          )
      )
      .returning({ id: starterCreditGrants.id });
  } catch (error) {
    if (/UNIQUE constraint failed/i.test((error as Error).message)) {
      return alreadyClaimed();
    }
    throw error;
  }
  if (granted.length === 0) {
    return domainCapReached();
  }

  let newBalance: number;
  try {
    newBalance = await creditCredits(
      db,
      user.id,
      {
        type: 'bonus',
        amount: STARTER_CREDITS,
        description: `Starter credits (verified NIP-05 ${identifier.normalized})`,
        referenceId: grantId,
      },
      'bonus',
      now
    );
  } catch (error) {
    // Release the grant so the creator can retry.
    await db.delete(starterCreditGrants).where(eq(starterCreditGrants.id, grantId));
    throw error;
  }

  return c.json<ApiResponse<{ creditsAwarded: number; newBalance: number; nip05: string }>>({
    success: true,
    data: { creditsAwarded: STARTER_CREDITS, newBalance, nip05: identifier.normalized },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/billing/nwc/connect
 * Connects and encrypts a Nostr Wallet Connect (NIP-47) URI with AES-256-GCM.
 */
billingRouter.post('/nwc/connect', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    connectionUri?: string;
    maxBudgetSats?: number;
  };

  if (!body.connectionUri) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Missing connectionUri parameter (nostr+walletconnect://...)',
        timestamp: Date.now(),
      },
      400
    );
  }

  const maxBudgetSats = body.maxBudgetSats ?? DEFAULT_NWC_MAX_BUDGET_SATS;
  if (!Number.isInteger(maxBudgetSats) || maxBudgetSats <= 0 || maxBudgetSats > MAX_NWC_BUDGET_SATS) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `maxBudgetSats must be an integer between 1 and ${MAX_NWC_BUDGET_SATS}`,
        timestamp: Date.now(),
      },
      400
    );
  }

  const allowInsecureRelay = c.env.ENVIRONMENT === 'development';

  try {
    const parsed = parseNwcUri(body.connectionUri, { allowInsecureRelay });
    const encrypted = await encryptWithAppSecret(parsed.secret, c.env.APP_SECRET, c.env.ENVIRONMENT);

    const now = Math.floor(Date.now() / 1000);
    const existing = await db.query.nwcConfigs.findFirst({
      where: eq(nwcConfigs.userId, user.id),
    });

    const configData = {
      walletPubkey: parsed.walletPubkey,
      relayUrl: parsed.relayUrl,
      encryptedSecret: encrypted.encryptedPayload,
      iv: encrypted.iv,
      authTag: encrypted.authTag,
      maxBudgetSats: maxBudgetSats,
      status: 'active' as const,
      updatedAt: now,
    };

    if (existing) {
      await db.update(nwcConfigs).set(configData).where(eq(nwcConfigs.id, existing.id));
    } else {
      await db.insert(nwcConfigs).values({
        id: crypto.randomUUID(),
        userId: user.id,
        createdAt: now,
        ...configData,
      });
    }

    return c.json<ApiResponse>({
      success: true,
      message: 'NWC connection saved and encrypted securely',
      data: {
        walletPubkey: parsed.walletPubkey,
        relayUrl: parsed.relayUrl,
        status: 'active',
      },
      timestamp: Date.now(),
    });
  } catch (error) {
    console.warn(`[Billing /nwc/connect] requestId=${c.get('requestId')} rejected URI:`, (error as Error).message);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Invalid NWC URI',
        timestamp: Date.now(),
      },
      400
    );
  }
});

/**
 * POST /api/billing/nwc/topup
 * Buys credits by paying a platform invoice from the creator's connected NWC wallet.
 * Credits are awarded only after the wallet returns a preimage matching the invoice payment hash.
 * Each top-up first reserves its sats against the wallet's 30-day budget (`runNwcTopup`).
 */
billingRouter.post('/nwc/topup', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    amountCredits?: unknown;
    packageId?: unknown;
  };

  let purchase;
  try {
    purchase = resolveCreditPurchase({ packageId: body.packageId, credits: body.amountCredits });
  } catch (error) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: (error as Error).message,
        timestamp: Date.now(),
      },
      400
    );
  }

  const nwcConfig = await db.query.nwcConfigs.findFirst({
    where: and(eq(nwcConfigs.userId, user.id), eq(nwcConfigs.status, 'active')),
  });

  if (!nwcConfig) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'No active NWC wallet connection found. Pair your wallet first.',
        timestamp: Date.now(),
      },
      400
    );
  }

  const allowInsecureRelay = c.env.ENVIRONMENT === 'development';
  const relayCheck = validateRelayUrl(nwcConfig.relayUrl, { allowInsecure: allowInsecureRelay });
  if (!relayCheck.allowed || !relayCheck.url) {
    console.warn(
      `[Billing /nwc/topup] requestId=${c.get('requestId')} blocked stored NWC relay "${nwcConfig.relayUrl}": ${relayCheck.reason ?? 'disallowed relay'}`
    );
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Connected NWC wallet relay URL is not allowed. Please reconnect your wallet with a public wss:// relay.',
        timestamp: Date.now(),
      },
      400
    );
  }

  const result = await runNwcTopup(db, {
    userId: user.id,
    config: nwcConfig,
    relayUrl: relayCheck.url,
    purchase,
    appSecret: c.env.APP_SECRET,
    environment: c.env.ENVIRONMENT,
  });

  if (result.status === 'settled') {
    return c.json<ApiResponse<{ success: boolean; newBalance: number; creditsAwarded: number }>>({
      success: true,
      data: { success: true, newBalance: result.newBalance, creditsAwarded: result.creditsAwarded },
      timestamp: Date.now(),
    });
  }
  if (result.status === 'unconfirmed') {
    return c.json<ApiResponse>(
      {
        success: true,
        message: 'Your wallet did not confirm the payment in time. Check the invoice status shortly.',
        data: { status: 'pending', invoiceId: result.invoiceId },
        timestamp: Date.now(),
      },
      202
    );
  }
  const failure = NWC_TOPUP_FAILURES[result.status];
  return c.json<ApiResponse>(
    {
      success: false,
      error: failure.error,
      data: 'invoiceId' in result ? { invoiceId: result.invoiceId } : undefined,
      timestamp: Date.now(),
    },
    failure.httpStatus
  );
});

/**
 * DELETE /api/billing/nwc
 * Disconnects and removes the NWC configuration.
 */
billingRouter.delete('/nwc', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  await db.delete(nwcConfigs).where(eq(nwcConfigs.userId, user.id));

  return c.json<ApiResponse>({
    success: true,
    message: 'NWC connection removed successfully',
    timestamp: Date.now(),
  });
});
