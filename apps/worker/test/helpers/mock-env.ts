import { vi } from 'vitest';
import { createHash } from 'node:crypto';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { createNip98Header, pubkeyToNpub } from '@nostr-newsletter/core';
import { nip98Replays } from '@nostr-newsletter/db';

export const TEST_APP_SECRET = '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
export const TEST_BASE_URL = 'https://newsletter.example.com';

/**
 * Creates a NIP-98 identity and the matching user row returned by the auth middleware lookup.
 */
export function createTestIdentity(userId = 'user_owner') {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  return {
    secretKey,
    pubkey,
    user: {
      id: userId,
      pubkey,
      npub: pubkeyToNpub(pubkey),
      role: 'creator' as const,
      allowedOrigins: null,
      createdAt: 1700000000,
      updatedAt: 1700000000,
    },
  };
}

let requestCounter = 0;

/** sha256 of a request body in lowercase hex, as carried in the NIP-98 `payload` tag. */
export function payloadHash(body: string): string {
  return createHash('sha256').update(body).digest('hex');
}

/**
 * Builds a NIP-98 signed JSON request whose `payload` tag covers the body. A unique query
 * parameter keeps every signed event distinct so the replay store never rejects a test request.
 */
export function signedJsonRequest(
  path: string,
  method: string,
  secretKey: Uint8Array,
  body?: unknown
): Request {
  requestCounter += 1;
  const separator = path.includes('?') ? '&' : '?';
  const url = `http://localhost${path}${separator}_r=${requestCounter}`;
  const bodyText = body === undefined ? undefined : JSON.stringify(body);
  return new Request(url, {
    method,
    headers: {
      'Content-Type': 'application/json',
      Authorization: createNip98Header(url, method, secretKey, bodyText ? payloadHash(bodyText) : undefined),
    },
    body: bodyText,
  });
}

export interface RecordedWrite {
  table: unknown;
  values?: unknown;
  set?: unknown;
}

/**
 * Minimal Drizzle-shaped mock database. `query` tables return `vi.fn` finders, and
 * every insert/update (except NIP-98 replay records) is recorded in `writes` for assertions.
 */
export function createMockDb(query: Record<string, Record<string, ReturnType<typeof vi.fn>>>) {
  const writes: { inserts: RecordedWrite[]; updates: RecordedWrite[] } = { inserts: [], updates: [] };
  const updateReturning = vi.fn().mockResolvedValue([{ id: 'updated' }]);

  const db: any = {
    query,
    insert: vi.fn((table: unknown) => ({
      values: vi.fn((values: unknown) => {
        // NIP-98 replay bookkeeping happens on every authenticated request; keep `writes` to domain rows.
        if (table !== nip98Replays) writes.inserts.push({ table, values });
        // Supports `insert().values().onConflictDoNothing().returning()` (e.g. the NIP-98 replay
        // store) by reporting the row as newly inserted.
        const result: any = Promise.resolve();
        result.onConflictDoNothing = vi.fn(() => ({
          returning: vi.fn(() => Promise.resolve([values])),
        }));
        return result;
      }),
    })),
    update: vi.fn((table: unknown) => ({
      set: vi.fn((set: unknown) => {
        writes.updates.push({ table, set });
        const whereResult: any = Promise.resolve(undefined);
        whereResult.returning = updateReturning;
        return { where: vi.fn(() => whereResult) };
      }),
    })),
  };

  return { db, writes, updateReturning };
}

export function createTestEnv(db: unknown, overrides: Record<string, unknown> = {}) {
  return {
    __mockDb: db,
    APP_SECRET: TEST_APP_SECRET,
    PUBLIC_BASE_URL: TEST_BASE_URL,
    EMAIL: { send: vi.fn().mockResolvedValue(undefined) },
    EMAIL_QUEUE: { send: vi.fn().mockResolvedValue(undefined), sendBatch: vi.fn().mockResolvedValue(undefined) },
    WEBHOOK_QUEUE: { send: vi.fn().mockResolvedValue(undefined) },
    DM_QUEUE: { send: vi.fn().mockResolvedValue(undefined), sendBatch: vi.fn().mockResolvedValue(undefined) },
    ...overrides,
  } as any;
}
