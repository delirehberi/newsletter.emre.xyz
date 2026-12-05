import { nip98Replays } from '@nostr-newsletter/db';
import type { Database } from '@nostr-newsletter/db';
import type { Nip98ReplayStore } from '@nostr-newsletter/core';

/**
 * NIP-98 replay store shared by every Worker isolate.
 *
 * An event id is recorded with a single `INSERT ... ON CONFLICT DO NOTHING`, so two isolates
 * receiving the same token at the same time cannot both accept it: exactly one insert wins.
 * Rows expire once the event falls outside the timestamp window and are swept by the cron.
 */
export class D1ReplayStore implements Nip98ReplayStore {
  constructor(private readonly db: Database) {}

  async checkAndRecord(eventId: string, createdAt: number, ttlSeconds: number): Promise<boolean> {
    const now = Math.floor(Date.now() / 1000);
    const recorded = await this.db
      .insert(nip98Replays)
      .values({ eventId, expiresAt: Math.max(now, createdAt) + ttlSeconds })
      .onConflictDoNothing({ target: nip98Replays.eventId })
      .returning({ eventId: nip98Replays.eventId });
    return recorded.length === 0;
  }
}
