import { nwcConfigs, eq, and, sql } from '@nostr-newsletter/db';
import type { Database } from '@nostr-newsletter/db';

/** `nwc_configs.max_budget_sats` caps NWC top-up spending over this fixed window (30 days). */
export const NWC_BUDGET_WINDOW_SECONDS = 30 * 86_400;

export interface NwcBudgetReservation {
  configId: string;
  /** Window the sats were reserved in; a release only applies while that window is current. */
  windowStart: number;
  amountSats: number;
}

/**
 * Reserves `amountSats` of the wallet's budget for one top-up, opening a new window when the
 * current one has expired. Returns null when the reservation would exceed `max_budget_sats`.
 *
 * The check and the increment are one conditional UPDATE, so parallel top-ups cannot both pass
 * the check on the same remaining budget. SQLite evaluates every SET expression against the
 * row's old values, so the window reset and the new total agree.
 */
export async function reserveNwcBudget(
  db: Database,
  configId: string,
  amountSats: number,
  now: number = Math.floor(Date.now() / 1000)
): Promise<NwcBudgetReservation | null> {
  const windowExpired = sql`${nwcConfigs.budgetWindowStart} <= ${now - NWC_BUDGET_WINDOW_SECONDS}`;
  const spentInWindow = sql`CASE WHEN ${windowExpired} THEN 0 ELSE ${nwcConfigs.budgetSpentSats} END`;

  const [reserved] = await db
    .update(nwcConfigs)
    .set({
      budgetWindowStart: sql`CASE WHEN ${windowExpired} THEN ${now} ELSE ${nwcConfigs.budgetWindowStart} END`,
      budgetSpentSats: sql`${spentInWindow} + ${amountSats}`,
      updatedAt: now,
    })
    .where(
      and(
        eq(nwcConfigs.id, configId),
        eq(nwcConfigs.status, 'active'),
        sql`${spentInWindow} + ${amountSats} <= ${nwcConfigs.maxBudgetSats}`
      )
    )
    .returning({ windowStart: nwcConfigs.budgetWindowStart });

  return reserved ? { configId, windowStart: reserved.windowStart, amountSats } : null;
}

/**
 * Returns a reservation to the budget after a top-up that certainly moved no money. Once the
 * reservation's window has rolled over there is nothing to give back.
 */
export async function releaseNwcBudget(db: Database, reservation: NwcBudgetReservation): Promise<void> {
  await db
    .update(nwcConfigs)
    .set({ budgetSpentSats: sql`MAX(0, ${nwcConfigs.budgetSpentSats} - ${reservation.amountSats})` })
    .where(
      and(eq(nwcConfigs.id, reservation.configId), eq(nwcConfigs.budgetWindowStart, reservation.windowStart))
    );
}
