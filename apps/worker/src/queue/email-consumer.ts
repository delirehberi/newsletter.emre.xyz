import {
  campaigns,
  campaignBatches,
  campaignRecipients,
  contacts,
  newsletters,
  providerKeys,
  suppressions,
  unsubscribes,
  users,
  eq,
  and,
  ne,
  inArray,
  sql,
} from '@nostr-newsletter/db';
import {
  createEmailDriver,
  isSendableProviderKey,
  applyUnsubscribeUrl,
  buildUnsubscribeUrl,
  signUnsubscribeToken,
  emailUsesPlatformDomain,
  evaluatePlatformSender,
  type SendResult,
} from '@nostr-newsletter/core';
import { decryptWithAppSecret, getAppSecret } from '../middleware/encryption';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import { classifyDeliveryFailure, findSuppressedEmails } from '../email/suppressions';
import { chunk, type D1BatchStatement } from '../db/batch-insert';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, EmailJobMessage } from '../types';

/**
 * D1 query budget. Workers Paid allows 1,000 D1 queries per invocation, and one `db.batch()`
 * counts as a single query. For a message of up to 90 recipients the consumer runs at most:
 * - 7 reads on a platform-domain From (campaign, sender owner, newsletter, recipients, unsubscribes,
 *   suppressions, provider key). The owner lookup is skipped for any other domain.
 * - 3 writes: claim/skip batch, outcome batch, campaign totals
 * - 6 for completion: batch check + update, campaign check + update, final read + webhook lookup
 * - plus 1 webhook lookup per recipient whose send failed (`email.bounced`).
 * With `max_batch_size` 10 (wrangler.jsonc) and EMAIL_JOB_CHUNK_SIZE 25 (cron/dispatcher.ts) the
 * worst case is 10 x (16 + 25) = 410 queries per invocation.
 */
export const EMAIL_JOB_FIXED_QUERIES = 16;
export const D1_QUERIES_PER_INVOCATION = 1_000;

/** Upper bound on D1 queries for one EMAIL_QUEUE message carrying `recipients` recipients. */
export function maxQueriesPerEmailJob(recipients: number): number {
  return EMAIL_JOB_FIXED_QUERIES + recipients;
}

/** Ids per `WHERE id IN (...)`, leaving room under D1's 100 bound parameters for the other values. */
const IDS_PER_STATEMENT = 90;
const MAX_SUPPRESSION_DETAIL_LENGTH = 500;

/** Recipient states that still need a send attempt. Anything else was already handled. */
const IN_FLIGHT_STATUSES: Array<'pending' | 'queued'> = ['pending', 'queued'];
const UNFINISHED_STATUSES: Array<'pending' | 'queued' | 'sending'> = [...IN_FLIGHT_STATUSES, 'sending'];
const RETRY_BASE_DELAY_SECONDS = 60;
const RETRY_MAX_DELAY_SECONDS = 3_600;
const RETRY_MAX_EXPONENT = 6;

function retryEmailMessages(messages: readonly Message<EmailJobMessage>[]): void {
  for (const message of messages) {
    const exponent = Math.min(message.attempts - 1, RETRY_MAX_EXPONENT);
    message.retry({ delaySeconds: Math.min(RETRY_BASE_DELAY_SECONDS * 2 ** exponent, RETRY_MAX_DELAY_SECONDS) });
  }
}

interface UnsubscribeLinkConfig {
  secret: string;
  publicBaseUrl: string;
}

/**
 * EMAIL_QUEUE Consumer
 * Processes batched email dispatches, personalizes headers & unsubscribe links, and updates campaign stats.
 *
 * Each message is acknowledged only after it is fully processed. An unexpected error (for example a
 * D1 failure) retries just that message; recipients already marked `sent`, `failed` or `skipped`
 * are never sent to again, so redelivery is safe.
 */
