import { Hono, type Context } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import {
  newsletters,
  campaigns,
  nostrProfiles,
  providerKeys,
  eq,
  desc,
  and,
  or,
  like,
  count,
} from '@nostr-newsletter/db';
import {
  synthesizeNewsletter,
  calculateAiGenerationCost,
  processNostrAuthorEvents,
  createEmailDriver,
  isSendableProviderKey,
  isValidEmailAddress,
  resolveBuiltinSenderAddress,
  evaluatePlatformSender,
  getAuthorDisplayName,
  type GeminiModelName,
  type NostrWebClientProvider,
  resolveFilterFlags,
  resolveAuthorZapReceiptSigner,
  SynthesizeRequestSchema,
  prepareSynthesisEvents,
  UNSUBSCRIBE_URL_PLACEHOLDER,
  applyUnsubscribeUrl,
  buildUnsubscribeUrl,
  signUnsubscribeToken,
} from '@nostr-newsletter/core';
import {
  compileNewsletter,
  formatLocalizedDate,
  sanitizeEmailDocument,
  hasUnsubscribePlaceholder,
  TEMPLATES,
  type TemplateSlug,
} from '@nostr-newsletter/templates';
import { handleNostrPublish } from './newsletters-nostr';
import { decryptWithAppSecret, getAppSecret } from '../middleware/encryption';
import { debitCredits, creditCredits } from '../billing/ledger';
import { reserveTestSend, testSendRejected } from '../billing/test-send';
import { resolveOpenAiCompatibleProvider } from './ai-provider';
import { enqueueWebhookEvent } from '../webhooks/dispatcher';
import type { Bindings, Variables, ApiResponse } from '../types';

export const newslettersRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

newslettersRouter.use('*', nip98AuthMiddleware);

/**
 * GET /api/newsletters
 * Lists creator's newsletters with pagination, search, and status filtering.
 */
newslettersRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const page = Math.max(1, parseInt(c.req.query('page') || '1', 10));
  const limit = Math.min(50, Math.max(1, parseInt(c.req.query('limit') || '20', 10)));
  const offset = (page - 1) * limit;
  const statusFilter = c.req.query('status');
  const searchQuery = c.req.query('search')?.trim();

  const conditions = [eq(newsletters.userId, user.id)];
  if (statusFilter && ['draft', 'synthesizing', 'ready', 'archived'].includes(statusFilter)) {
    conditions.push(eq(newsletters.status, statusFilter as any));
  }
  if (searchQuery) {
    const searchPattern = `%${searchQuery}%`;
    conditions.push(
      or(
        like(newsletters.title, searchPattern),
        like(newsletters.subtitle, searchPattern)
      )!
    );
  }

  const [totalResult, items] = await Promise.all([
    db
      .select({ count: count() })
      .from(newsletters)
      .where(and(...conditions)),
    db.query.newsletters.findMany({
      where: and(...conditions),
      orderBy: [desc(newsletters.createdAt)],
      limit,
      offset,
    }),
  ]);

  const total = totalResult[0]?.count ?? items.length;

  return c.json<ApiResponse>({
    success: true,
    data: {
      items,
      page,
      limit,
      total,
    },
    timestamp: Date.now(),
  });
});

/**
 * GET /api/newsletters/:id
 * Retrieves a single newsletter by ID.
 */
