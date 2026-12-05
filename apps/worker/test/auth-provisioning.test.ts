import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { createNip98Header } from '@nostr-newsletter/core';
import worker from '../src/index';
import { createTestEnv } from './helpers/mock-env';
import { createSqliteTestDb, rows } from './helpers/sqlite-d1';

const ctx = {} as ExecutionContext;
const ME_URL = 'http://localhost/api/auth/me';

function signedMeRequest(secretKey: Uint8Array): Request {
  return new Request(ME_URL, {
    method: 'GET',
    headers: { Authorization: createNip98Header(ME_URL, 'GET', secretKey) },
  });
}

describe('Security: no database binding (T29)', () => {
  it('Security: a validly signed request without a DB binding returns 503 instead of a mock user', async () => {
    const res = await worker.fetch(signedMeRequest(generateSecretKey()), {} as never, ctx);

    expect(res.status).toBe(503);
    const json = (await res.json()) as { success: boolean; data?: unknown };
    expect(json.success).toBe(false);
    expect(json.data).toBeUndefined();
  });
});

describe('first-login provisioning (T31)', () => {
  it('two concurrent first requests from a new key both succeed with one user and one ledger row', async () => {
    const { d1, db } = createSqliteTestDb();
    const env = createTestEnv(db);
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);

    const responses = await Promise.all([
      worker.fetch(signedMeRequest(secretKey), env, ctx),
      worker.fetch(signedMeRequest(secretKey), env, ctx),
    ]);

    expect(responses.map((r) => r.status)).toEqual([200, 200]);
    const users = rows(d1, 'SELECT id FROM users WHERE pubkey = ?', pubkey) as Array<{ id: string }>;
    expect(users).toHaveLength(1);
    expect(rows(d1, 'SELECT user_id, balance_credits FROM credit_ledger')).toEqual([
      { user_id: users[0]!.id, balance_credits: 0 },
    ]);
  });

  it('a returning user is not provisioned again', async () => {
    const { d1, db } = createSqliteTestDb();
    const env = createTestEnv(db);
    const secretKey = generateSecretKey();

    expect((await worker.fetch(signedMeRequest(secretKey), env, ctx)).status).toBe(200);
    expect((await worker.fetch(signedMeRequest(secretKey), env, ctx)).status).toBe(200);

    expect(rows(d1, 'SELECT id FROM users')).toHaveLength(1);
    expect(rows(d1, 'SELECT id FROM credit_ledger')).toHaveLength(1);
  });
});
