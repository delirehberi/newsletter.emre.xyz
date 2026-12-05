import { creditLedger, creditTransactions, eq, and, gte, sql } from '@nostr-newsletter/db';
import type { Database, CreditTransaction } from '@nostr-newsletter/db';

export type CreditTransactionType = CreditTransaction['type'];

export interface LedgerEntry {
  type: CreditTransactionType;
  /** Number of credits moved; always a positive integer. The sign is implied by debit/credit. */
  amount: number;
  description: string;
  referenceId?: string | null;
}

export type DebitResult = { ok: true; newBalance: number } | { ok: false; balance: number };

/** How a credit counts toward the ledger's lifetime totals. */
export type CreditKind = 'purchase' | 'refund' | 'bonus';

function assertPositiveCredits(amount: number): void {
  if (!Number.isInteger(amount) || amount <= 0) {
    throw new Error(`Credit amounts must be positive integers (got ${amount})`);
  }
}

async function readBalance(db: Database, userId: string): Promise<number> {
  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, userId),
  });
  return ledger?.balanceCredits ?? 0;
}

/**
 * Atomically debits the sum of `charges` from a creator's balance.
 *
 * One D1 batch (a single transaction) inserts one transaction row per charge and decrements the
 * balance. Every statement is guarded by `balance_credits >= total`, so concurrent debits can never
 * overdraw the balance or overwrite each other: either all rows are written or none are.
 * Charges with a zero amount are ignored.
 */
export async function debitCredits(
  db: Database,
  userId: string,
  charges: LedgerEntry[],
  now: number = Math.floor(Date.now() / 1000)
): Promise<DebitResult> {
  const billable = charges.filter((charge) => charge.amount !== 0);
  billable.forEach((charge) => assertPositiveCredits(charge.amount));

  const total = billable.reduce((sum, charge) => sum + charge.amount, 0);
  if (total === 0) {
    return { ok: true, newBalance: await readBalance(db, userId) };
  }

  const covered = and(eq(creditLedger.userId, userId), gte(creditLedger.balanceCredits, total));

  let cumulative = 0;
  const logRows = billable.map((charge) => {
    cumulative += charge.amount;
    const debitedSoFar = cumulative;
    return db.insert(creditTransactions).select((qb) =>
      qb
        .select({
          id: sql<string>`${crypto.randomUUID()}`.as('id'),
          userId: creditLedger.userId,
          type: sql<CreditTransactionType>`${charge.type}`.as('type'),
          amount: sql<number>`${-charge.amount}`.as('amount'),
          balanceAfter: sql<number>`${creditLedger.balanceCredits} - ${debitedSoFar}`.as('balance_after'),
          referenceId: sql<string | null>`${charge.referenceId ?? null}`.as('reference_id'),
          description: sql<string>`${charge.description}`.as('description'),
          createdAt: sql<number>`${now}`.as('created_at'),
        })
        .from(creditLedger)
        .where(covered)
    );
  });

  const debit = db
    .update(creditLedger)
    .set({
      balanceCredits: sql`${creditLedger.balanceCredits} - ${total}`,
      totalConsumed: sql`${creditLedger.totalConsumed} + ${total}`,
      updatedAt: now,
    })
    .where(covered)
    .returning({ balanceCredits: creditLedger.balanceCredits });

  const results = await db.batch([...logRows, debit] as unknown as [typeof debit]);
  const updated = results[results.length - 1] as Array<{ balanceCredits: number }>;

  if (!updated[0]) {
    return { ok: false, balance: await readBalance(db, userId) };
  }
  return { ok: true, newBalance: updated[0].balanceCredits };
}

/**
 * Atomically adds credits to a creator's balance and records the transaction.
 *
 * Creates the ledger row when missing, increments the balance in SQL (never from a value read
 * earlier), and logs the resulting balance, all in one D1 batch.
 * - `purchase` also increases `totalPurchased`.
 * - `refund` reverses an earlier debit, so it decreases `totalConsumed`.
 * - `bonus` changes only the balance.
 */
export async function creditCredits(
  db: Database,
  userId: string,
  entry: LedgerEntry,
  kind: CreditKind,
  now: number = Math.floor(Date.now() / 1000)
): Promise<number> {
  assertPositiveCredits(entry.amount);
  const amount = entry.amount;

  const ensureLedger = db
    .insert(creditLedger)
    .values({
      id: crypto.randomUUID(),
      userId,
      balanceCredits: 0,
      totalPurchased: 0,
      totalConsumed: 0,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: creditLedger.userId });

  const credit = db
    .update(creditLedger)
    .set({
      balanceCredits: sql`${creditLedger.balanceCredits} + ${amount}`,
      totalPurchased:
        kind === 'purchase' ? sql`${creditLedger.totalPurchased} + ${amount}` : sql`${creditLedger.totalPurchased}`,
      totalConsumed:
        kind === 'refund'
          ? sql`max(${creditLedger.totalConsumed} - ${amount}, 0)`
          : sql`${creditLedger.totalConsumed}`,
      updatedAt: now,
    })
    .where(eq(creditLedger.userId, userId))
    .returning({ balanceCredits: creditLedger.balanceCredits });

  const logRow = db.insert(creditTransactions).select((qb) =>
    qb
      .select({
        id: sql<string>`${crypto.randomUUID()}`.as('id'),
        userId: creditLedger.userId,
        type: sql<CreditTransactionType>`${entry.type}`.as('type'),
        amount: sql<number>`${amount}`.as('amount'),
        balanceAfter: creditLedger.balanceCredits,
        referenceId: sql<string | null>`${entry.referenceId ?? null}`.as('reference_id'),
        description: sql<string>`${entry.description}`.as('description'),
        createdAt: sql<number>`${now}`.as('created_at'),
      })
      .from(creditLedger)
      .where(eq(creditLedger.userId, userId))
  );

  const results = await db.batch([ensureLedger, credit, logRow]);
  const updated = results[1] as Array<{ balanceCredits: number }>;
  if (!updated[0]) {
    throw new Error(`Credit ledger for user ${userId} could not be updated`);
  }
  return updated[0].balanceCredits;
}
