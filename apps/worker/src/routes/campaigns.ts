import { Hono, type Context } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import {
  campaigns,
  campaignBatches,
  campaignRecipients,
  contacts,
  contactTags,
  tags,
  unsubscribes,
  newsletters,
  templates,
  providerKeys,
  nostrProfiles,
  creditLedger,
  creditTransactions,
  eq,
  and,
  or,
  desc,
  inArray,
  notInArray,
  count,
} from '@nostr-newsletter/db';
import {
  getTimezoneBucketInfo,
  zonedLocalTimeToUtc,
  calculateCampaignTotalCost,
  calculateEmailDeliveryCost,
  createEmailDriver,
  isSendableProviderKey,
  validateSenderIdentity,
  resolveBuiltinSenderAddress,
  evaluatePlatformSender,
  applyUnsubscribeUrl,
} from '@nostr-newsletter/core';
import { decryptWithAppSecret } from '../middleware/encryption';
import { resolveOwnedProviderKey } from '../email/provider-keys';
import { debitCredits, creditCredits } from '../billing/ledger';
import { reserveTestSend, testSendRejected } from '../billing/test-send';
import { chunk, rowsPerInsert, runAtomicBatch, type D1BatchStatement } from '../db/batch-insert';
import { dispatchDueCampaignBatches } from '../cron/dispatcher';
import type { Database } from '@nostr-newsletter/db';
import type { Bindings, Variables, ApiResponse } from '../types';

export const campaignsRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

campaignsRouter.use('*', nip98AuthMiddleware);

/**
 * Largest audience one campaign may target. Creation writes every recipient in a single D1 batch
 * (one transaction); at 11 recipient rows per INSERT this is ~910 statements. A `db.batch()` counts
 * as one query against D1's 1,000 queries per Worker invocation, so the whole creation request runs
 * a few dozen queries; the cap instead bounds the transaction's size and the 30 s batch duration.
 * The audience is counted before it is loaded, so an oversized audience is rejected without reading
 * its rows. Larger lists need a queue-based fan-out instead of a single transaction.
 */
export const MAX_CAMPAIGN_RECIPIENTS = 10_000;

/**
 * True when the requested From address differs from the creator's built-in platform sender.
 */
function isCustomFromEmail(requested: string | undefined, builtinFromEmail: string): boolean {
  const trimmed = requested?.trim();
  return !!trimmed && trimmed.toLowerCase() !== builtinFromEmail.toLowerCase();
}

function providerKeyNotFound(c: Context<{ Bindings: Bindings; Variables: Variables }>) {
  return c.json<ApiResponse>(
    {
      success: false,
      error: 'Provider key not found',
      timestamp: Date.now(),
    },
    404
  );
}

/**
 * A provider key that is not an allow-listed, verified external provider must never send: legacy
 * `cloudflare_email` rows would use the platform binding while billed as custom.
 */
function providerKeyNotSendable(c: Context<{ Bindings: Bindings; Variables: Variables }>) {
  return c.json<ApiResponse>(
    {
      success: false,
      error: 'Your email provider is not verified. Verify it (or reconnect it) before sending with it.',
      timestamp: Date.now(),
    },
    400
  );
}

function customFromRequiresProvider(c: Context<{ Bindings: Bindings; Variables: Variables }>) {
  return c.json<ApiResponse>(
    {
      success: false,
      error: 'A custom From address requires a connected email provider',
      timestamp: Date.now(),
    },
    400
  );
}

function ownedFromEmail(
  c: Context<{ Bindings: Bindings; Variables: Variables }>,
  fromEmail: string,
  user: { npub: string; pubkey: string }
): { ok: true; fromEmail: string } | { ok: false; response: Response } {
  const decision = evaluatePlatformSender(fromEmail, {
    npub: user.npub,
    pubkey: user.pubkey,
    platformDomain: c.env.PLATFORM_EMAIL_DOMAIN,
  });
  if (!decision.allowed || !decision.normalizedFromEmail) {
    return {
      ok: false,
      response: c.json<ApiResponse>(
        {
          success: false,
          error: decision.error || 'Platform sender address does not belong to this account',
          timestamp: Date.now(),
        },
        400
      ),
    };
  }
  return { ok: true, fromEmail: decision.normalizedFromEmail };
}

type ContactRecord = NonNullable<Awaited<ReturnType<Database['query']['contacts']['findFirst']>>>;

type AudienceResult =
  | { ok: true; contacts: ContactRecord[]; total: number; tagFilterApplied: boolean }
  | { ok: false; error: string };

interface AudienceOptions {
  /** Count first and return no contacts when the audience is larger than this. */
  maxContacts?: number;
}

/**
 * Parses an optional list of tag ids from a request body.
 * Returns null when the value is not an array of non-empty strings.
 */
function parseTagIds(value: unknown): string[] | null {
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every((id) => typeof id === 'string' && id.trim() !== '')) {
    return null;
  }
  return Array.from(new Set(value.map((id: string) => id.trim())));
}