export async function processEmailQueueBatch(
  batch: MessageBatch<EmailJobMessage>,
  db: Database,
  env: Bindings
): Promise<void> {
  // Every email must carry a working, signed unsubscribe link. Without the public base URL
  // or signing secret, retry later instead of sending non-compliant mail.
  let unsubscribeSecret: string;
  try {
    unsubscribeSecret = getAppSecret(env.APP_SECRET, env.ENVIRONMENT);
  } catch (err) {
    console.error(`[EmailConsumer] Cannot sign unsubscribe links: ${(err as Error).message}`);
    retryEmailMessages(batch.messages);
    return;
  }
  const publicBaseUrl = env.PUBLIC_BASE_URL?.trim();
  if (!publicBaseUrl) {
    console.error('[EmailConsumer] PUBLIC_BASE_URL is not configured; cannot build unsubscribe links');
    retryEmailMessages(batch.messages);
    return;
  }

  for (const message of batch.messages) {
    try {
      await processEmailJob(message.body, db, env, { secret: unsubscribeSecret, publicBaseUrl });
      message.ack();
    } catch (err) {
      console.error(
        `[EmailConsumer] Message ${message.id} for campaign ${message.body?.campaignId} failed (attempt ${message.attempts}); retrying:`,
        (err as Error).message
      );
      retryEmailMessages([message]);
    }
  }
}

/**
 * Sends one queue message's chunk of recipients.
 * Re-reads the campaign, recipients and contacts from D1 so that cancellations, unsubscribes and
 * earlier deliveries since the message was enqueued are respected.
 */
