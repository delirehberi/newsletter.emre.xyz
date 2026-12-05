import { createTestEnv, createTestIdentity } from './mock-env';
import { createSqliteTestDb, insertRow } from './sqlite-d1';

/**
 * A migrated SQLite database with one creator whose NIP-98 identity can sign requests,
 * plus a worker env bound to that database.
 */
export function createRouteHarness(options: { balanceCredits?: number; env?: Record<string, unknown> } = {}) {
  const { d1, db } = createSqliteTestDb();
  const identity = createTestIdentity('user_owner');
  insertRow(d1, 'users', {
    id: identity.user.id,
    pubkey: identity.pubkey,
    npub: identity.user.npub,
    role: 'creator',
    created_at: identity.user.createdAt,
    updated_at: identity.user.updatedAt,
  });
  insertRow(d1, 'credit_ledger', {
    id: 'ledger_owner',
    user_id: identity.user.id,
    balance_credits: options.balanceCredits ?? 0,
    total_purchased: options.balanceCredits ?? 0,
    total_consumed: 0,
    updated_at: identity.user.createdAt,
  });
  const env = createTestEnv(db, options.env);
  return { d1, db, env, ...identity, userId: identity.user.id };
}
