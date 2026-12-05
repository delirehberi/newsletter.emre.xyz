import { rateLimits, nip98Replays, lt } from '@nostr-newsletter/db';
import type { Database } from '@nostr-newsletter/db';

/**
 * Deletes expired rate-limit windows and NIP-98 replay records.
 * Both tables only need rows inside their window, so the hourly cron keeps them small.
 */
export async function sweepExpiredSecurityRows(db: Database, nowSec: number): Promise<void> {
  await db.delete(rateLimits).where(lt(rateLimits.expiresAt, nowSec));
  await db.delete(nip98Replays).where(lt(nip98Replays.expiresAt, nowSec));
}