export async function processEmailJob(
  job: EmailJobMessage,
  db: Database,
  env: Bindings,
  links: UnsubscribeLinkConfig
): Promise<void> {
  const now = Math.floor(Date.now() / 1000);
  const recipientIds = job.recipients.map((r) => r.recipientId);

  // 1. The campaign must still exist, belong to the job's creator, and not be cancelled
  const campaign = await db.query.campaigns.findFirst({
    where: and(eq(campaigns.id, job.campaignId), eq(campaigns.userId, job.userId)),
  });
  if (!campaign) {
    console.error(`[EmailConsumer] Campaign ${job.campaignId} not found for user ${job.userId}; dropping message`);
    return;
  }
  if (campaign.status === 'cancelled') {
    if (recipientIds.length > 0) {
      await db
        .update(campaignRecipients)
        .set({ status: 'skipped', errorMessage: 'Campaign cancelled' })
        .where(
          and(
            inArray(campaignRecipients.id, recipientIds),
            eq(campaignRecipients.campaignId, job.campaignId),
            inArray(campaignRecipients.status, IN_FLIGHT_STATUSES)
          )
        );
    }
    return;
  }

  // Queued jobs keep the From address they were given. Reject a platform-domain address that is
  // not this creator's npub sender, including names reserved for the platform (`support`, `billing`).
  let outboundFromEmail = job.fromEmail;
  if (emailUsesPlatformDomain(job.fromEmail, env.PLATFORM_EMAIL_DOMAIN)) {
    const owner = await db.query.users.findFirst({
      where: eq(users.id, job.userId),
    });
    const sender = evaluatePlatformSender(job.fromEmail, {
      npub: owner?.npub,
      pubkey: owner?.pubkey,
      platformDomain: env.PLATFORM_EMAIL_DOMAIN,
    });
    if (!sender.allowed) {
      const errorMessage = sender.error || 'Platform sender address does not belong to this account';
      console.error(`[EmailConsumer] Campaign ${job.campaignId} sender rejected: ${errorMessage}`);
      if (recipientIds.length > 0) {
        await db
          .update(campaignRecipients)
          .set({ status: 'failed', errorMessage })
          .where(
            and(
              inArray(campaignRecipients.id, recipientIds),
              eq(campaignRecipients.campaignId, job.campaignId),
              inArray(campaignRecipients.status, IN_FLIGHT_STATUSES)
            )
          );
      }
      return;
    }
    outboundFromEmail = sender.normalizedFromEmail || job.fromEmail;
  }

  // 2. Fetch newsletter HTML
  const newsletter = await db.query.newsletters.findFirst({
    where: eq(newsletters.id, job.newsletterId),
  });

  if (!newsletter) {
    console.error(`[EmailConsumer] Newsletter ${job.newsletterId} not found for campaign ${job.campaignId}`);
    return;
  }

  // 3. Only recipients of this campaign that have not been handled yet (redelivery-safe)
  const deliverable =
    recipientIds.length > 0
      ? await db.query.campaignRecipients.findMany({
          where: and(
            inArray(campaignRecipients.id, recipientIds),
            eq(campaignRecipients.campaignId, job.campaignId),
            inArray(campaignRecipients.status, IN_FLIGHT_STATUSES)
          ),
          with: {
            contact: true,
          },
        })
      : [];

  // 4. Addresses that unsubscribed, bounced or complained after the campaign was scheduled
  const deliverableEmails = Array.from(new Set(deliverable.map((r) => r.email.toLowerCase())));
  const suppressedEmails = new Set(
    deliverableEmails.length > 0
      ? (
          await db
            .select({ email: unsubscribes.email })
            .from(unsubscribes)
            .where(and(eq(unsubscribes.userId, job.userId), inArray(unsubscribes.email, deliverableEmails)))
        ).map((row) => row.email.toLowerCase())
      : []
  );
  const bouncedEmails = await findSuppressedEmails(db, job.userId, deliverableEmails);

  // 5. Initialize provider driver & credentials (only keys owned by the campaign's creator).
  //    The delivery mode stored at creation decides the route, not the key id: deleting a key nulls
  //    campaigns.provider_key_id, and a campaign billed as custom must then fail, not use env.EMAIL.
  let provider: 'cloudflare_email' | 'resend' | 'mailchimp' = 'cloudflare_email';
  let credentials: Record<string, string> = {};
  let providerError: string | null = null;

  if (campaign.deliveryMode === 'custom' && deliverable.length > 0) {
    const pKey = campaign.providerKeyId
      ? await db.query.providerKeys.findFirst({
          where: and(eq(providerKeys.id, campaign.providerKeyId), eq(providerKeys.userId, job.userId)),
        })
      : undefined;
    if (!pKey) {
      providerError = 'Provider key unavailable';
    } else if (!isSendableProviderKey(pKey)) {
      // The key was un-verified (new config or From address) or is a legacy platform-binding row
      // after the campaign was scheduled; it was billed as custom, so it must not reach env.EMAIL.
      providerError = 'Provider key is not verified';
    } else {
      try {
        const decryptedJson = await decryptWithAppSecret(pKey.encryptedConfig, env.APP_SECRET, env.ENVIRONMENT);
        credentials = JSON.parse(decryptedJson);
        provider = pKey.provider;
      } catch (err) {
        console.error(`[EmailConsumer] Failed to decrypt provider credentials: ${(err as Error).message}`);
        providerError = 'Provider credentials could not be decrypted';
      }
    }
  }

  const driver = createEmailDriver(provider, {
    cloudflareEmailBinding: env.EMAIL,
  });

  // 6. Claim every sendable recipient and skip ineligible ones in one D1 batch. Only rows this
  //    delivery claimed are sent, so a duplicate delivery of the message cannot email anyone twice.
  const skipGroups = new Map<string, string[]>();
  const sendable: typeof deliverable = [];
  for (const recipient of deliverable) {
    const reason = skipReasonFor(recipient, suppressedEmails, bouncedEmails);
    if (reason) skipGroups.set(reason, [...(skipGroups.get(reason) ?? []), recipient.id]);
    else sendable.push(recipient);
  }

  const inFlight = inArray(campaignRecipients.status, IN_FLIGHT_STATUSES);
  const claimStatements = chunk(sendable.map((r) => r.id), IDS_PER_STATEMENT).map((ids) => {
    const where = and(inArray(campaignRecipients.id, ids), inFlight);
    // Never fall back to the platform sender for a campaign configured with a custom provider.
    return providerError
      ? db.update(campaignRecipients).set({ status: 'failed', errorMessage: providerError }).where(where)
          .returning({ id: campaignRecipients.id })
      : db.update(campaignRecipients)
          .set({ status: 'sending', queuedAt: sql`coalesce(${campaignRecipients.queuedAt}, ${now})` })
          .where(where).returning({ id: campaignRecipients.id });
  });
  const skipStatements = Array.from(skipGroups).flatMap(([reason, ids]) =>
    chunk(ids, IDS_PER_STATEMENT).map((idsChunk) =>
      db.update(campaignRecipients).set({ status: 'skipped', errorMessage: reason })
        .where(and(inArray(campaignRecipients.id, idsChunk), inFlight))
    )
  );
  const claimResults = await runBatch(db, [...claimStatements, ...skipStatements]);
  const claimedIds = new Set(
    claimResults.slice(0, claimStatements.length).flatMap((result) => (result as Array<{ id: string }>).map((row) => row.id))
  );

  let sentCountInBatch = 0;
  let failedCountInBatch = providerError ? claimedIds.size : 0;
  const claimed = providerError ? [] : sendable.filter((recipient) => claimedIds.has(recipient.id));

  // 7. Send to each claimed recipient. Outcomes are collected and written together in one D1 batch,
  //    so the queries a message costs do not grow with its recipients.
  const outcomes = new Map<string, RecipientOutcome>();
  const suppressionStatements: D1BatchStatement[] = [];
  const bounces: Array<{ recipient: (typeof claimed)[number]; reason: string | null }> = [];
  const unsent = new Set(claimed.map((recipient) => recipient.id));
  let chunkError: unknown = null;
  try {
    for (const recipient of claimed) {
      const contact = recipient.contact;
      const signature = await signUnsubscribeToken(recipient.contactId, job.campaignId, links.secret);
      const unsubUrl = buildUnsubscribeUrl(links.publicBaseUrl, recipient.contactId, job.campaignId, signature);
      const personalizedHtml = applyUnsubscribeUrl(newsletter.htmlContent, unsubUrl);
      let sendResult: SendResult;

      try {
        sendResult = await driver.sendBatch(
          {
            fromEmail: outboundFromEmail,
            fromName: job.fromName,
            replyTo: job.replyTo || undefined,
            subject: job.subject,
            html: personalizedHtml,
            recipients: [
              {
                email: recipient.email,
                name: contact?.name || undefined,
                timezone: contact?.timezone || 'UTC',
                unsubscribeUrl: unsubUrl,
              },
            ],
            headers: {
              'List-Unsubscribe': `<${unsubUrl}>`,
              'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
            },
          },
          credentials
        );
      } catch (err) {
        sendResult = {
          success: false,
          provider: driver.name,
          deliveredCount: 0,
          failedCount: 1,
          errors: [{ email: recipient.email, error: err instanceof Error ? err.message : String(err) }],
        };
      }
      unsent.delete(recipient.id);

      const recipientFailed = !sendResult.success || sendResult.failedCount > 0;
      const bounceReason = sendResult.errors?.[0]?.error || (recipientFailed ? 'Send failed' : null);
      sentCountInBatch += sendResult.deliveredCount;
      failedCountInBatch += sendResult.success ? sendResult.failedCount : 1;
      outcomes.set(recipient.id, {
        status: recipientFailed ? 'failed' : 'sent',
        providerMessageId: sendResult.messageId || null,
        errorMessage: bounceReason,
        sentAt: sendResult.deliveredCount > 0 ? now : null,
      });

      if (recipientFailed) {
        const suppression = classifyDeliveryFailure(bounceReason);
        if (suppression) {
          // Same row recordSuppression() writes, built as a statement so it joins the outcome batch.
          suppressionStatements.push(
            db.insert(suppressions).values({
              id: crypto.randomUUID(),
              userId: job.userId,
              email: recipient.email.toLowerCase(),
              reason: suppression,
              detail: bounceReason ? bounceReason.slice(0, MAX_SUPPRESSION_DETAIL_LENGTH) : null,
              campaignId: job.campaignId,
              createdAt: now,
            }).onConflictDoNothing(),
            db.update(contacts)
              .set({ status: suppression === 'bounce' ? 'bounced' : 'unsubscribed', updatedAt: now })
              .where(and(eq(contacts.id, recipient.contactId), eq(contacts.userId, job.userId)))
          );
        }
        bounces.push({ recipient, reason: bounceReason });
      }
    }
  } catch (err) {
    chunkError = err;
  }

  // Claimed recipients never handed to the provider (an unexpected error mid-chunk) go back to
  // `queued`, so the retry of this message sends them instead of leaving them for stale recovery.
  // Outcomes of the sends that did happen are still recorded, counted and announced below.
  const releaseStatements = chunk(Array.from(unsent), IDS_PER_STATEMENT).map((ids) =>
    db.update(campaignRecipients).set({ status: 'queued' })
      .where(and(inArray(campaignRecipients.id, ids), eq(campaignRecipients.status, 'sending')))
  );
  await runBatch(db, [...outcomeStatements(db, outcomes), ...suppressionStatements, ...releaseStatements]);

  // 8. Bounce webhooks go out only once their outcomes are stored
  for (const { recipient, reason } of bounces) {
    await enqueueWebhookEvent(
      db,
      env,
      job.userId,
      'email.bounced',
      {
        campaignId: job.campaignId,
        recipientId: recipient.id,
        contactId: recipient.contactId,
        email: recipient.email,
        reason,
      },
      now
    );
  }

  // 9. Update campaign totals
  if (sentCountInBatch > 0 || failedCountInBatch > 0) {
    await db
      .update(campaigns)
      .set({
        sentCount: sql`${campaigns.sentCount} + ${sentCountInBatch}`,
        failedCount: sql`${campaigns.failedCount} + ${failedCountInBatch}`,
        updatedAt: now,
      })
      .where(eq(campaigns.id, job.campaignId));
  }

  if (chunkError) throw chunkError;
  await completeEmailCampaign(db, env, job, now);
}

