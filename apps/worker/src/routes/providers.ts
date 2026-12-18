import { Hono, type Context } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import { providerKeys, campaigns, eq, and, inArray, notExists } from '@nostr-newsletter/db';
import { encryptWithAppSecret, decryptWithAppSecret } from '../middleware/encryption';
import {
  createEmailDriver,
  isUserEmailProvider,
  validateSenderIdentity,
  USER_EMAIL_PROVIDERS,
} from '@nostr-newsletter/core';
import type { Bindings, Variables, ApiResponse } from '../types';

export const providersRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

/** Campaigns in these states still send (or will send) through the provider key they reference. */
const ACTIVE_CAMPAIGN_STATUSES: Array<'draft' | 'scheduled' | 'processing'> = ['draft', 'scheduled', 'processing'];

function unsupportedProvider(c: Context<{ Bindings: Bindings; Variables: Variables }>) {
  return c.json<ApiResponse>(
    {
      success: false,
      error: `Unsupported email provider. Supported providers: ${USER_EMAIL_PROVIDERS.join(', ')}`,
      timestamp: Date.now(),
    },
    400
  );
}

providersRouter.use('*', nip98AuthMiddleware);

/**
 * GET /api/providers
 * Returns configured email provider integrations (secrets redacted).
 */
providersRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const items = await db.query.providerKeys.findMany({
    where: eq(providerKeys.userId, user.id),
  });

  const sanitized = items.map((k) => ({
    id: k.id,
    provider: k.provider,
    fromEmail: k.fromEmail,
    fromName: k.fromName,
    replyTo: k.replyTo,
    isDefault: k.isDefault,
    verified: k.verified,
    createdAt: k.createdAt,
    updatedAt: k.updatedAt,
  }));

  return c.json<ApiResponse>({
    success: true,
    data: sanitized,
    timestamp: Date.now(),
  });
});

/**
 * POST /api/providers
 * Configures and encrypts an ESP integration (Resend, Mailchimp, Cloudflare Email)
 * along with default sender identity (From Name, From Email, Reply-To).
 */
providersRouter.post('/', async (c) => {
  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    provider?: unknown;
    config?: Record<string, any>;
    fromEmail?: string;
    fromName?: string;
    replyTo?: string;
    isDefault?: boolean;
  };

  if (!body.provider || !body.config) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Missing required parameters: provider, config',
        timestamp: Date.now(),
      },
      400
    );
  }

  // Only external providers that use the creator's own credentials may be stored. The platform
  // binding (`cloudflare_email`) is reserved for the built-in sender, which is billed for delivery.
  if (!isUserEmailProvider(body.provider)) {
    return unsupportedProvider(c);
  }
  const provider = body.provider;

  // Validate sender identity if provided
  let normalizedFromEmail: string | null = null;
  let normalizedFromName: string | null = null;
  let normalizedReplyTo: string | null = null;

  if (body.fromEmail) {
    const val = validateSenderIdentity({
      fromEmail: body.fromEmail,
      fromName: body.fromName,
      replyTo: body.replyTo,
    });
    if (!val.valid) {
      return c.json<ApiResponse>(
        {
          success: false,
          error: val.error || 'Invalid sender identity configuration',
          timestamp: Date.now(),
        },
        400
      );
    }
    normalizedFromEmail = val.normalizedFromEmail ?? null;
    normalizedFromName = val.normalizedFromName ?? null;
    normalizedReplyTo = val.normalizedReplyTo ?? null;
  }

  const user = c.get('user')!;
  const db = c.get('db');
  const rawConfigJson = JSON.stringify(body.config);
  const encrypted = await encryptWithAppSecret(rawConfigJson, c.env.APP_SECRET, c.env.ENVIRONMENT);
  const now = Math.floor(Date.now() / 1000);

  if (body.isDefault) {
    await db
      .update(providerKeys)
      .set({ isDefault: false, updatedAt: now })
      .where(eq(providerKeys.userId, user.id));
  }

  const id = crypto.randomUUID();
  const newProviderKey = {
    id,
    userId: user.id,
    provider,
    fromEmail: normalizedFromEmail,
    fromName: normalizedFromName,
    replyTo: normalizedReplyTo,
    encryptedConfig: encrypted.encryptedPayload,
    iv: encrypted.iv,
    authTag: encrypted.authTag,
    isDefault: body.isDefault ?? false,
    verified: false,
    createdAt: now,
    updatedAt: now,
  };

  await db.insert(providerKeys).values(newProviderKey);

  return c.json<ApiResponse>({
    success: true,
    data: {
      id,
      provider,
      fromEmail: normalizedFromEmail,
      fromName: normalizedFromName,
      replyTo: normalizedReplyTo,
      isDefault: newProviderKey.isDefault,
      verified: false,
    },
    timestamp: Date.now(),
  });
});

