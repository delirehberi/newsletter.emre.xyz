/**
 * Webhook Exponential Backoff & Retry Policy
 * Attempt 1: 0s (Immediate)
 * Attempt 2: +60s (1 min)
 * Attempt 3: +300s (5 min)
 * Attempt 4: +900s (15 min)
 * Max Attempts: 4
 */

export const MAX_WEBHOOK_ATTEMPTS = 4;

/** Number of consecutive exhausted webhook deliveries before auto-disabling the webhook. */
export const MAX_WEBHOOK_CONSECUTIVE_FAILURES = 5;

export const RETRY_DELAYS_SECONDS = [
  0,    // Attempt 1
  60,   // Attempt 2
  300,  // Attempt 3
  900,  // Attempt 4
];

export interface RetryEvaluation {
  shouldRetry: boolean;
  nextAttemptNumber: number;
  delaySeconds: number;
  nextScheduledAt: number; // Unix timestamp in seconds
}

/**
 * Calculates the next retry parameters given the current attempt count.
 */
export function evaluateWebhookRetry(currentAttemptCount: number, fromTimestamp?: number): RetryEvaluation {
  const nextAttemptNumber = currentAttemptCount + 1;
  const now = fromTimestamp ?? Math.floor(Date.now() / 1000);

  if (nextAttemptNumber > MAX_WEBHOOK_ATTEMPTS) {
    return {
      shouldRetry: false,
      nextAttemptNumber,
      delaySeconds: 0,
      nextScheduledAt: now,
    };
  }

  const delaySeconds = RETRY_DELAYS_SECONDS[nextAttemptNumber - 1] ?? 900;

  return {
    shouldRetry: true,
    nextAttemptNumber,
    delaySeconds,
    nextScheduledAt: now + delaySeconds,
  };
}
