import {
  campaigns,
  campaignBatches,
  campaignRecipients,
  contacts,
  newsletters,
  providerKeys,
  unsubscribes,
  eq,
  and,
  ne,
  inArray,
  sql,
} from '@nostr-newsletter/db';
import {
  createEmailDriver,
  applyUnsubscribeUrl,
  buildUnsubscribeUrl,
  signUnsubscribeToken,
  type SendResult,
} from '@nostr-newsletter/core';
import { decryptWithAppSecret, getAppSecret } from '../middleware/encryption';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import { classifyDeliveryFailure, findSuppressedEmails, recordSuppression } from '../email/suppressions';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, EmailJobMessage } from '../types';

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

  // 5. Initialize provider driver & credentials (only keys owned by the campaign's creator)
  let provider: 'cloudflare_email' | 'resend' | 'mailchimp' | 'custom' = 'cloudflare_email';
  let credentials: Record<string, string> = {};
  let providerError: string | null = null;

  if (job.providerKeyId && deliverable.length > 0) {
    const pKey = await db.query.providerKeys.findFirst({
      where: and(eq(providerKeys.id, job.providerKeyId), eq(providerKeys.userId, job.userId)),
    });
    if (!pKey) {
      providerError = 'Provider key unavailable';
    } else {
      try {
        const decryptedJson = await decryptWithAppSecret(pKey.encryptedConfig, env.APP_SECRET, env.ENVIRONMENT);
        credentials = JSON.parse(decryptedJson);
        provider = pKey.provider as any;
      } catch (err) {
        console.error(`[EmailConsumer] Failed to decrypt provider credentials: ${(err as Error).message}`);
        providerError = 'Provider credentials could not be decrypted';
      }
    }
  }

  const driver = createEmailDriver(provider, {
    cloudflareEmailBinding: env.EMAIL,
  });

  let sentCountInBatch = 0;
  let failedCountInBatch = 0;

  // 6. Dispatch to recipients in this chunk, recording each outcome before the next send
  for (const recipient of deliverable) {
    const claimed = await db
      .update(campaignRecipients)
      .set({ status: 'sending', queuedAt: sql`coalesce(${campaignRecipients.queuedAt}, ${now})` })
      .where(and(eq(campaignRecipients.id, recipient.id), inArray(campaignRecipients.status, IN_FLIGHT_STATUSES)))
      .returning({ id: campaignRecipients.id });
    if (claimed.length === 0) continue;

    const contact = recipient.contact;
    let skipReason: string | null = null;
    if (!contact || contact.status !== 'subscribed') {
      skipReason = `Contact is ${contact?.status ?? 'deleted'}`;
    } else if (suppressedEmails.has(recipient.email.toLowerCase())) {
      skipReason = 'Contact unsubscribed';
    } else if (bouncedEmails.has(recipient.email.toLowerCase())) {
      skipReason = 'Address is suppressed after a bounce or complaint';
    }

    if (skipReason) {
      await db
        .update(campaignRecipients)
        .set({ status: 'skipped', errorMessage: skipReason })
        .where(eq(campaignRecipients.id, recipient.id));
      continue;
    }

    if (providerError) {
      // Never fall back to the platform sender for a campaign configured with a custom provider.
      failedCountInBatch++;
      await db
        .update(campaignRecipients)
        .set({ status: 'failed', errorMessage: providerError })
        .where(eq(campaignRecipients.id, recipient.id));
      continue;
    }

    const signature = await signUnsubscribeToken(recipient.contactId, job.campaignId, links.secret);
    const unsubUrl = buildUnsubscribeUrl(links.publicBaseUrl, recipient.contactId, job.campaignId, signature);
    const personalizedHtml = applyUnsubscribeUrl(newsletter.htmlContent, unsubUrl);
    let sendResult: SendResult;

    try {
      sendResult = await driver.sendBatch(
        {
          fromEmail: job.fromEmail,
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

    const recipientFailed = !sendResult.success || sendResult.failedCount > 0;
    const bounceReason = sendResult.errors?.[0]?.error || (recipientFailed ? 'Send failed' : null);
    sentCountInBatch += sendResult.deliveredCount;
    failedCountInBatch += sendResult.success ? sendResult.failedCount : 1;
    await db
      .update(campaignRecipients)
      .set({
        status: recipientFailed ? 'failed' : 'sent',
        providerMessageId: sendResult.messageId || null,
        errorMessage: bounceReason,
        sentAt: sendResult.deliveredCount > 0 ? now : null,
      })
      .where(eq(campaignRecipients.id, recipient.id));

    if (recipientFailed) {
      const suppression = classifyDeliveryFailure(bounceReason);
      if (suppression) {
        await recordSuppression(db, {
          userId: job.userId,
          email: recipient.email,
          reason: suppression,
          detail: bounceReason,
          campaignId: job.campaignId,
          now,
        });
        await db
          .update(contacts)
          .set({ status: suppression === 'bounce' ? 'bounced' : 'unsubscribed', updatedAt: now })
          .where(and(eq(contacts.id, recipient.contactId), eq(contacts.userId, job.userId)));
      }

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
          reason: bounceReason,
        },
        now
      );
    }
  }

  // 7. Update campaign totals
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

  await completeEmailCampaign(db, env, job, now);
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
