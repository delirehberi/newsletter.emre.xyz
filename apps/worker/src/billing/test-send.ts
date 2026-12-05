import type { Context } from 'hono';
import { TEST_SEND_CREDIT_COST } from '@nostr-newsletter/core';
import type { Database } from '@nostr-newsletter/db';
import { debitCredits, creditCredits } from './ledger';
import {
  consumeRateLimit,
  rateLimitedResponse,
  TEST_SEND_LIMIT_PER_CREATOR,
  type RateLimitResult,
} from '../middleware/rate-limit';
import type { Bindings, Variables, ApiResponse } from '../types';

export type TestSendReservation =
  | { ok: true; refund: () => Promise<void> }
  | { ok: false; reason: 'rate_limited'; rateLimit: RateLimitResult }
  | { ok: false; reason: 'insufficient_credits'; balance: number };

/**
 * Admits one test email for a creator before it is sent.
 * - Every test send (newsletter or campaign) counts against one daily cap per creator.
 * - Sends through the platform sender cost TEST_SEND_CREDIT_COST credits; sends through the
 *   creator's own provider are free. `refund()` returns the charge when the send fails.
 */
export async function reserveTestSend(
  db: Database,
  userId: string,
  usesPlatformSender: boolean,
  referenceId: string
): Promise<TestSendReservation> {
  const rateLimit = await consumeRateLimit(db, {
    key: `test-send:user:${userId}`,
    ...TEST_SEND_LIMIT_PER_CREATOR,
  });
  if (!rateLimit.allowed) {
    return { ok: false, reason: 'rate_limited', rateLimit };
  }

  if (!usesPlatformSender) {
    return { ok: true, refund: async () => {} };
  }

  const debit = await debitCredits(db, userId, [
    {
      type: 'email_delivery_fee',
      amount: TEST_SEND_CREDIT_COST,
      description: 'Test email (platform sender)',
      referenceId,
    },
  ]);
  if (!debit.ok) {
    return { ok: false, reason: 'insufficient_credits', balance: debit.balance };
  }

  return {
    ok: true,
    refund: async () => {
      await creditCredits(
        db,
        userId,
        {
          type: 'refund',
          amount: TEST_SEND_CREDIT_COST,
          description: 'Refund: test email was not sent',
          referenceId,
        },
        'refund'
      );
    },
  };
}

/**
 * Builds the HTTP response for a test send that was not admitted.
 */
export function testSendRejected(
  c: Context<{ Bindings: Bindings; Variables: Variables }>,
  reservation: Extract<TestSendReservation, { ok: false }>
) {
  if (reservation.reason === 'rate_limited') {
    return rateLimitedResponse(
      c,
      reservation.rateLimit,
      `Daily test email limit reached (${TEST_SEND_LIMIT_PER_CREATOR.limit} per day). Try again tomorrow.`
    );
  }
  return c.json<ApiResponse>(
    {
      success: false,
      error: `Insufficient credits. A test email through the platform sender costs ${TEST_SEND_CREDIT_COST} credit. Available: ${reservation.balance}.`,
      timestamp: Date.now(),
    },
    402
  );
}