newslettersRouter.get('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const newsletter = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, id), eq(newsletters.userId, user.id)),
  });

  if (!newsletter) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  return c.json<ApiResponse>({
    success: true,
    data: newsletter,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/newsletters/synthesize
 * Runs AI synthesis via Gemini API and generates a draft newsletter.
 */
newslettersRouter.post('/synthesize', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const apiKey = c.env.GEMINI_API_KEY;
  const ownProvider = await resolveOpenAiCompatibleProvider(db, user.id, c.env);

  if (!ownProvider && !apiKey) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Gemini API key is not configured on the server',
        timestamp: Date.now(),
      },
      500
    );
  }

  const rawBody: unknown = await c.req.json().catch(() => ({}));
  const bodyInput = rawBody && typeof rawBody === 'object' ? rawBody : {};

  if ('authorActivity' in bodyInput) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'authorActivity is no longer accepted. Send signed Nostr events in rawEvents instead.',
        timestamp: Date.now(),
      },
      400
    );
  }

  const parsedBody = SynthesizeRequestSchema.safeParse(bodyInput);
  if (!parsedBody.success) {
    const issue = parsedBody.error.issues[0];
    const path = issue?.path.length ? issue.path.join('.') : 'body';
    return c.json<ApiResponse>(
      {
        success: false,
        error: `Invalid synthesis request (${path}): ${issue?.message ?? 'invalid input'}`,
        timestamp: Date.now(),
      },
      400
    );
  }
  const body = parsedBody.data;

  if (!Object.prototype.hasOwnProperty.call(TEMPLATES, body.templateSlug)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `Unknown templateSlug "${body.templateSlug}"`,
        timestamp: Date.now(),
      },
      400
    );
  }

  const preparedEvents = prepareSynthesisEvents(user.pubkey, body.rawEvents);
  if (!preparedEvents.ok) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: preparedEvents.error,
        timestamp: Date.now(),
      },
      400
    );
  }

  const modelTier: GeminiModelName = body.modelTier;
  const targetLanguage = body.targetLanguage;
  const linkProvider: NostrWebClientProvider = body.linkProvider;
  const templateSlug = body.templateSlug as TemplateSlug;

  // 1. Charge before calling Gemini. The debit is atomic, so concurrent requests cannot spend the
  //    same credits twice; it is refunded below if synthesis fails. Runs on the creator's own AI
  //    endpoint (BYOK) are not charged, because the creator pays that provider directly.
  const creditCost = ownProvider ? 0 : calculateAiGenerationCost(modelTier);
  const newsletterId = crypto.randomUUID();
  let remainingCredits: number | null = null;
  if (!ownProvider) {
    const debit = await debitCredits(db, user.id, [
      {
        type: 'ai_generation_fee',
        amount: creditCost,
        description: `AI Newsletter Synthesis (${modelTier}, ${targetLanguage})`,
        referenceId: newsletterId,
      },
    ]);

    if (!debit.ok) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: `Insufficient credits. Required: ${creditCost}, Available: ${debit.balance}. Please top up your balance.`,
          timestamp: Date.now(),
        },
        402
      );
    }
    remainingCredits = debit.newBalance;
  }

  try {
    // 2. Build author activity from the verified events with content filters
    const filterFlags = resolveFilterFlags(body);
    const zapReceiptSignerPubkey = await resolveAuthorZapReceiptSigner(user.pubkey, preparedEvents.events);
    const activity = processNostrAuthorEvents(user.pubkey, preparedEvents.events, {
      ...filterFlags,
      zapReceiptSignerPubkey,
    });

    // 3. Synthesize structured newsletter JSON with Gemini
    const synthesis = await synthesizeNewsletter(activity, {
      apiKey,
      openAiCompatible: ownProvider ?? undefined,
      modelName: modelTier,
      targetLanguage,
      linkProvider,
      customInstructions: body.customInstructions,
      tone: 'conversational',
    });

    // 4. Retrieve creator profile for email footer & header
    const profile = await db.query.nostrProfiles.findFirst({
      where: eq(nostrProfiles.userId, user.id),
    });

    const now = Math.floor(Date.now() / 1000);
    const editionNumber = body.editionNumber || 1;

    // 5. Compile responsive inlined HTML
    const issueTimestamp = now * 1000;
    const compiled = compileNewsletter(templateSlug, {
      creatorName: getAuthorDisplayName(profile, user.npub),
      creatorAvatar: profile?.picture || undefined,
      creatorNpub: user.npub,
      creatorNip05: profile?.nip05 || undefined,
      lightningAddress: profile?.lud16 || undefined,
      editionNumber,
      issueDate: issueTimestamp,
      dateFormatted: formatLocalizedDate(issueTimestamp, targetLanguage),
      language: targetLanguage,
      issueTitle: synthesis.content.issueTitle,
      issueSubtitle: synthesis.content.issueSubtitle,
      content: synthesis.content,
      unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
      currentYear: new Date().getFullYear(),
    });

    // 6. Save draft newsletter to database
    const newNewsletter = {
      id: newsletterId,
      userId: user.id,
      title: synthesis.content.issueTitle,
      subtitle: synthesis.content.issueSubtitle || null,
      editionNumber,
      targetLanguage,
      modelTier,
      sourcePubkeys: JSON.stringify([user.pubkey]),
      sourceDateRangeStart: body.sourceDateRangeStart || now - 7 * 86400,
      sourceDateRangeEnd: body.sourceDateRangeEnd || now,
      extractedItemsCount:
        (activity.notes?.length || 0) +
        (activity.articles?.length || 0) +
        (activity.videos?.length || 0),
      structuredContent: JSON.stringify(synthesis.content),
      htmlContent: compiled.html,
      status: 'ready' as const,
      createdAt: now,
      updatedAt: now,
    };

    await db.insert(newsletters).values(newNewsletter);

    // Re-fetch the canonical persisted record so the client always receives the
    // exact DB state (with all defaults applied). Also surfaces any silent insert
    // failures that would otherwise return success with stale in-memory data.
    const savedNewsletter = await db.query.newsletters.findFirst({
      where: eq(newsletters.id, newsletterId),
    });
    if (!savedNewsletter) {
      throw new Error('Newsletter was not persisted to the database after synthesis.');
    }

    await enqueueWebhookEvent(
      db,
      c.env,
      user.id,
      'newsletter.generated',
      {
        newsletterId: savedNewsletter.id,
        title: savedNewsletter.title,
        subtitle: savedNewsletter.subtitle,
        editionNumber: savedNewsletter.editionNumber,
        targetLanguage: savedNewsletter.targetLanguage,
        modelTier: savedNewsletter.modelTier,
      },
      now
    );

    return c.json<ApiResponse>({
      success: true,
      data: {
        newsletter: savedNewsletter,
        creditCost,
        remainingCredits,
        tokensUsed: synthesis.tokensUsed,
      },
      timestamp: Date.now(),
    });
  } catch (error) {
    const raw = (error as Error).message ?? String(error);

    if (!ownProvider) {
      try {
        await creditCredits(
          db,
          user.id,
          {
            type: 'refund',
            amount: creditCost,
            description: `Refund: AI Newsletter Synthesis failed (${modelTier})`,
            referenceId: newsletterId,
          },
          'refund'
        );
      } catch (refundError) {
        console.error(
          `[synthesize] Refund of ${creditCost} credits for user ${user.id} failed:`,
          (refundError as Error).message
        );
      }
    }

    // Translate provider API errors into human-friendly messages
    let friendlyMessage = 'Newsletter synthesis failed. Please try again.';
    if (ownProvider) {
      friendlyMessage =
        'Your AI provider could not generate the edition. Check its base URL, API key and model in Settings, then try again.';
    } else if (raw.includes('503') || raw.includes('UNAVAILABLE') || raw.includes('high demand')) {
      friendlyMessage =
        `The ${modelTier} model is currently overloaded. ` +
        `Try again in a few minutes or switch to a different model (e.g. Gemini 3.7 Flash or 3.5 Flash-Lite).`;
    } else if (raw.includes('429') || raw.includes('RESOURCE_EXHAUSTED') || raw.includes('quota')) {
      friendlyMessage =
        'You have hit the Gemini API rate limit. Wait a moment and try again, or switch to a lighter model.';
    } else if (raw.includes('404') || raw.includes('NOT_FOUND') || raw.includes('no longer available')) {
      friendlyMessage =
        `The selected model (${modelTier}) is no longer available. Please choose a different model from the selector.`;
    } else if (raw.includes('400') || raw.includes('INVALID_ARGUMENT')) {
      friendlyMessage =
        'The synthesis request was malformed. This is likely a prompt or content issue — try reducing the time window or adding custom instructions.';
    } else if (raw.includes('401') || raw.includes('403') || raw.includes('API_KEY') || raw.includes('permission')) {
      friendlyMessage =
        'The Gemini API key is invalid or does not have permission to use this model. Contact your administrator.';
    } else if (raw.includes('500') || raw.includes('INTERNAL')) {
      friendlyMessage = 'The Gemini API encountered an internal error. Please try again in a minute.';
    } else if (raw.includes('schema validation')) {
      friendlyMessage =
        'The AI returned content that did not match the expected format. Try again — this is usually transient.';
    }

    console.error(`[synthesize] model=${modelTier} error:`, raw);

    return c.json<ApiResponse>(
      {
        success: false,
        error: friendlyMessage,
        timestamp: Date.now(),
      },
      500
    );
  }
});

