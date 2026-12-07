import {
  campaigns,
  campaignBatches,
  campaignRecipients,
  eq,
  and,
  lte,
  inArray,
  or,
  isNull,
  sql,
} from '@nostr-newsletter/db';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import { sweepStaleEmailRecipients } from './email-recovery';
import { completeEmailCampaign } from '../queue/email-consumer';
import { chunk } from '../db/batch-insert';
import type { Bindings, EmailJobMessage } from '../types';
import type { Database } from '@nostr-newsletter/db';

/** Recipients loaded per page while enqueuing a batch. */
export const DISPATCH_PAGE_SIZE = 500;
/**
 * Recipients per EMAIL_QUEUE message. The consumer's D1 cost per message is
 * maxQueriesPerEmailJob(EMAIL_JOB_CHUNK_SIZE) (queue/email-consumer.ts); times the consumer's
 * `max_batch_size` in wrangler.jsonc it must stay under D1's 1,000 queries per invocation.
 * Each dispatched page costs this run 2 queries (page read + one reservation batch), plus 1 when
 * nothing on the page could be reserved.
 */
export const EMAIL_JOB_CHUNK_SIZE = 25;
export const DISPATCH_LEASE_SECONDS = 15 * 60;

/**
 * Cron Dispatcher (runs every 15 minutes, see wrangler.jsonc triggers)
 * Enqueues every timezone batch whose target dispatch time has passed. A batch is due once
 * `targetDispatchTimeUtc <= now`, so the 15-minute cadence delivers each batch at most 15 minutes
 * after its target. Current IANA UTC offsets are multiples of 15 minutes (e.g. +05:30 is due at :30),
 * so this cadence also covers fractional-offset zones.
 *
 * Batch lifecycle: `pending` -> `dispatching` (claimed, enqueuing in progress) -> `queued` (every
 * recipient reserved) -> `completed`. Recipients are reserved before enqueueing; uncertain sends
 * remain queued for stale-delivery recovery rather than risking a duplicate email.
 */
export async function runHourlyCampaignDispatcher(
  db: Database,
  env: Bindings,
  scheduledTime: number
): Promise<{ dispatchedBatches: number; enqueuedMessages: number }> {
  const nowSec = Math.floor(scheduledTime / 1000);
  try {
    await sweepStaleEmailRecipients(db, env, nowSec);
  } catch (error) {
    console.error('Stale email recipient sweep failed', { error });
  }

  return dispatchDueCampaignBatches(db, env, nowSec);
}

/**
 * Dispatches the due batches, optionally limited to one campaign. Used by the cron and, for an
 * immediate campaign, right after its creation so delivery does not wait for the next cron run.
 * A batch another run has already claimed is skipped by the lease, so overlapping runs are safe.
 */
export async function dispatchDueCampaignBatches(
  db: Database,
  env: Bindings,
  nowSec: number,
  campaignId?: string
): Promise<{ dispatchedBatches: number; enqueuedMessages: number }> {
  // Find due batches that are new, or that a previous run started but did not finish enqueuing
  const dueBatches = await db.query.campaignBatches.findMany({
    where: and(
      inArray(campaignBatches.status, ['pending', 'dispatching']),
      lte(campaignBatches.targetDispatchTimeUtc, nowSec),
      campaignId ? eq(campaignBatches.campaignId, campaignId) : undefined
    ),
    with: {
      campaign: true,
    },
  });

  let dispatchedBatches = 0;
  let enqueuedMessages = 0;

  for (const batch of dueBatches) {
    try {
      const sent = await dispatchBatch(db, env, batch);
      if (sent === null) continue;
      enqueuedMessages += sent;
      dispatchedBatches++;
    } catch (error) {
      console.error('Campaign batch dispatch failed', { batchId: batch.id, error });
    }
  }

  return { dispatchedBatches, enqueuedMessages };
}

type DueBatch = Awaited<ReturnType<Database['query']['campaignBatches']['findMany']>>[number];
type CampaignRecord = NonNullable<Awaited<ReturnType<Database['query']['campaigns']['findFirst']>>>;

async function dispatchBatch(
  db: Database,
  env: Bindings,
  batch: DueBatch & { campaign: CampaignRecord | null }
): Promise<number | null> {
  const campaign = batch.campaign;

  // Only process if parent campaign is scheduled or processing
  if (!campaign || (campaign.status !== 'scheduled' && campaign.status !== 'processing')) {
    await db.update(campaignBatches)
      .set({ status: 'failed', dispatchLeaseUntil: null })
      .where(and(eq(campaignBatches.id, batch.id), inArray(campaignBatches.status, ['pending', 'dispatching'])));
    return null;
  }

  const now = Math.floor(Date.now() / 1000);
  const leaseUntil = now + DISPATCH_LEASE_SECONDS;
  const claimed = await db.update(campaignBatches)
    .set({ status: 'dispatching', dispatchedAt: now, dispatchLeaseUntil: leaseUntil })
    .where(and(
      eq(campaignBatches.id, batch.id),
      inArray(campaignBatches.status, ['pending', 'dispatching']),
      or(isNull(campaignBatches.dispatchLeaseUntil), lte(campaignBatches.dispatchLeaseUntil, now))
    )).returning({ id: campaignBatches.id });
  if (claimed.length === 0) return null;

  await startCampaign(db, env, campaign, now);
  const sent = await enqueuePendingRecipients(db, env, campaign, { ...batch, dispatchLeaseUntil: leaseUntil });

  // The status guard keeps a batch the consumer already completed from moving backwards.
  await db.update(campaignBatches)
    .set({ status: 'queued', dispatchLeaseUntil: null })
    .where(and(eq(campaignBatches.id, batch.id), eq(campaignBatches.status, 'dispatching'),
      eq(campaignBatches.dispatchLeaseUntil, leaseUntil)));
  await completeEmailCampaign(db, env, {
    campaignId: campaign.id, batchId: batch.id, userId: campaign.userId, subject: campaign.subject,
  }, now);
  return sent;
}

