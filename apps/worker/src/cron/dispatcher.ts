import {
  campaigns,
  campaignBatches,
  campaignRecipients,
  eq,
  and,
  lte,
  inArray,
} from '@nostr-newsletter/db';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import { sweepStaleEmailRecipients } from './email-recovery';
import type { Bindings, EmailJobMessage } from '../types';
import type { Database } from '@nostr-newsletter/db';

/** Recipients loaded per page while enqueuing a batch. */
export const DISPATCH_PAGE_SIZE = 500;
/** Recipients per EMAIL_QUEUE message. */
export const EMAIL_JOB_CHUNK_SIZE = 50;

/**
 * Hourly Cron Dispatcher (`0 * * * *`)
 * Identifies scheduled timezone batches matching the current UTC time window and enqueues them.
 *
 * Batch lifecycle: `pending` -> `dispatching` (claimed, enqueuing in progress) -> `queued` (every
 * recipient enqueued) -> `completed` (set by the email consumer). Recipients move `pending` -> `queued`
 * as soon as their queue message is sent, so a run that stops part-way leaves the batch `dispatching`
 * and the next run enqueues only the recipients that are still `pending`.
 */
export async function runHourlyCampaignDispatcher(
  db: Database,
  env: Bindings,
  scheduledTime: number
): Promise<{ dispatchedBatches: number; enqueuedMessages: number }> {
  const nowSec = Math.floor(scheduledTime / 1000);
  await sweepStaleEmailRecipients(db, env, nowSec);

  // Find due batches that are new, or that a previous run started but did not finish enqueuing
  const dueBatches = await db.query.campaignBatches.findMany({
    where: and(
      inArray(campaignBatches.status, ['pending', 'dispatching']),
      lte(campaignBatches.targetDispatchTimeUtc, nowSec)
    ),
    with: {
      campaign: true,
    },
  });

  let dispatchedBatches = 0;
  let enqueuedMessages = 0;

  for (const batch of dueBatches) {
    const campaign = batch.campaign;

    // Only process if parent campaign is scheduled or processing
    if (!campaign || (campaign.status !== 'scheduled' && campaign.status !== 'processing')) {
      continue;
    }

    const now = Math.floor(Date.now() / 1000);

    // Claim a new batch; the conditional update keeps overlapping runs from both claiming it
    if (batch.status === 'pending') {
      const claimed = await db
        .update(campaignBatches)
        .set({
          status: 'dispatching',
          dispatchedAt: now,
        })
        .where(and(eq(campaignBatches.id, batch.id), eq(campaignBatches.status, 'pending')))
        .returning({ id: campaignBatches.id });
      if (claimed.length === 0) {
        continue;
      }
    }

    // Move the parent campaign to processing once; only the run that makes the transition
    // emits campaign.started, even when several of its batches are due together.
    const started =
      campaign.status === 'scheduled'
        ? await db
            .update(campaigns)
            .set({ status: 'processing', updatedAt: now })
            .where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, 'scheduled')))
            .returning({ id: campaigns.id })
        : [];

    if (started.length > 0) {
      await enqueueWebhookEvent(
        db,
        env,
        campaign.userId,
        'campaign.started',
        {
          campaignId: campaign.id,
          name: campaign.name,
          subject: campaign.subject,
          totalRecipients: campaign.totalRecipients,
        },
        now
      );
    }

    const sent = await enqueuePendingRecipients(db, env, campaign, batch);
    enqueuedMessages += sent;

    // Every recipient is enqueued; the email consumer completes the batch once they are processed.
    // A batch with nothing left in flight is completed here, since no consumer run will see it.
    // The status guard keeps a batch the consumer already completed from moving backwards.
    const inFlight =
      sent > 0
        ? true
        : !!(await db.query.campaignRecipients.findFirst({
            where: and(
              eq(campaignRecipients.batchId, batch.id),
              inArray(campaignRecipients.status, ['pending', 'queued'])
            ),
          }));
    await db
      .update(campaignBatches)
      .set({ status: inFlight ? 'queued' : 'completed' })
      .where(and(eq(campaignBatches.id, batch.id), eq(campaignBatches.status, 'dispatching')));

    dispatchedBatches++;
  }

  return { dispatchedBatches, enqueuedMessages };
}

type DueBatch = Awaited<ReturnType<Database['query']['campaignBatches']['findMany']>>[number];
type CampaignRecord = NonNullable<Awaited<ReturnType<Database['query']['campaigns']['findFirst']>>>;

/**
 * Enqueues every `pending` recipient of a batch, one page at a time, in messages of
 * EMAIL_JOB_CHUNK_SIZE recipients. Each chunk is marked `queued` right after its message is sent,
 * so the next page query never returns it again. Returns the number of messages sent.
 */
async function enqueuePendingRecipients(
  db: Database,
  env: Bindings,
  campaign: CampaignRecord,
  batch: Pick<DueBatch, 'id' | 'timezone'>
): Promise<number> {
  let messages = 0;

  for (;;) {
    const page = await db.query.campaignRecipients.findMany({
      where: and(eq(campaignRecipients.batchId, batch.id), eq(campaignRecipients.status, 'pending')),
      with: {
        contact: true,
      },
      limit: DISPATCH_PAGE_SIZE,
    });

    if (page.length === 0) {
      return messages;
    }

    for (let i = 0; i < page.length; i += EMAIL_JOB_CHUNK_SIZE) {
      const chunk = page.slice(i, i + EMAIL_JOB_CHUNK_SIZE);

      const job: EmailJobMessage = {
        campaignId: campaign.id,
        batchId: batch.id,
        newsletterId: campaign.newsletterId,
        templateId: campaign.templateId,
        providerKeyId: campaign.providerKeyId,
        userId: campaign.userId,
        fromEmail: campaign.fromEmail,
        fromName: campaign.fromName,
        replyTo: campaign.replyTo,
        subject: campaign.subject,
        recipients: chunk.map((r) => ({
          recipientId: r.id,
          contactId: r.contactId,
          email: r.email,
          name: r.contact?.name || null,
          timezone: r.contact?.timezone || batch.timezone,
        })),
      };

      await env.EMAIL_QUEUE.send(job);
      messages++;

      // The consumer may already have processed this chunk; only `pending` rows move to `queued`.
      await db
        .update(campaignRecipients)
        .set({ status: 'queued', queuedAt: Math.floor(Date.now() / 1000) })
        .where(
          and(
            inArray(
              campaignRecipients.id,
              chunk.map((r) => r.id)
            ),
            eq(campaignRecipients.status, 'pending')
          )
        );
    }
  }
}