/**
 * PUT /api/newsletters/:id
 * Updates newsletter draft title, content, or status.
 */
newslettersRouter.put('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    title?: string;
    subtitle?: string;
    structuredContent?: any;
    htmlContent?: string;
    status?: 'draft' | 'synthesizing' | 'ready' | 'archived';
  };
  const now = Math.floor(Date.now() / 1000);

  const existing = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, id), eq(newsletters.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  const updates: Partial<typeof existing> = {
    updatedAt: now,
  };

  if (body.title) updates.title = body.title;
  if (body.subtitle !== undefined) updates.subtitle = body.subtitle;
  if (body.structuredContent) {
    updates.structuredContent =
      typeof body.structuredContent === 'string'
        ? body.structuredContent
        : JSON.stringify(body.structuredContent);
  }
  if (body.htmlContent !== undefined && body.htmlContent !== null && body.htmlContent !== '') {
    if (typeof body.htmlContent !== 'string') {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'htmlContent must be a string',
          timestamp: Date.now(),
        },
        400
      );
    }
    // User-edited HTML is sanitized before storage; every send must keep a working unsubscribe link.
    const sanitizedHtml = sanitizeEmailDocument(body.htmlContent);
    if (!hasUnsubscribePlaceholder(sanitizedHtml)) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: `The newsletter must keep its unsubscribe link (${UNSUBSCRIBE_URL_PLACEHOLDER}).`,
          timestamp: Date.now(),
        },
        400
      );
    }
    updates.htmlContent = sanitizedHtml;
  }
  if (body.status && ['draft', 'synthesizing', 'ready', 'archived'].includes(body.status)) {
    updates.status = body.status;
  }

  await db.update(newsletters).set(updates).where(eq(newsletters.id, id));

  const updated = await db.query.newsletters.findFirst({
    where: eq(newsletters.id, id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: updated,
    timestamp: Date.now(),
  });
});

