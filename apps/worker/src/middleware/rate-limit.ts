import type { Context } from 'hono';
import { rateLimits, sql } from '@nostr-newsletter/db';
import type { Database } from '@nostr-newsletter/db';
import { computePayloadHash } from '@nostr-newsletter/core';
import type { Bindings, Variables, ApiResponse } from '../types';

export interface RateLimitRule {
  /** Identifies the limited subject, e.g. `subscribe:ip:<hash>`. */
  key: string;
  limit: number;
  windowSeconds: number;
}

export interface RateLimitResult {
  allowed: boolean;
  count: number;
  retryAfterSeconds: number;
}

/** Public subscribe: per client IP, per creator+recipient address, and per creator. */
export const SUBSCRIBE_LIMIT_PER_IP = { limit: 10, windowSeconds: 3600 };
export const SUBSCRIBE_LIMIT_PER_ADDRESS = { limit: 3, windowSeconds: 86_400 };
export const SUBSCRIBE_LIMIT_PER_CREATOR = { limit: 300, windowSeconds: 3600 };
/** Test sends (newsletter and campaign) share one daily budget per creator. */
export const TEST_SEND_LIMIT_PER_CREATOR = { limit: 20, windowSeconds: 86_400 };
/** Starter credit claim attempts per creator (each attempt fetches a NIP-05 document). */
export const STARTER_CLAIM_ATTEMPTS_PER_CREATOR = { limit: 10, windowSeconds: 3600 };

/**
 * Counts one hit against a fixed window shared by every Worker isolate.
 * A single UPSERT increments the counter (or starts a new window) and returns the new count,
 * so concurrent requests cannot both read a stale value.
 */
export async function consumeRateLimit(
  db: Database,
  rule: RateLimitRule,
  now: number = Math.floor(Date.now() / 1000)
): Promise<RateLimitResult> {
  const windowStart = Math.floor(now / rule.windowSeconds) * rule.windowSeconds;
  const expiresAt = windowStart + rule.windowSeconds;

  const [row] = await db
    .insert(rateLimits)
    .values({ key: rule.key, windowStart, count: 1, expiresAt })
    .onConflictDoUpdate({
      target: rateLimits.key,
      set: {
        count: sql`CASE WHEN ${rateLimits.windowStart} = ${windowStart} THEN ${rateLimits.count} + 1 ELSE 1 END`,
        windowStart,
        expiresAt,
      },
    })
    .returning({ count: rateLimits.count });

  const count = row?.count ?? 1;
  return { allowed: count <= rule.limit, count, retryAfterSeconds: Math.max(1, expiresAt - now) };
}

/**
 * Counts one hit against every rule and returns the first one that is exceeded, or null.
 */
export async function consumeRateLimits(
  db: Database,
  rules: RateLimitRule[],
  now: number = Math.floor(Date.now() / 1000)
): Promise<RateLimitResult | null> {
  let exceeded: RateLimitResult | null = null;
  for (const rule of rules) {
    const result = await consumeRateLimit(db, rule, now);
    if (!result.allowed && !exceeded) exceeded = result;
  }
  return exceeded;
}

/**
 * Hashes personal data (IP addresses, email addresses) before it is used in a rate-limit key.
 */
export async function rateLimitSubject(value: string): Promise<string> {
  return (await computePayloadHash(value.trim().toLowerCase())).slice(0, 32);
}

/**
 * The client IP as reported by Cloudflare's edge. Requests that did not pass through
 * Cloudflare (local development, tests) share the "unknown" bucket.
 */
export function clientIp(c: Context<{ Bindings: Bindings; Variables: Variables }>): string {
  return c.req.header('cf-connecting-ip')?.trim() || 'unknown';
}

export function rateLimitedResponse(
  c: Context<{ Bindings: Bindings; Variables: Variables }>,
  result: RateLimitResult,
  error = 'Too many requests. Please try again later.'
) {
  c.header('Retry-After', String(result.retryAfterSeconds));
  return c.json<ApiResponse>({ success: false, error, timestamp: Date.now() }, 429);
}
