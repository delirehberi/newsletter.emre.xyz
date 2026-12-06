import {
  campaigns,
  campaignBatches,
  campaignRecipients,
  and,
  asc,
  eq,
  gt,
  inArray,
  lte,
  ne,
  sql,
  type Database,
} from '@nostr-newsletter/db';
import { completeEmailCampaign } from '../queue/email-consumer';
import type { Bindings } from '../types';

/** Leave a full day for queue backlog and delayed retries before declaring delivery unknown. */
export const EMAIL_STALE_AFTER_SECONDS = 24 * 60 * 60;
const RECOVERY_PAGE_SIZE = 100;
const STALE_DELIVERY_ERROR = 'Email delivery expired; delivery outcome may be unknown';

async function expireCampaignRecipients(db: Database, campaignId: string, now: number): Promise<void> {
  // Legacy rows have no queued_at; their batch timestamp bounds the original enqueue time.
  const queuedAt = sql<number>`coalesce(${campaignRecipients.queuedAt},
    (select coalesce(dispatched_at, created_at) from ${campaignBatches}
      where ${campaignBatches.id} = ${campaignRecipients.batchId}),
    (select created_at from ${campaigns} where ${campaigns.id} = ${campaignRecipients.campaignId}))`;
  const staleRecipients = and(
    eq(campaignRecipients.campaignId, campaignId),
    inArray(campaignRecipients.status, ['queued', 'sending']),
    lte(queuedAt, now - EMAIL_STALE_AFTER_SECONDS)
  );
  const processingCampaign = and(eq(campaigns.id, campaignId), eq(campaigns.status, 'processing'));

  // D1 executes the counter and recipient transitions atomically, including cancellation races.
  await db.batch([
    db.update(campaigns)
      .set({
        failedCount: sql`${campaigns.failedCount} + (select count(*) from ${campaignRecipients} where ${staleRecipients})`,
      })
      .where(processingCampaign),
    db.update(campaignRecipients)
      .set({ status: 'failed', errorMessage: STALE_DELIVERY_ERROR })
      .where(and(staleRecipients, sql`exists (select 1 from ${campaigns} where ${processingCampaign})`)),
  ]);
}

export async function sweepStaleEmailRecipients(db: Database, env: Bindings, now: number): Promise<void> {
  let cursor: string | undefined;
  for (;;) {
    const processing = await db.query.campaigns.findMany({
      where: and(eq(campaigns.status, 'processing'), cursor ? gt(campaigns.id, cursor) : undefined),
      orderBy: asc(campaigns.id),
      limit: RECOVERY_PAGE_SIZE,
    });
    if (processing.length === 0) return;

    for (const campaign of processing) {
      await expireCampaignRecipients(db, campaign.id, now);
      await db.update(campaignBatches)
        .set({ status: 'completed' })
        .where(and(
          eq(campaignBatches.campaignId, campaign.id),
          ne(campaignBatches.status, 'completed'),
          sql`not exists (select 1 from ${campaignRecipients} where ${and(
            eq(campaignRecipients.batchId, campaignBatches.id),
            inArray(campaignRecipients.status, ['pending', 'queued', 'sending'])
          )})`
        ));
      await completeEmailCampaign(db, env, {
        campaignId: campaign.id,
        userId: campaign.userId,
        subject: campaign.subject,
      }, now);
    }
    cursor = processing[processing.length - 1]!.id;
  }
}