/**
 * Resolves the subscribed contacts a campaign targets.
 * - Tag ids must belong to the creator.
 * - An included-tag filter that matches no contacts yields an empty audience (never "everyone").
 * - Emails on the creator's unsubscribe list are always excluded, even if the contact row says subscribed.
 * Tag filters are SQL subqueries, so large segments never exceed D1's bound-parameter limit.
 */
async function resolveCampaignAudience(
  db: Database,
  userId: string,
  rawIncludedTagIds: unknown,
  rawExcludedTagIds: unknown,
  options: AudienceOptions = {}
): Promise<AudienceResult> {
  const includedTagIds = parseTagIds(rawIncludedTagIds);
  const excludedTagIds = parseTagIds(rawExcludedTagIds);
  if (!includedTagIds || !excludedTagIds) {
    return { ok: false, error: 'Tag filters must be arrays of tag ids' };
  }

  const requestedTagIds = Array.from(new Set([...includedTagIds, ...excludedTagIds]));
  if (requestedTagIds.length > 0) {
    const ownedTags = await db
      .select({ id: tags.id })
      .from(tags)
      .where(and(eq(tags.userId, userId), inArray(tags.id, requestedTagIds)));
    if (ownedTags.length !== requestedTagIds.length) {
      return { ok: false, error: 'One or more selected tags were not found' };
    }
  }

  const conditions = [
    eq(contacts.userId, userId),
    eq(contacts.status, 'subscribed'),
    notInArray(
      contacts.email,
      db.select({ email: unsubscribes.email }).from(unsubscribes).where(eq(unsubscribes.userId, userId))
    ),
  ];

  if (includedTagIds.length > 0) {
    conditions.push(
      inArray(
        contacts.id,
        db.select({ contactId: contactTags.contactId }).from(contactTags).where(inArray(contactTags.tagId, includedTagIds))
      )
    );
  }

  if (excludedTagIds.length > 0) {
    conditions.push(
      notInArray(
        contacts.id,
        db.select({ contactId: contactTags.contactId }).from(contactTags).where(inArray(contactTags.tagId, excludedTagIds))
      )
    );
  }

  const where = and(...conditions);
  const tagFilterApplied = includedTagIds.length > 0;
  if (options.maxContacts !== undefined) {
    const [counted] = await db.select({ total: count() }).from(contacts).where(where);
    const total = counted?.total ?? 0;
    if (total === 0 || total > options.maxContacts) {
      return { ok: true, contacts: [], total, tagFilterApplied };
    }
  }

  const audience = await db.query.contacts.findMany({ where });
  return { ok: true, contacts: audience, total: audience.length, tagFilterApplied };
}

function invalidAudience(c: Context<{ Bindings: Bindings; Variables: Variables }>, error: string) {
  return c.json<ApiResponse>(
    {
      success: false,
      error,
      timestamp: Date.now(),
    },
    400
  );
}

export const CAMPAIGN_DISPATCH_MODES = ['immediate', 'timezone_window', 'scheduled_utc'] as const;
export type CampaignDispatchMode = (typeof CAMPAIGN_DISPATCH_MODES)[number];
const DEFAULT_DISPATCH_MODE: CampaignDispatchMode = 'timezone_window';
const DEFAULT_TARGET_HOUR = 8;
const MAX_HOUR_OF_DAY = 23;
const SCHEDULED_DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

type CampaignStatus = NonNullable<Awaited<ReturnType<Database['query']['campaigns']['findFirst']>>>['status'];

/** Statuses a campaign may be cancelled from. Completed, failed and cancelled campaigns are final. */
export const CANCELLABLE_CAMPAIGN_STATUSES: CampaignStatus[] = ['draft', 'scheduled', 'processing'];
/** Recipient statuses that have not been handed to an email provider yet. */
const UNSENT_RECIPIENT_STATUSES: Array<'pending' | 'queued'> = ['pending', 'queued'];
/** Recipient statuses that consumed delivery (an attempt was made with the provider). */
const ATTEMPTED_RECIPIENT_STATUSES: Array<'sent' | 'failed' | 'bounced'> = ['sent', 'failed', 'bounced'];
/** Batch statuses that have not finished; they become `failed` when the campaign is cancelled. */
const OPEN_BATCH_STATUSES: Array<'pending' | 'queued' | 'dispatching'> = ['pending', 'queued', 'dispatching'];

interface ScheduleInput {
  dispatchMode: CampaignDispatchMode;
  scheduledDate: string;
  year: number;
  month: number;
  day: number;
  targetHour: number;
}

/**
 * Validates the scheduling fields of a campaign request. `scheduledDate` must be a real calendar
 * date (YYYY-MM-DD, defaults to today in UTC) and the target hour an integer 0-23.
 */