/**
 * DELETE /api/newsletters/:id
 * Deletes a draft newsletter.
 */
newslettersRouter.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, id), eq(newsletters.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  // Check if any campaigns reference this newsletter
  const linkedCampaign = await db.query.campaigns.findFirst({
    where: eq(campaigns.newsletterId, id),
  });

  if (linkedCampaign) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: `Cannot delete newsletter because it is linked to campaign "${linkedCampaign.name}". Please delete or reassign the campaign first.`,
        timestamp: Date.now(),
      },
      409
    );
  }

  await db.delete(newsletters).where(eq(newsletters.id, id));

  return c.json<ApiResponse>({
    success: true,
    data: { id },
    message: 'Newsletter deleted successfully',
    timestamp: Date.now(),
  });
});

/**
 * POST /api/newsletters/:id/render
 * POST /api/newsletters/:id/compile
 * Re-renders a newsletter with a specified template slug.
 */
const handleNewsletterRender = async (c: Context<{ Bindings: Bindings; Variables: Variables }>) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  if (!id) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter ID is required',
        timestamp: Date.now(),
      },
      400
    );
  }
  const body = ((await c.req.json().catch(() => ({}))) || {}) as { templateSlug?: TemplateSlug };

  const templateSlug: TemplateSlug = body.templateSlug || 'atelier-magazine';

  const newsletter = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, id), eq(newsletters.userId, user.id)),
  });

  if (!newsletter) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  const profile = await db.query.nostrProfiles.findFirst({
    where: eq(nostrProfiles.userId, user.id),
  });

  let structuredContent;
  try {
    structuredContent = JSON.parse(newsletter.structuredContent);
  } catch {
    structuredContent = undefined;
  }

  const issueTimestamp = newsletter.createdAt * 1000;
  const compiled = compileNewsletter(templateSlug, {
    creatorName: getAuthorDisplayName(profile, user.npub),
    creatorAvatar: profile?.picture || undefined,
    creatorNpub: user.npub,
    creatorNip05: profile?.nip05 || undefined,
    lightningAddress: profile?.lud16 || undefined,
    editionNumber: newsletter.editionNumber,
    issueDate: issueTimestamp,
    dateFormatted: formatLocalizedDate(issueTimestamp, newsletter.targetLanguage),
    language: newsletter.targetLanguage,
    issueTitle: newsletter.title,
    issueSubtitle: newsletter.subtitle || undefined,
    content: structuredContent,
    rawHtmlContent: !structuredContent ? newsletter.htmlContent : undefined,
    unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
    currentYear: new Date().getFullYear(),
  });

  return c.json<ApiResponse>({
    success: true,
    data: {
      compiledHtml: compiled.html,
      compiledText: compiled.text,
      ...compiled,
    },
    timestamp: Date.now(),
  });
};