async function startCampaign(db: Database, env: Bindings, campaign: CampaignRecord, now: number): Promise<void> {
  // Move the parent campaign to processing once; only the run that makes the transition
  // emits campaign.started, even when several of its batches are due together.
  const started = campaign.status === 'scheduled'
    ? await db.update(campaigns)
        .set({ status: 'processing', updatedAt: now })
        .where(and(eq(campaigns.id, campaign.id), eq(campaigns.status, 'scheduled')))
        .returning({ id: campaigns.id })
    : [];
  if (started.length === 0) return;
  await enqueueWebhookEvent(db, env, campaign.userId, 'campaign.started', {
    campaignId: campaign.id,
    name: campaign.name,
    subject: campaign.subject,
    totalRecipients: campaign.totalRecipients,
  }, now);
}

/**
 * Enqueues every `pending` recipient of a batch, one page at a time, in messages of
 * EMAIL_JOB_CHUNK_SIZE recipients. Reserve each page before sending so a crash after queue
 * acceptance cannot cause redispatch. Uncertain reservations follow queuedAt recovery.
 */
async function enqueuePendingRecipients(
  db: Database,
  env: Bindings,
  campaign: CampaignRecord,
  batch: Pick<DueBatch, 'id' | 'timezone' | 'campaignId'> & { dispatchLeaseUntil: number }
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

    const candidateChunks = chunk(page, EMAIL_JOB_CHUNK_SIZE);
    const reservedIds = await reserveRecipients(
      db, batch, candidateChunks.map((candidates) => candidates.map((recipient) => recipient.id))
    );
    const jobs: MessageSendRequest<EmailJobMessage>[] = [];
    for (const candidates of candidateChunks) {
      const reserved = candidates.filter((recipient) => reservedIds.has(recipient.id));
      if (reserved.length === 0) continue;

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
        recipients: reserved.map((r) => ({
          recipientId: r.id,
          contactId: r.contactId,
          email: r.email,
          name: r.contact?.name || null,
          timezone: r.contact?.timezone || batch.timezone,
        })),
      };

      jobs.push({ body: job });
    }
    if (jobs.length === 0) continue;
    await env.EMAIL_QUEUE.sendBatch(jobs);
    messages += jobs.length;
  }
}

/**
 * Reserves a page of recipients, one UPDATE per job chunk, in a single D1 batch: one query against
 * the per-invocation limit however many chunks the page has. The lease check runs inside the same
 * transaction, so either every chunk sees the lease held or none does.
 */
async function reserveRecipients(
  db: Database,
  batch: { id: string; dispatchLeaseUntil: number; campaignId: string },
  recipientIdChunks: string[][]
): Promise<Set<string>> {
  const now = Math.floor(Date.now() / 1000);
  const leaseHeld = and(
    sql`exists (select 1 from ${campaignBatches} where ${and(
      eq(campaignBatches.id, batch.id),
      eq(campaignBatches.status, 'dispatching'),
      eq(campaignBatches.dispatchLeaseUntil, batch.dispatchLeaseUntil),
      sql`${campaignBatches.dispatchLeaseUntil} > ${now}`
    )})`,
    sql`exists (select 1 from ${campaigns} where ${and(
      eq(campaigns.id, batch.campaignId), eq(campaigns.status, 'processing')
    )})`
  );
  const statements = recipientIdChunks.map((recipientIds) => db.update(campaignRecipients)
    .set({ status: 'queued', queuedAt: now })
    .where(and(
      inArray(campaignRecipients.id, recipientIds),
      eq(campaignRecipients.status, 'pending'),
      leaseHeld
    )).returning({ id: campaignRecipients.id }));
  const [first, ...rest] = statements;
  const results = first ? await db.batch([first, ...rest]) : [];
  const reserved = (results as Array<Array<{ id: string }>>).flat();
  if (reserved.length === 0) {
    // Recipients removed mid-dispatch (e.g. contact deletion) leave an empty page; only a lost
    // lease or a cancelled campaign must stop this owner.
    const [owner] = await db.select({ id: campaignBatches.id }).from(campaignBatches)
      .where(and(eq(campaignBatches.id, batch.id), leaseHeld)).limit(1);
    if (!owner) throw new Error('Dispatch lease expired or campaign no longer dispatchable');
  }
  return new Set(reserved.map((recipient) => recipient.id));
}