function parseScheduleInput(body: {
  dispatchMode?: unknown;
  scheduledDate?: unknown;
  targetSendWindowHour?: unknown;
  targetLocalHour?: unknown;
}): { ok: true; value: ScheduleInput } | { ok: false; error: string } {
  const dispatchMode = body.dispatchMode ?? DEFAULT_DISPATCH_MODE;
  if (typeof dispatchMode !== 'string' || !(CAMPAIGN_DISPATCH_MODES as readonly string[]).includes(dispatchMode)) {
    return { ok: false, error: `dispatchMode must be one of: ${CAMPAIGN_DISPATCH_MODES.join(', ')}` };
  }

  const targetHour = body.targetSendWindowHour ?? body.targetLocalHour ?? DEFAULT_TARGET_HOUR;
  if (typeof targetHour !== 'number' || !Number.isInteger(targetHour) || targetHour < 0 || targetHour > MAX_HOUR_OF_DAY) {
    return { ok: false, error: `The target send hour must be an integer between 0 and ${MAX_HOUR_OF_DAY}` };
  }

  const scheduledDate = body.scheduledDate ?? new Date().toISOString().slice(0, 10);
  const match = typeof scheduledDate === 'string' ? SCHEDULED_DATE_PATTERN.exec(scheduledDate) : null;
  if (!match) {
    return { ok: false, error: 'scheduledDate must be a date in YYYY-MM-DD format' };
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const probe = new Date(Date.UTC(year, month - 1, day));
  if (probe.getUTCFullYear() !== year || probe.getUTCMonth() !== month - 1 || probe.getUTCDate() !== day) {
    return { ok: false, error: 'scheduledDate is not a valid calendar date' };
  }

  return {
    ok: true,
    value: { dispatchMode: dispatchMode as CampaignDispatchMode, scheduledDate: match[0], year, month, day, targetHour },
  };
}

/**
 * UTC dispatch time (seconds) for a timezone batch:
 * - `immediate`: now;
 * - `scheduled_utc`: one instant for every recipient, `scheduledDate` at `targetHour` UTC;
 * - `timezone_window`: `scheduledDate` at `targetHour` in the batch's local time, with the offset
 *   taken at that date so DST changes between now and the send date are respected.
 */
export function computeBatchDispatchTimeUtc(schedule: ScheduleInput, timezone: string, nowSec: number): number {
  if (schedule.dispatchMode === 'immediate') return nowSec;
  if (schedule.dispatchMode === 'scheduled_utc') {
    return Math.floor(Date.UTC(schedule.year, schedule.month - 1, schedule.day, schedule.targetHour) / 1000);
  }
  return Math.floor(
    zonedLocalTimeToUtc(timezone, schedule.year, schedule.month, schedule.day, schedule.targetHour) / 1000
  );
}

/**
 * Credits to return when a campaign is cancelled, based on what was actually charged for it
 * (credit transactions referencing the campaign) minus what the recipients already attempted cost.
 * The platform fee is kept once any recipient was attempted; earlier refunds are subtracted, so a
 * repeated calculation never refunds twice.
 *
 * Attempts come from the campaign's send-time counters, because deleting a contact cascades to its
 * `campaign_recipients` rows and would otherwise make mail that was already sent look unsent. The
 * live row count still acts as a floor: the email consumer writes recipient outcomes and the
 * counters in separate statements, so a worker that dies between them leaves the counters short.
 */
async function computeCancellationRefund(
  db: Database,
  userId: string,
  campaignId: string,
  isCustomProvider: boolean
): Promise<number> {
  const charges = await db
    .select({ type: creditTransactions.type, amount: creditTransactions.amount })
    .from(creditTransactions)
    .where(and(eq(creditTransactions.userId, userId), eq(creditTransactions.referenceId, campaignId)));

  let chargedPlatform = 0;
  let chargedDelivery = 0;
  let alreadyRefunded = 0;
  for (const row of charges) {
    if (row.type === 'platform_service_fee') chargedPlatform += -row.amount;
    else if (row.type === 'email_delivery_fee') chargedDelivery += -row.amount;
    else if (row.type === 'refund') alreadyRefunded += row.amount;
  }

  const [attemptedRow] = await db
    .select({ attempted: count() })
    .from(campaignRecipients)
    .where(
      and(eq(campaignRecipients.campaignId, campaignId), inArray(campaignRecipients.status, ATTEMPTED_RECIPIENT_STATUSES))
    );
  const [counters] = await db
    .select({ sent: campaigns.sentCount, failed: campaigns.failedCount, bounced: campaigns.bouncedCount })
    .from(campaigns)
    .where(eq(campaigns.id, campaignId));
  const recordedAttempts = counters ? counters.sent + counters.failed + counters.bounced : 0;
  const attempted = Math.max(attemptedRow?.attempted ?? 0, recordedAttempts);

  const retainedPlatform = attempted > 0 ? chargedPlatform : 0;
  const retainedDelivery = Math.min(chargedDelivery, calculateEmailDeliveryCost(attempted, isCustomProvider));
  return Math.max(0, chargedPlatform + chargedDelivery - retainedPlatform - retainedDelivery - alreadyRefunded);
}

function campaignConflict(c: Context<{ Bindings: Bindings; Variables: Variables }>, error: string) {
  return c.json<ApiResponse>(
    {
      success: false,
      error,
      timestamp: Date.now(),
    },
    409
  );
}

/**
 * GET /api/campaigns
 * Lists all campaigns for the creator.
 */
campaignsRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10));
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query('limit') || '20', 10)));
  const offset = (page - 1) * limit;

  const items = await db.query.campaigns.findMany({
    where: eq(campaigns.userId, user.id),
    orderBy: [desc(campaigns.createdAt)],
    limit,
    offset,
    with: {
      newsletter: true,
      template: true,
    },
  });

  return c.json<ApiResponse>({
    success: true,
    data: {
      items,
      page,
      limit,
    },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/campaigns/estimate
 * Calculates eligible audience counts, timezone distribution, and itemized credit cost before dispatching.
 */
campaignsRouter.post('/estimate', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    newsletterId?: string;
    includedTagIds?: string[];
    tagIds?: string[];
    excludedTagIds?: string[];
    providerKeyId?: string;
    provider?: string;
    fromEmail?: string;
  };

  // 1. Verify newsletter ownership if newsletterId is provided
  if (body.newsletterId) {
    const newsletter = await db.query.newsletters.findFirst({
      where: and(eq(newsletters.id, body.newsletterId), eq(newsletters.userId, user.id)),
    });

    if (!newsletter) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Referenced newsletter does not exist or does not belong to you',
          timestamp: Date.now(),
        },
        404
      );
    }
  }

  // Determine provider mode (custom BYOP vs built-in platform sender)
  const providerResolution = await resolveOwnedProviderKey(db, user.id, body.providerKeyId);
  if (!providerResolution.ok) {
    return providerKeyNotFound(c);
  }
  const providerKey = providerResolution.providerKey;
  if (providerKey && !isSendableProviderKey(providerKey)) {
    return providerKeyNotSendable(c);
  }
  const isCustomProvider = !!providerKey;

  const builtinFromEmail = resolveBuiltinSenderAddress({
    npub: user.npub,
    pubkey: user.pubkey,
    platformDomain: c.env.PLATFORM_EMAIL_DOMAIN,
  });

  if (!providerKey && isCustomFromEmail(body.fromEmail, builtinFromEmail)) {
    return customFromRequiresProvider(c);
  }

  const effectiveFromEmail = providerKey
    ? (body.fromEmail?.trim() || providerKey.fromEmail || builtinFromEmail)
    : builtinFromEmail;
  const ownedSender = ownedFromEmail(c, effectiveFromEmail, user);
  if (!ownedSender.ok) return ownedSender.response;

  // 2. Query target subscribed contacts
  const audience = await resolveCampaignAudience(
    db,
    user.id,
    body.includedTagIds?.length ? body.includedTagIds : body.tagIds,
    body.excludedTagIds
  );
  if (!audience.ok) {
    return invalidAudience(c, audience.error);
  }
  const targetContacts = audience.contacts;

  // 3. Compute timezone distribution buckets
  const timezoneMap = new Map<string, number>();
  for (const ct of targetContacts) {
    const tz = ct.timezone || 'UTC';
    timezoneMap.set(tz, (timezoneMap.get(tz) || 0) + 1);
  }

  const timezoneBuckets = Array.from(timezoneMap.entries()).map(([tz, count]) => {
    const info = getTimezoneBucketInfo(tz);
    return {
      timezone: tz,
      count,
      hourOffset: info.utcOffsetHours,
    };
  });

  // 4. Calculate credit cost & balance
  const totalEligibleSubscribers = targetContacts.length;
  const costBreakdown = calculateCampaignTotalCost({
    recipientCount: totalEligibleSubscribers,
    isCustomProvider,
  });

  const ledger = await db.query.creditLedger.findFirst({
    where: eq(creditLedger.userId, user.id),
  });

  const balanceCredits = ledger?.balanceCredits ?? 0;
  const hasSufficientCredits = balanceCredits >= costBreakdown.totalCredits;

  return c.json<ApiResponse>({
    success: true,
    data: {
      totalEligibleSubscribers,
      estimatedCreditCost: costBreakdown.totalCredits,
      platformServiceCredits: costBreakdown.platformServiceCredits,
      emailDeliveryCredits: costBreakdown.emailDeliveryCredits,
      isCustomProvider,
      effectiveFromEmail: ownedSender.fromEmail,
      balanceCredits,
      hasSufficientCredits,
      timezoneBuckets,
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/campaigns/:id
 * Retrieves single campaign with batch breakdown and delivery counts.
 */
campaignsRouter.get('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const campaign = await db.query.campaigns.findFirst({
    where: and(eq(campaigns.id, id), eq(campaigns.userId, user.id)),
    with: {
      newsletter: true,
      template: true,
      batches: true,
    },
  });

  if (!campaign) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Campaign not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  return c.json<ApiResponse>({
    success: true,
    data: campaign,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/campaigns
 * Creates a new broadcast campaign, segments contacts by timezone into batches.
 */
campaignsRouter.post('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    newsletterId?: string;
    templateId?: string;
    providerKeyId?: string;
    provider?: string;
    name?: string;
    subject?: string;
    fromEmail?: string;
    fromName?: string;
    replyTo?: string;
    targetSendWindowHour?: unknown;
    targetLocalHour?: unknown;
    dispatchMode?: unknown;
    scheduledDate?: unknown; // YYYY-MM-DD
    tagIds?: string[];
    includedTagIds?: string[];
    excludedTagIds?: string[];
  };

  if (!body.newsletterId || !body.name) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Missing required campaign parameters: newsletterId and name are required',
        timestamp: Date.now(),
      },
      400
    );
  }

  const scheduleInput = parseScheduleInput(body);
  if (!scheduleInput.ok) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: scheduleInput.error,
        timestamp: Date.now(),
      },
      400
    );
  }
  const schedule = scheduleInput.value;

  // 1. Verify newsletter exists and belongs to user
  const newsletter = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, body.newsletterId), eq(newsletters.userId, user.id)),
  });

  if (!newsletter) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Referenced newsletter does not exist',
        timestamp: Date.now(),
      },
      404
    );
  }

  // 2. Resolve sender identity (From Email, From Name, Reply-To)
  const providerResolution = await resolveOwnedProviderKey(db, user.id, body.providerKeyId);
  if (!providerResolution.ok) {
    return providerKeyNotFound(c);
  }
  const providerKey = providerResolution.providerKey;
  if (providerKey && !isSendableProviderKey(providerKey)) {
    return providerKeyNotSendable(c);
  }

  const profile = await db.query.nostrProfiles.findFirst({
    where: eq(nostrProfiles.userId, user.id),
  });

  const builtinFromEmail = resolveBuiltinSenderAddress({
    npub: user.npub,
    pubkey: user.pubkey,
    platformDomain: c.env.PLATFORM_EMAIL_DOMAIN,
  });

  // Only a creator-owned provider may send from a custom address; the platform sender
  // always uses the built-in identity and is charged email delivery credits.
  const isCustomProvider = !!providerKey;
  if (!providerKey && isCustomFromEmail(body.fromEmail, builtinFromEmail)) {
    return customFromRequiresProvider(c);
  }
  const requestedFromEmail = providerKey
    ? (body.fromEmail?.trim() || providerKey.fromEmail || builtinFromEmail)
    : builtinFromEmail;
  const ownedSender = ownedFromEmail(c, requestedFromEmail, user);
  if (!ownedSender.ok) return ownedSender.response;
  const effectiveFromEmail = ownedSender.fromEmail;
  const effectiveFromName = body.fromName?.trim() || providerKey?.fromName || profile?.displayName || profile?.name || 'Newsletter';
  const effectiveReplyTo = body.replyTo?.trim() || providerKey?.replyTo || null;

  const senderVal = validateSenderIdentity({
    fromEmail: effectiveFromEmail,
    fromName: effectiveFromName,
    replyTo: effectiveReplyTo,
  });

  if (!senderVal.valid) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: senderVal.error || 'Invalid sender identity configuration',
        timestamp: Date.now(),
      },
      400
    );
  }

  // 3. Resolve templateId. Only system templates and the creator's own templates are usable.
  const templateVisibleToUser = or(eq(templates.isSystem, true), eq(templates.userId, user.id));
  let templateId = body.templateId;
  if (templateId) {
    const requestedTemplate = await db.query.templates.findFirst({
      where: and(eq(templates.id, templateId), templateVisibleToUser),
    });
    if (!requestedTemplate) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Template not found',
          timestamp: Date.now(),
        },
        404
      );
    }
  } else {
    const existingTemplate = await db.query.templates.findFirst({
      where: templateVisibleToUser,
      orderBy: [desc(templates.isSystem)],
    });
    if (existingTemplate) {
      templateId = existingTemplate.id;
    } else {
      templateId = 'atelier-magazine';
      const now = Math.floor(Date.now() / 1000);
      await db.insert(templates).values({
        id: templateId,
        slug: 'atelier-magazine',
        name: 'Atelier Magazine',
        description: 'Editorial luxury layout with warm ivory paper, literary serif typography, and terracotta accents',
        isSystem: true,
        htmlLayout: '{{CONTENT}}',
        cssStyles: 'body { font-family: sans-serif; }',
        createdAt: now,
        updatedAt: now,
      });
    }
  }

  const scheduledDate = schedule.scheduledDate;
  const subject = body.subject || newsletter.title || body.name;
  const targetHour = schedule.targetHour;

  // 4. Query target subscribed contacts. The audience is counted first, so an oversized one is
  //    rejected without loading its rows.
  const audience = await resolveCampaignAudience(
    db,
    user.id,
    body.includedTagIds?.length ? body.includedTagIds : body.tagIds,
    body.excludedTagIds,
    { maxContacts: MAX_CAMPAIGN_RECIPIENTS }
  );
  if (!audience.ok) {
    return invalidAudience(c, audience.error);
  }
  const targetContacts = audience.contacts;

  if (audience.total === 0) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: audience.tagFilterApplied
          ? 'No contacts match the selected tags'
          : 'No active subscribed contacts found for this campaign selection',
        timestamp: Date.now(),
      },
      400
    );
  }

  if (audience.total > MAX_CAMPAIGN_RECIPIENTS) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `This audience has ${audience.total} recipients; a campaign can target at most ${MAX_CAMPAIGN_RECIPIENTS}. Narrow it with tag filters and send in parts.`,
        timestamp: Date.now(),
      },
      400
    );
  }

  // 5. Charge credits atomically. The debit is guarded in SQL, so concurrent campaign creations
  //    cannot spend the same balance twice.
  const costBreakdown = calculateCampaignTotalCost({
    recipientCount: targetContacts.length,
    isCustomProvider,
  });
  const requiredCredits = costBreakdown.totalCredits;
  const campaignId = crypto.randomUUID();

  const debit = await debitCredits(db, user.id, [
    {
      type: 'platform_service_fee',
      amount: costBreakdown.platformServiceCredits,
      description: `Platform Campaign Dispatch Fee (${body.name})`,
      referenceId: campaignId,
    },
    {
      type: 'email_delivery_fee',
      amount: costBreakdown.emailDeliveryCredits,
      description: `Email Delivery Transmission (${targetContacts.length} recipients)`,
      referenceId: campaignId,
    },
  ]);

  if (!debit.ok) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `Insufficient credits to schedule campaign. Required: ${requiredCredits} (Platform: ${costBreakdown.platformServiceCredits}, Delivery: ${costBreakdown.emailDeliveryCredits}), Available: ${debit.balance}.`,
        timestamp: Date.now(),
      },
      402
    );
  }

  // 6. Group subscribers into timezone buckets
  const timezoneGroups = new Map<string, typeof targetContacts>();
  for (const contact of targetContacts) {
    const tz = contact.timezone || 'UTC';
    if (!timezoneGroups.has(tz)) {
      timezoneGroups.set(tz, []);
    }
    timezoneGroups.get(tz)!.push(contact);
  }

  const now = Math.floor(Date.now() / 1000);

  // 7. Build the campaign, its timezone batches, and its recipients as chunked multi-row inserts.
  const batchRows: Array<typeof campaignBatches.$inferInsert> = [];
  const recipientRows: Array<typeof campaignRecipients.$inferInsert> = [];
  for (const [tz, bucketContacts] of timezoneGroups.entries()) {
    const batchId = crypto.randomUUID();
    batchRows.push({
      id: batchId,
      campaignId,
      timezone: tz,
      targetDispatchTimeUtc: computeBatchDispatchTimeUtc(schedule, tz, now),
      status: 'pending',
      recipientsCount: bucketContacts.length,
      createdAt: now,
    });
    for (const contact of bucketContacts) {
      recipientRows.push({
        id: crypto.randomUUID(),
        campaignId,
        batchId,
        contactId: contact.id,
        email: contact.email,
        status: 'pending',
      });
    }
  }

  const statements: D1BatchStatement[] = [
    db.insert(campaigns).values({
      id: campaignId,
      userId: user.id,
      newsletterId: body.newsletterId,
      templateId,
      providerKeyId: providerKey?.id ?? null,
      deliveryMode: isCustomProvider ? 'custom' : 'platform',
      name: body.name,
      subject,
      fromEmail: senderVal.normalizedFromEmail!,
      fromName: senderVal.normalizedFromName || 'Newsletter',
      replyTo: senderVal.normalizedReplyTo || null,
      targetSendWindowHour: targetHour,
      scheduledDate,
      status: 'scheduled',
      totalRecipients: targetContacts.length,
      sentCount: 0,
      failedCount: 0,
      bouncedCount: 0,
      createdAt: now,
      updatedAt: now,
    }),
    ...chunk(batchRows, rowsPerInsert(campaignBatches)).map((rowsChunk) => db.insert(campaignBatches).values(rowsChunk)),
    ...chunk(recipientRows, rowsPerInsert(campaignRecipients)).map((rowsChunk) =>
      db.insert(campaignRecipients).values(rowsChunk)
    ),
  ];

  try {
    // 8. One D1 batch is one transaction: a failure leaves no partial campaign behind, so the only
    //    cleanup needed is returning the credits charged above.
    await runAtomicBatch(db, statements);
  } catch (error) {
    console.error(`[Campaigns] Campaign ${campaignId} creation failed:`, (error as Error).message);
    await creditCredits(
      db,
      user.id,
      {
        type: 'refund',
        amount: requiredCredits,
        description: `Refund: campaign creation failed (${body.name})`,
        referenceId: campaignId,
      },
      'refund'
    );
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Campaign could not be created. Your credits were refunded.',
        timestamp: Date.now(),
      },
      500
    );
  }

  // An immediate campaign is due now. Dispatch it in background work for this request rather than
  // waiting for the next cron run; a batch this does not finish stays due and the cron picks it up.
  if (schedule.dispatchMode === 'immediate') {
    c.executionCtx.waitUntil(
      dispatchDueCampaignBatches(db, c.env, Math.floor(Date.now() / 1000), campaignId).catch((error: unknown) => {
        console.error(`[Campaigns] Immediate dispatch of campaign ${campaignId} failed:`, error);
      })
    );
  }

  const createdCampaign = await db.query.campaigns.findFirst({
    where: eq(campaigns.id, campaignId),
    with: {
      batches: true,
    },
  });

  return c.json<ApiResponse>({
    success: true,
    data: {
      campaign: createdCampaign,
      estimatedCredits: requiredCredits,
      costBreakdown,
      isCustomProvider,
      totalRecipients: targetContacts.length,
      totalBatches: timezoneGroups.size,
    },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/campaigns/:id/schedule
 * Transitions a draft campaign to scheduled and charges its credits atomically.
 * Cancelled, failed and completed campaigns are final; create a new campaign to resend.
 */
campaignsRouter.post('/:id/schedule', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const now = Math.floor(Date.now() / 1000);

  const campaign = await db.query.campaigns.findFirst({
    where: and(eq(campaigns.id, id), eq(campaigns.userId, user.id)),
  });

  if (!campaign) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Campaign not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  if (campaign.status !== 'draft') {
    return campaignConflict(
      c,
      `Only draft campaigns can be scheduled (this campaign is ${campaign.status}). Create a new campaign to send again.`
    );
  }

  // A custom-delivery campaign is billed without delivery credits, so its key must still exist and
  // send through the creator's own provider.
  const isCustomDelivery = campaign.deliveryMode === 'custom';
  if (isCustomDelivery) {
    if (!campaign.providerKeyId) {
      return providerKeyNotFound(c);
    }
    const pKey = await db.query.providerKeys.findFirst({
      where: and(eq(providerKeys.id, campaign.providerKeyId), eq(providerKeys.userId, user.id)),
    });
    if (!pKey) {
      return providerKeyNotFound(c);
    }
    if (!isSendableProviderKey(pKey)) {
      return providerKeyNotSendable(c);
    }
  }

  const costBreakdown = calculateCampaignTotalCost({
    recipientCount: campaign.totalRecipients,
    isCustomProvider: isCustomDelivery,
  });
  const requiredCredits = costBreakdown.totalCredits;

  const debit = await debitCredits(db, user.id, [
    {
      type: 'platform_service_fee',
      amount: costBreakdown.platformServiceCredits,
      description: `Platform Campaign Dispatch Fee (${campaign.name})`,
      referenceId: campaign.id,
    },
    {
      type: 'email_delivery_fee',
      amount: costBreakdown.emailDeliveryCredits,
      description: `Email Delivery Transmission (${campaign.totalRecipients} recipients)`,
      referenceId: campaign.id,
    },
  ]);

  if (!debit.ok) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `Insufficient credits to schedule campaign. Required: ${requiredCredits} (Platform: ${costBreakdown.platformServiceCredits}, Delivery: ${costBreakdown.emailDeliveryCredits}), Available: ${debit.balance}.`,
        timestamp: Date.now(),
      },
      402
    );
  }

  // The status guard makes the transition happen once; a concurrent request that lost the race
  // gets its charge back.
  const transitioned = await db
    .update(campaigns)
    .set({ status: 'scheduled', updatedAt: now })
    .where(and(eq(campaigns.id, id), eq(campaigns.userId, user.id), eq(campaigns.status, 'draft')))
    .returning({ id: campaigns.id });

  if (transitioned.length === 0) {
    if (requiredCredits > 0) {
      await creditCredits(
        db,
        user.id,
        {
          type: 'refund',
          amount: requiredCredits,
          description: `Refund: campaign was no longer a draft (${campaign.name})`,
          referenceId: campaign.id,
        },
        'refund'
      );
    }
    return campaignConflict(c, 'The campaign changed state while it was being scheduled. Your credits were refunded.');
  }

  return c.json<ApiResponse>({
    success: true,
    message: 'Campaign scheduled successfully',
    data: { chargedCredits: requiredCredits, remainingCredits: debit.newBalance },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/campaigns/:id/cancel
 * Cancels a draft, scheduled, or processing campaign and refunds credits for recipients that were
 * never handed to an email provider.
 */
campaignsRouter.post('/:id/cancel', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const now = Math.floor(Date.now() / 1000);

  const campaign = await db.query.campaigns.findFirst({
    where: and(eq(campaigns.id, id), eq(campaigns.userId, user.id)),
  });

  if (!campaign) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Campaign not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  if (!CANCELLABLE_CAMPAIGN_STATUSES.includes(campaign.status)) {
    return campaignConflict(c, `A ${campaign.status} campaign cannot be cancelled.`);
  }

  const cancelledCampaign = db
    .select({ id: campaigns.id })
    .from(campaigns)
    .where(and(eq(campaigns.id, id), eq(campaigns.status, 'cancelled')));

  // One transaction: the guarded status change, then recipients and batches that have not been
  // sent. The follow-up statements only match once the campaign is cancelled, so a request that
  // lost a race (or found the campaign completed meanwhile) changes nothing. The email consumer
  // re-reads the campaign before sending and skips recipients of cancelled campaigns.
  const [transitioned] = await db.batch([
    db
      .update(campaigns)
      .set({ status: 'cancelled', updatedAt: now })
      .where(
        and(eq(campaigns.id, id), eq(campaigns.userId, user.id), inArray(campaigns.status, CANCELLABLE_CAMPAIGN_STATUSES))
      )
      .returning({ id: campaigns.id }),
    db
      .update(campaignRecipients)
      .set({ status: 'skipped', errorMessage: 'Campaign cancelled' })
      .where(
        and(
          eq(campaignRecipients.campaignId, id),
          inArray(campaignRecipients.status, UNSENT_RECIPIENT_STATUSES),
          inArray(campaignRecipients.campaignId, cancelledCampaign)
        )
      ),
    db
      .update(campaignBatches)
      .set({ status: 'failed' })
      .where(
        and(
          eq(campaignBatches.campaignId, id),
          inArray(campaignBatches.status, OPEN_BATCH_STATUSES),
          inArray(campaignBatches.campaignId, cancelledCampaign)
        )
      ),
  ]);

  if (transitioned.length === 0) {
    return campaignConflict(c, 'The campaign changed state and can no longer be cancelled.');
  }

  // Only the request that performed the transition reaches this point, so the refund runs once.
  const refundCredits = await computeCancellationRefund(db, user.id, id, campaign.deliveryMode === 'custom');
  let remainingCredits: number | undefined;
  if (refundCredits > 0) {
    try {
      remainingCredits = await creditCredits(
        db,
        user.id,
        {
          type: 'refund',
          amount: refundCredits,
          description: `Refund: campaign cancelled (${campaign.name})`,
          referenceId: id,
        },
        'refund'
      );
    } catch (error) {
      console.error(
        `[Campaigns] requestId=${c.get('requestId')} refund of ${refundCredits} credits for cancelled campaign ${id} failed:`,
        (error as Error).message
      );
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'The campaign was cancelled, but the credit refund failed. Please contact support.',
          timestamp: Date.now(),
        },
        500
      );
    }
  }

  return c.json<ApiResponse>({
    success: true,
    message: 'Campaign cancelled successfully',
    data: { refundedCredits: refundCredits, remainingCredits },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/campaigns/:id/test-send
 * Sends an immediate test email of the campaign to the creator's address.
 */
campaignsRouter.post('/:id/test-send', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as { testEmail?: string };

  const testEmail = body.testEmail;
  if (!testEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(testEmail)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Valid test email address is required',
        timestamp: Date.now(),
      },
      400
    );
  }

  const campaign = await db.query.campaigns.findFirst({
    where: and(eq(campaigns.id, id), eq(campaigns.userId, user.id)),
    with: {
      newsletter: true,
    },
  });

  if (!campaign || !campaign.newsletter) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Campaign or newsletter not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  let provider: 'cloudflare_email' | 'resend' | 'mailchimp' = 'cloudflare_email';
  let credentials: Record<string, string> = {};

  // A custom-delivery campaign whose key was deleted must not fall back to the platform sender:
  // its From address was never validated for env.EMAIL.
  const isCustomDelivery = campaign.deliveryMode === 'custom';
  if (isCustomDelivery) {
    if (!campaign.providerKeyId) {
      return providerKeyNotFound(c);
    }
    const pKey = await db.query.providerKeys.findFirst({
      where: and(eq(providerKeys.id, campaign.providerKeyId), eq(providerKeys.userId, user.id)),
    });
    if (!pKey) {
      return providerKeyNotFound(c);
    }
    if (!isSendableProviderKey(pKey)) {
      return providerKeyNotSendable(c);
    }
    try {
      const decryptedJson = await decryptWithAppSecret(pKey.encryptedConfig, c.env.APP_SECRET, c.env.ENVIRONMENT);
      credentials = JSON.parse(decryptedJson);
      provider = pKey.provider;
    } catch (error) {
      console.error(`[Campaigns] Failed to decrypt provider credentials: ${(error as Error).message}`);
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Your email provider credentials could not be read. Please reconnect the provider.',
          timestamp: Date.now(),
        },
        502
      );
    }
  }

  // Daily cap for every test send; platform-sender test sends are charged
  const reservation = await reserveTestSend(db, user.id, !isCustomDelivery, campaign.id);
  if (!reservation.ok) {
    return testSendRejected(c, reservation);
  }

  try {
    const driver = createEmailDriver(provider, {
      cloudflareEmailBinding: c.env.EMAIL,
    });

    const result = await driver.sendBatch(
      {
        fromEmail: campaign.fromEmail,
        fromName: campaign.fromName,
        replyTo: campaign.replyTo || undefined,
        recipients: [{ email: testEmail }],
        subject: `[TEST] ${campaign.subject}`,
        // Test emails go to the creator, not a contact, so the unsubscribe merge tag gets an inert link.
        html: applyUnsubscribeUrl(campaign.newsletter.htmlContent, '#'),
        headers: {
          'X-Nostr-Newsletter-Test': 'true',
        },
      },
      credentials
    );

    if (!result.success) {
      await reservation.refund();
    }

    return c.json<ApiResponse>({
      success: result.success,
      data: result,
      timestamp: Date.now(),
    });
  } catch (error) {
    await reservation.refund();
    console.error(`[Campaigns /test-send] requestId=${c.get('requestId')} failed:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Test email sending failed',
        timestamp: Date.now(),
      },
      500
    );
  }
});
