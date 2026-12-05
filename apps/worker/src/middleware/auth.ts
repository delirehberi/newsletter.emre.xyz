import { createMiddleware } from 'hono/factory';
import type { Context } from 'hono';
import {
  verifyNip98Header,
  pubkeyToNpub,
  computePayloadHash,
  defaultReplayStore,
  type Nip98ValidationResult,
} from '@nostr-newsletter/core';
import { users, creditLedger, eq, sql } from '@nostr-newsletter/db';
import type { Database, User } from '@nostr-newsletter/db';
import { D1ReplayStore } from './replay-store';
import type { Bindings, Variables } from '../types';

const NIP98_TOLERANCE_SECONDS = 120;
const BODY_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

/**
 * Parses the API_ORIGINS binding (comma-separated origins) into normalized origins.
 */
export function parseApiOrigins(raw: string | undefined): string[] {
  if (!raw) return [];
  const origins: string[] = [];
  for (const entry of raw.split(',')) {
    const trimmed = entry.trim();
    if (!trimmed) continue;
    try {
      origins.push(new URL(trimmed).origin);
    } catch {
      console.error(`[NIP-98] Ignoring invalid API_ORIGINS entry: ${trimmed}`);
    }
  }
  return origins;
}

/**
 * Reads the `u` tag of a NIP-98 Authorization header without verifying it.
 */
function readSignedUrl(authHeader: string): URL | null {
  try {
    const encoded = authHeader.trim().split(' ')[1];
    if (!encoded) return null;
    const event = JSON.parse(atob(encoded)) as { tags?: unknown };
    if (!Array.isArray(event.tags)) return null;
    const urlTag = event.tags.find((t): t is string[] => Array.isArray(t) && t[0] === 'u');
    return urlTag && typeof urlTag[1] === 'string' ? new URL(urlTag[1]) : null;
  } catch {
    return null;
  }
}

/**
 * The URL a token must be signed for: the request URL, or the same path and query on one of the
 * configured API_ORIGINS (for deployments where a proxy changes the host the Worker sees).
 * Client-controlled headers such as X-Forwarded-Host are never trusted.
 */
export function resolveExpectedNip98Url(requestUrl: string, authHeader: string, apiOrigins: string[]): string {
  const signed = readSignedUrl(authHeader);
  if (!signed || !apiOrigins.includes(signed.origin)) {
    return requestUrl;
  }
  const request = new URL(requestUrl);
  return `${signed.origin}${request.pathname}${request.search}`;
}

/**
 * Verifies the request's NIP-98 Authorization header:
 * - the `u` tag must match the request URL (or an allowed API origin with the same path),
 * - a request with a body must carry a `payload` tag equal to sha256(raw body),
 * - each event id is accepted once across all isolates (D1 replay store).
 */
async function verifyRequestNip98(
  c: Context<{ Bindings: Bindings; Variables: Variables }>,
  authHeader: string
): Promise<Nip98ValidationResult> {
  const method = c.req.method.toUpperCase();
  const expectedUrl = resolveExpectedNip98Url(c.req.url, authHeader, parseApiOrigins(c.env?.API_ORIGINS));

  let expectedPayloadHash: string | undefined;
  if (BODY_METHODS.has(method)) {
    const body = new Uint8Array(await c.req.arrayBuffer());
    if (body.byteLength > 0) {
      expectedPayloadHash = await computePayloadHash(body);
    }
  }

  const db = c.get('db');
  return verifyNip98Header(authHeader, expectedUrl, method, {
    toleranceSeconds: NIP98_TOLERANCE_SECONDS,
    expectedPayloadHash,
    replayStore: db ? new D1ReplayStore(db) : defaultReplayStore,
  });
}

/**
 * Returns the user for `pubkey`, creating it (and an empty credit ledger) on first login.
 *
 * Concurrent first requests from the same key race here, so the inserts are idempotent:
 * the user insert skips on the unique pubkey index, and the ledger row is attached to whichever
 * user row exists after it. One D1 batch runs all three statements in a single transaction.
 * Starter credits are not granted here (new keypairs are free); creators claim them once with a
 * verified NIP-05.
 */
