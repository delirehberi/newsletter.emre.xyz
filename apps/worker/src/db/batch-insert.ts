import { getTableColumns, type Table } from '@nostr-newsletter/db';
import type { Database } from '@nostr-newsletter/db';

/** D1 rejects statements with more than 100 bound parameters. */
export const D1_MAX_BOUND_PARAMETERS = 100;

/** One statement accepted by `db.batch`. */
export type D1BatchStatement = Parameters<Database['batch']>[0][number];

/**
 * Rows per multi-row INSERT for `table` that stay under D1's bound-parameter limit.
 * Every column is counted as a parameter, which is an upper bound: Drizzle binds supplied values
 * and schema defaults, and inlines `null` for the rest.
 */
export function rowsPerInsert(table: Table): number {
  const columnCount = Object.keys(getTableColumns(table)).length;
  return Math.max(1, Math.floor(D1_MAX_BOUND_PARAMETERS / columnCount));
}

/** Splits `items` into consecutive chunks of at most `size` items. */
export function chunk<T>(items: readonly T[], size: number): T[][] {
  if (!Number.isInteger(size) || size < 1) {
    throw new Error(`Chunk size must be a positive integer (got ${size})`);
  }
  const chunks: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    chunks.push(items.slice(i, i + size));
  }
  return chunks;
}

/**
 * Runs statements in one D1 batch, which D1 executes as a single transaction: either every
 * statement is applied or none is.
 */
export async function runAtomicBatch(db: Database, statements: D1BatchStatement[]): Promise<void> {
  const [first, ...rest] = statements;
  if (!first) return;
  await db.batch([first, ...rest]);
}