interface RecipientOutcome {
  status: 'sent' | 'failed';
  providerMessageId: string | null;
  errorMessage: string | null;
  sentAt: number | null;
}

function skipReasonFor(
  recipient: { email: string; contact: { status: string } | null },
  unsubscribedEmails: Set<string>,
  bouncedEmails: Set<string>
): string | null {
  const contact = recipient.contact;
  if (!contact || contact.status !== 'subscribed') return `Contact is ${contact?.status ?? 'deleted'}`;
  if (unsubscribedEmails.has(recipient.email.toLowerCase())) return 'Contact unsubscribed';
  if (bouncedEmails.has(recipient.email.toLowerCase())) return 'Address is suppressed after a bounce or complaint';
  return null;
}

/** One `UPDATE ... WHERE id IN (...)` per distinct outcome; per-row values (message ids) split groups. */
function outcomeStatements(db: Database, outcomes: Map<string, RecipientOutcome>): D1BatchStatement[] {
  const groups = new Map<string, { outcome: RecipientOutcome; ids: string[] }>();
  for (const [id, outcome] of outcomes) {
    const key = JSON.stringify(outcome);
    const group = groups.get(key);
    if (group) group.ids.push(id);
    else groups.set(key, { outcome, ids: [id] });
  }
  return Array.from(groups.values()).flatMap(({ outcome, ids }) =>
    chunk(ids, IDS_PER_STATEMENT).map((idsChunk) =>
      db.update(campaignRecipients).set(outcome).where(inArray(campaignRecipients.id, idsChunk))
    )
  );
}