newslettersRouter.post('/:id/render', handleNewsletterRender);
newslettersRouter.post('/:id/compile', handleNewsletterRender);
newslettersRouter.post('/:id/nostr-publish', handleNostrPublish);

/**
 * POST /api/newsletters/:id/test-send
 * Dispatches a single test email of the specified newsletter to a recipient address.
 */
newslettersRouter.post('/:id/test-send', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');
  if (!id) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter ID is required',
        timestamp: Date.now(),
      },
      400
    );
  }
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    recipientEmail?: string;
  };

  const recipientEmail = body.recipientEmail?.trim();
  if (!recipientEmail || !isValidEmailAddress(recipientEmail)) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'A valid recipient email address is required for test send',
        timestamp: Date.now(),
      },
      400
    );
  }

  // 1. Fetch newsletter and verify ownership
  const newsletter = await db.query.newsletters.findFirst({
    where: and(eq(newsletters.id, id), eq(newsletters.userId, user.id)),
  });

  if (!newsletter) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Newsletter not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  // 2. Retrieve creator profile for fallback sender name
  const profile = await db.query.nostrProfiles.findFirst({
    where: eq(nostrProfiles.userId, user.id),
  });

  // 3. Resolve user's email provider integration & sender credentials
  let provider: 'cloudflare_email' | 'resend' | 'mailchimp' = 'cloudflare_email';
  let credentials: Record<string, string> = {};
  let fromEmail = resolveBuiltinSenderAddress({
    npub: user.npub,
    pubkey: user.pubkey,
    platformDomain: c.env.PLATFORM_EMAIL_DOMAIN,
  });
  let fromName = profile?.displayName || profile?.name || 'Nostr Newsletter';
  let replyTo: string | undefined = undefined;

  const defaultKey = await db.query.providerKeys.findFirst({
    where: and(eq(providerKeys.userId, user.id), eq(providerKeys.isDefault, true)),
  });
  const fallbackKey = !defaultKey
    ? await db.query.providerKeys.findFirst({
        where: eq(providerKeys.userId, user.id),
      })
    : null;
  const pKey = defaultKey || fallbackKey;

  if (pKey) {
    // An unverified key (or a legacy `cloudflare_email`/`custom` row) never sends, and never falls
    // back to the platform sender either: test sends through a creator's key are not charged.
    if (!isSendableProviderKey(pKey)) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: 'Your email provider is not verified. Verify it (or reconnect it) before sending with it.',
          timestamp: Date.now(),
        },
        400
      );
    }
    try {
      const decryptedJson = await decryptWithAppSecret(pKey.encryptedConfig, c.env.APP_SECRET, c.env.ENVIRONMENT);
      credentials = JSON.parse(decryptedJson);
      provider = pKey.provider;
      if (pKey.fromEmail) fromEmail = pKey.fromEmail;
      if (pKey.fromName) fromName = pKey.fromName;
      if (pKey.replyTo) replyTo = pKey.replyTo;
    } catch (err) {
      // Never fall back to the platform sender when the creator's own provider is configured.
      console.error(`[TestSend] Failed to decrypt provider credentials: ${(err as Error).message}`);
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

  const platformSender = evaluatePlatformSender(fromEmail, {
    npub: user.npub,
    pubkey: user.pubkey,
    platformDomain: c.env.PLATFORM_EMAIL_DOMAIN,
  });
  if (!platformSender.allowed || !platformSender.normalizedFromEmail) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: platformSender.error || 'Platform sender address does not belong to this account',
        timestamp: Date.now(),
      },
      400
    );
  }
  fromEmail = platformSender.normalizedFromEmail;

  // 3b. Daily cap for every test send; platform-sender test sends are charged
  const reservation = await reserveTestSend(db, user.id, !pKey, newsletter.id);
  if (!reservation.ok) {
    return testSendRejected(c, reservation);
  }

  // 5. Prepare test payload with a preview unsubscribe link (signed for a non-existent contact)
  const testUnsubUrl = c.env.PUBLIC_BASE_URL
    ? buildUnsubscribeUrl(
        c.env.PUBLIC_BASE_URL,
        'test-preview',
        null,
        await signUnsubscribeToken('test-preview', null, getAppSecret(c.env.APP_SECRET, c.env.ENVIRONMENT))
      )
    : '#';
  const personalizedHtml = applyUnsubscribeUrl(newsletter.htmlContent || '', testUnsubUrl).replace(
    /\{\{RECIPIENT_ID\}\}/g,
    'test-preview'
  );

  const subject = `[TEST] ${newsletter.title}`;
  const plainText = personalizedHtml
    .replace(/<style[^>]*>[\s\S]*?<\/style>/gi, '')
    .replace(/<script[^>]*>[\s\S]*?<\/script>/gi, '')
    .replace(/<[^>]+>/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  try {
    // 4. Instantiate the email driver inside the try, so a failure refunds the test-send reservation
    const driver = createEmailDriver(provider, {
      cloudflareEmailBinding: c.env.EMAIL,
    });
    const sendResult = await driver.sendBatch(
      {
        fromEmail,
        fromName,
        replyTo: replyTo || undefined,
        subject,
        html: personalizedHtml,
        text: plainText || undefined,
        recipients: [
          {
            email: recipientEmail,
            name: 'Test Recipient',
            unsubscribeUrl: testUnsubUrl !== '#' ? testUnsubUrl : undefined,
          },
        ],
        headers: {
          'X-Test-Email': 'true',
          ...(testUnsubUrl !== '#' ? { 'List-Unsubscribe': `<${testUnsubUrl}>` } : {}),
        },
      },
      credentials
    );

    if (sendResult.success) {
      return c.json<ApiResponse>({
        success: true,
        data: {
          message: `Test email sent successfully to ${recipientEmail}`,
          recipient: recipientEmail,
          provider: sendResult.provider,
          messageId: sendResult.messageId,
        },
        timestamp: Date.now(),
      });
    } else {
      await reservation.refund();
      const errorMsg = sendResult.errors?.[0]?.error || 'Failed to dispatch test email';
      return c.json<ApiResponse>(
        {
          success: false,
          error: `Test send failed: ${errorMsg}`,
          timestamp: Date.now(),
        },
        400
      );
    }
  } catch (error) {
    await reservation.refund();
    console.error(`[TestSend] requestId=${c.get('requestId')} error sending email:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Test send failed',
        timestamp: Date.now(),
      },
      500
    );
  }
});