/**
 * PUT /api/providers/:id
 * Updates sender configuration or default status for a provider key.
 */
providersRouter.put('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.providerKeys.findFirst({
    where: and(eq(providerKeys.id, id), eq(providerKeys.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Provider key not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  const body = ((await c.req.json().catch(() => ({}))) || {}) as {
    provider?: unknown;
    fromEmail?: string;
    fromName?: string;
    replyTo?: string;
    isDefault?: boolean;
    config?: Record<string, any>;
  };

  // Keys stored before the allow-list existed cannot be revived; the creator must reconnect.
  if (!isUserEmailProvider(existing.provider) || (body.provider !== undefined && body.provider !== existing.provider)) {
    return unsupportedProvider(c);
  }

  const now = Math.floor(Date.now() / 1000);
  const updateData: Partial<typeof providerKeys.$inferInsert> = {
    updatedAt: now,
  };

  if (body.fromEmail !== undefined) {
    if (body.fromEmail) {
      const val = validateSenderIdentity({
        fromEmail: body.fromEmail,
        fromName: body.fromName !== undefined ? body.fromName : existing.fromName || undefined,
        replyTo: body.replyTo !== undefined ? body.replyTo : existing.replyTo || undefined,
      });
      if (!val.valid) {
        return c.json<ApiResponse>(
          {
            success: false,
            error: val.error || 'Invalid sender identity configuration',
            timestamp: Date.now(),
          },
          400
        );
      }
      updateData.fromEmail = val.normalizedFromEmail ?? null;
      if (body.fromName !== undefined) updateData.fromName = val.normalizedFromName ?? null;
      if (body.replyTo !== undefined) updateData.replyTo = val.normalizedReplyTo ?? null;
    } else {
      updateData.fromEmail = null;
      if (body.fromName !== undefined) updateData.fromName = body.fromName?.trim() || null;
      if (body.replyTo !== undefined) updateData.replyTo = body.replyTo?.trim() || null;
    }
  } else {
    if (body.fromName !== undefined) updateData.fromName = body.fromName?.trim() || null;
    if (body.replyTo !== undefined) updateData.replyTo = body.replyTo?.trim() || null;
  }

  if (body.config) {
    const rawConfigJson = JSON.stringify(body.config);
    const encrypted = await encryptWithAppSecret(rawConfigJson, c.env.APP_SECRET, c.env.ENVIRONMENT);
    updateData.encryptedConfig = encrypted.encryptedPayload;
    updateData.iv = encrypted.iv;
    updateData.authTag = encrypted.authTag;
    updateData.verified = false;
  }

  // Verification covers the From address (its domain is checked against the provider), so a new
  // address needs a fresh verification before anything is sent from it.
  if (updateData.fromEmail !== undefined && updateData.fromEmail !== existing.fromEmail) {
    updateData.verified = false;
  }

  if (body.isDefault) {
    await db
      .update(providerKeys)
      .set({ isDefault: false, updatedAt: now })
      .where(eq(providerKeys.userId, user.id));
    updateData.isDefault = true;
  } else if (body.isDefault === false) {
    updateData.isDefault = false;
  }

  await db.update(providerKeys).set(updateData).where(eq(providerKeys.id, id));

  const updated = await db.query.providerKeys.findFirst({
    where: eq(providerKeys.id, id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: {
      id: updated!.id,
      provider: updated!.provider,
      fromEmail: updated!.fromEmail,
      fromName: updated!.fromName,
      replyTo: updated!.replyTo,
      isDefault: updated!.isDefault,
      verified: updated!.verified,
      updatedAt: updated!.updatedAt,
    },
    timestamp: Date.now(),
  });
});

/**
 * POST /api/providers/:id/verify
 * Tests credentials against the provider driver to confirm validity.
 */
providersRouter.post('/:id/verify', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const pKey = await db.query.providerKeys.findFirst({
    where: and(eq(providerKeys.id, id), eq(providerKeys.userId, user.id)),
  });

  if (!pKey) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Provider key not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  if (!isUserEmailProvider(pKey.provider)) {
    return unsupportedProvider(c);
  }

  try {
    const decryptedJson = await decryptWithAppSecret(pKey.encryptedConfig, c.env.APP_SECRET, c.env.ENVIRONMENT);
    const credentials: Record<string, string> = JSON.parse(decryptedJson);

    const verificationConfig: Record<string, string> = {
      ...credentials,
      ...(pKey.fromEmail ? { fromEmail: pKey.fromEmail } : {}),
      ...(pKey.fromEmail && pKey.fromEmail.includes('@') ? { verifiedDomain: pKey.fromEmail.split('@')[1] } : {}),
    };

    const driver = createEmailDriver(pKey.provider, {
      cloudflareEmailBinding: c.env.EMAIL,
    });

    const driverResult = await driver.verifyCredentials(verificationConfig);
    const isVerified = typeof driverResult === 'boolean' ? driverResult : driverResult.verified;
    // The driver message can echo the provider's raw API response; log it, don't return it.
    if (typeof driverResult === 'object' && driverResult.message) {
      console.warn(`[Providers /verify] requestId=${c.get('requestId')} driver message: ${driverResult.message}`);
    }
    const message = isVerified ? 'Provider verified successfully' : 'Provider verification failed';
    const now = Math.floor(Date.now() / 1000);

    await db
      .update(providerKeys)
      .set({ verified: isVerified, updatedAt: now })
      .where(eq(providerKeys.id, id));

    return c.json<ApiResponse>({
      success: isVerified,
      data: {
        id,
        verified: isVerified,
        message,
      },
      error: isVerified ? undefined : message,
      timestamp: Date.now(),
    });
  } catch (error) {
    console.error(`[Providers /verify] requestId=${c.get('requestId')} failed:`, error);
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Verification error',
        timestamp: Date.now(),
      },
      500
    );
  }
});