/** Runs statements as one D1 batch (one transaction, one query against the invocation limit). */
async function runBatch(db: Database, statements: D1BatchStatement[]): Promise<unknown[]> {
  const [first, ...rest] = statements;
  if (!first) return [];
  return db.batch([first, ...rest]);
}

export async function completeEmailCampaign(
  db: Database,
  env: Bindings,
  job: Pick<EmailJobMessage, 'campaignId' | 'batchId' | 'userId' | 'subject'>,
  now: number
): Promise<void> {
  // 8. Complete the batch once none of its recipients are waiting to be sent
  if (job.batchId) {
    const remainingInBatch = await db.query.campaignRecipients.findFirst({
      where: and(
        eq(campaignRecipients.batchId, job.batchId),
        inArray(campaignRecipients.status, UNFINISHED_STATUSES)
      ),
    });

    if (!remainingInBatch) {
      await db
        .update(campaignBatches)
        .set({ status: 'completed' })
        .where(and(eq(campaignBatches.id, job.batchId), ne(campaignBatches.status, 'completed')));
    }
  }

  // 9. Complete the campaign once nothing is waiting; only the transition emits campaign.completed
  const remainingInCampaign = await db.query.campaignRecipients.findFirst({
    where: and(
      eq(campaignRecipients.campaignId, job.campaignId),
      inArray(campaignRecipients.status, UNFINISHED_STATUSES)
    ),
  });

  if (!remainingInCampaign) {
    const completed = await db
      .update(campaigns)
      .set({ status: 'completed', updatedAt: now })
      .where(and(eq(campaigns.id, job.campaignId), eq(campaigns.status, 'processing')))
      .returning({ id: campaigns.id });

    if (completed.length > 0) {
      await emitCampaignCompleted(db, env, job, now);
    }
  }
}

async function emitCampaignCompleted(
  db: Database,
  env: Bindings,
  job: Pick<EmailJobMessage, 'campaignId' | 'userId' | 'subject'>,
  now: number
): Promise<void> {
  const updatedCampaign = await db.query.campaigns.findFirst({
    where: eq(campaigns.id, job.campaignId),
  });

  await enqueueWebhookEvent(
    db,
    env,
    job.userId,
    'campaign.completed',
    {
      campaignId: job.campaignId,
      name: updatedCampaign?.name || job.subject,
      totalRecipients: updatedCampaign?.totalRecipients || 0,
      sentCount: updatedCampaign?.sentCount || 0,
      failedCount: updatedCampaign?.failedCount || 0,
    },
    now
  );
}
