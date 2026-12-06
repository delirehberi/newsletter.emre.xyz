import { suppressions, eq, and, inArray } from '@nostr-newsletter/db';
import type { Database } from '@nostr-newsletter/db';

export type SuppressionReason = 'bounce' | 'complaint';

/** Stays under D1's limit of 100 bound parameters per query (userId + 90 emails). */
const SUPPRESSION_LOOKUP_CHUNK = 90;
const MAX_DETAIL_LENGTH = 500;

/**
 * Returns the subset of `emails` (lowercased) that bounced or complained for this creator.
 * Suppressions outlive contact rows and are never cleared by a re-subscribe.
 */
export async function findSuppressedEmails(db: Database, userId: string, emails: string[]): Promise<Set<string>> {
  const unique = Array.from(new Set(emails.map((email) => email.toLowerCase())));
  const suppressed = new Set<string>();
  for (let i = 0; i < unique.length; i += SUPPRESSION_LOOKUP_CHUNK) {
    const rows = await db
      .select({ email: suppressions.email })
      .from(suppressions)
      .where(
        and(eq(suppressions.userId, userId), inArray(suppressions.email, unique.slice(i, i + SUPPRESSION_LOOKUP_CHUNK)))
      );
    for (const row of rows) suppressed.add(row.email.toLowerCase());
  }
  return suppressed;
}

export async function isEmailSuppressed(db: Database, userId: string, email: string): Promise<boolean> {
  return (await findSuppressedEmails(db, userId, [email])).size > 0;
}

/**
 * Records a bounce or complaint for a creator/email pair. The first record wins; returns true only
 * when a new suppression was added.
 */
export async function recordSuppression(
  db: Database,
  entry: {
    userId: string;
    email: string;
    reason: SuppressionReason;
    detail?: string | null;
    campaignId?: string | null;
    now: number;
  }
): Promise<boolean> {
  const inserted = await db
    .insert(suppressions)
    .values({
      id: crypto.randomUUID(),
      userId: entry.userId,
      email: entry.email.toLowerCase(),
      reason: entry.reason,
      detail: entry.detail ? entry.detail.slice(0, MAX_DETAIL_LENGTH) : null,
      campaignId: entry.campaignId ?? null,
      createdAt: entry.now,
    })
    .onConflictDoNothing()
    .returning({ id: suppressions.id });
  return inserted.length > 0;
}

const COMPLAINT_PATTERN = /\breason=spam\b|\bcomplain(?:t|ed)?\b|\bspam report\b/i;
const HARD_BOUNCE_PATTERN =
  /\breason=hard-bounce\b|\bstatus=invalid\b|\bhard[ -]?bounce\b|\b5\.1\.[0-2]\b|\bmailbox (?:does not exist|unavailable|not found)\b|\buser unknown\b|\bno such user\b/i;

/**
 * Classifies a provider delivery error as a permanent bounce or complaint. Anything else (rate
 * limits, outages, bad credentials, soft bounces) is transient and must not suppress the address.
 */
export function classifyDeliveryFailure(error: string | null | undefined): SuppressionReason | null {
  if (!error) return null;
  if (COMPLAINT_PATTERN.test(error)) return 'complaint';
  if (HARD_BOUNCE_PATTERN.test(error)) return 'bounce';
  return null;
}