export async function findOrProvisionUser(db: Database, pubkey: string): Promise<User> {
  const existing = await db.query.users.findFirst({
    where: eq(users.pubkey, pubkey),
  });
  if (existing) return existing;

  const now = Math.floor(Date.now() / 1000);

  const insertUser = db
    .insert(users)
    .values({
      id: crypto.randomUUID(),
      pubkey,
      npub: pubkeyToNpub(pubkey),
      role: 'creator',
      allowedOrigins: null,
      createdAt: now,
      updatedAt: now,
    })
    .onConflictDoNothing({ target: users.pubkey });

  const insertLedger = db
    .insert(creditLedger)
    .select((qb) =>
      qb
        .select({
          id: sql<string>`${crypto.randomUUID()}`.as('id'),
          userId: users.id,
          balanceCredits: sql<number>`0`.as('balance_credits'),
          totalPurchased: sql<number>`0`.as('total_purchased'),
          totalConsumed: sql<number>`0`.as('total_consumed'),
          updatedAt: sql<number>`${now}`.as('updated_at'),
        })
        .from(users)
        .where(eq(users.pubkey, pubkey))
    )
    .onConflictDoNothing({ target: creditLedger.userId });

  const selectUser = db.select().from(users).where(eq(users.pubkey, pubkey)).limit(1);

  const [, , selected] = await db.batch([insertUser, insertLedger, selectUser]);
  const user = selected[0];
  if (!user) {
    throw new Error(`Provisioning user for pubkey ${pubkey} returned no row`);
  }
  return user;
}

/**
 * NIP-98 Authentication Middleware
 * Enforces valid Nostr Schnorr HTTP request signatures.
 */
export const nip98AuthMiddleware = createMiddleware<{
  Bindings: Bindings;
  Variables: Variables;
}>(async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (!authHeader) {
    return c.json(
      {
        success: false,
        error: 'Missing Authorization header. Expected "Nostr <base64>" or "Bearer <base64>"',
        timestamp: Date.now(),
      },
      401
    );
  }

  const validation = await verifyRequestNip98(c, authHeader);

  if (!validation.valid || !validation.pubkey) {
    console.warn(`[NIP-98 Auth 401] ${c.req.method} ${c.req.url} - ${validation.error}`);
    return c.json(
      {
        success: false,
        error: validation.error || 'NIP-98 signature verification failed',
        timestamp: Date.now(),
      },
      401
    );
  }

  const pubkey = validation.pubkey.toLowerCase();
  const db = c.get('db');

  // Without a database there is no user to authenticate as; refuse instead of inventing one.
  if (!db) {
    console.error('[NIP-98 Auth] D1 database binding not available');
    return c.json(
      {
        success: false,
        error: 'Service unavailable',
        timestamp: Date.now(),
      },
      503
    );
  }

  const userRecord = await findOrProvisionUser(db, pubkey);

  c.set('user', userRecord);
  c.set('pubkey', pubkey);

  return await next();
});

/**
 * Optional Authentication Middleware
 * Attaches user context if valid NIP-98 header is present, but allows anonymous requests.
 */
export const optionalAuthMiddleware = createMiddleware<{
  Bindings: Bindings;
  Variables: Variables;
}>(async (c, next) => {
  const authHeader = c.req.header('Authorization');
  if (authHeader) {
    const validation = await verifyRequestNip98(c, authHeader);

    if (validation.valid && validation.pubkey) {
      const pubkey = validation.pubkey.toLowerCase();
      const db = c.get('db');
      if (db) {
        const userRecord = await db.query.users.findFirst({
          where: eq(users.pubkey, pubkey),
        });
        if (userRecord) {
          c.set('user', userRecord);
          c.set('pubkey', pubkey);
        }
      }
    }
  }

  return await next();
});