/**
 * DELETE /api/providers/:id
 * Removes a provider key configuration.
 */
providersRouter.delete('/:id', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');
  const id = c.req.param('id');

  const existing = await db.query.providerKeys.findFirst({
    where: and(eq(providerKeys.id, id), eq(providerKeys.userId, user.id)),
  });

  if (!existing) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'Provider key not found',
        timestamp: Date.now(),
      },
      404
    );
  }

  // A campaign keeps its provider key id, and the key's removal would null it (ON DELETE SET NULL),
  // so a campaign billed as custom would fall back to the platform sender without paying delivery.
  // The guard sits in the DELETE itself so a campaign created meanwhile cannot slip past it.
  const deleted = await db
    .delete(providerKeys)
    .where(
      and(
        eq(providerKeys.id, id),
        eq(providerKeys.userId, user.id),
        notExists(
          db
            .select({ id: campaigns.id })
            .from(campaigns)
            .where(and(eq(campaigns.providerKeyId, id), inArray(campaigns.status, ACTIVE_CAMPAIGN_STATUSES)))
        )
      )
    )
    .returning({ id: providerKeys.id });

  if (deleted.length === 0) {
    return c.json<ApiResponse>(
      {
        success: false,
        error: 'This provider is used by a campaign that has not finished sending. Cancel the campaign first.',
        timestamp: Date.now(),
      },
      409
    );
  }

  return c.json<ApiResponse>({
    success: true,
    message: 'Provider key deleted successfully',
    timestamp: Date.now(),
  });
});
