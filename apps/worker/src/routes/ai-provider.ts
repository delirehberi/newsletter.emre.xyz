import { Hono } from 'hono';
import { nip98AuthMiddleware } from '../middleware/auth';
import { aiProviderConfigs, eq } from '@nostr-newsletter/db';
import type { Database, AiProviderConfig } from '@nostr-newsletter/db';
import { normalizeAiBaseUrl, MAX_AI_MODEL_LENGTH, type OpenAiCompatibleProvider } from '@nostr-newsletter/core';
import { encryptWithAppSecret, decryptWithAppSecret } from '../middleware/encryption';
import type { Bindings, Variables, ApiResponse } from '../types';

export const aiProviderRouter = new Hono<{ Bindings: Bindings; Variables: Variables }>();

/** Longest API key accepted; provider keys are well below this. */
const MAX_AI_API_KEY_LENGTH = 512;
/** Model identifiers such as `gpt-4o-mini`, `meta-llama/llama-3.1-70b`, `qwen2.5:14b`. */
const AI_MODEL_PATTERN = /^[A-Za-z0-9._:/-]+$/;

type AiProviderInput = { baseUrl: string; model: string; apiKey: string | undefined };
type ParsedAiProviderInput = { ok: true; value: AiProviderInput } | { ok: false; error: string };

function badRequest(error: string) {
  return { success: false as const, error, timestamp: Date.now() };
}

/**
 * Validates the PUT body. `apiKey` is optional so the stored key can be kept when only the
 * endpoint or model changes; a non-empty value replaces it.
 */
export function parseAiProviderInput(raw: unknown): ParsedAiProviderInput {
  if (!raw || typeof raw !== 'object') {
    return { ok: false, error: 'Request body must be a JSON object with baseUrl and model' };
  }
  const body = raw as Record<string, unknown>;

  if (typeof body.baseUrl !== 'string' || !body.baseUrl.trim()) {
    return { ok: false, error: 'baseUrl is required' };
  }
  if (typeof body.model !== 'string') {
    return { ok: false, error: 'model is required' };
  }
  const model = body.model.trim();
  if (!model || model.length > MAX_AI_MODEL_LENGTH || !AI_MODEL_PATTERN.test(model)) {
    return {
      ok: false,
      error: `model must be 1-${MAX_AI_MODEL_LENGTH} characters: letters, digits, ".", "_", ":", "/" or "-"`,
    };
  }

  let apiKey: string | undefined;
  if (body.apiKey !== undefined) {
    if (typeof body.apiKey !== 'string' || !body.apiKey.trim()) {
      return { ok: false, error: 'apiKey must be a non-empty string when provided' };
    }
    if (body.apiKey.trim().length > MAX_AI_API_KEY_LENGTH) {
      return { ok: false, error: `apiKey must be at most ${MAX_AI_API_KEY_LENGTH} characters` };
    }
    apiKey = body.apiKey.trim();
  }

  return { ok: true, value: { baseUrl: body.baseUrl.trim(), model, apiKey } };
}

/** Public view of a stored config. The API key is never returned, only whether one is stored. */
function toClientView(config: AiProviderConfig) {
  return {
    baseUrl: config.baseUrl,
    model: config.model,
    hasApiKey: config.encryptedApiKey.length > 0,
    updatedAt: config.updatedAt,
  };
}

/**
 * Loads and decrypts the creator's own AI endpoint for newsletter synthesis.
 * Returns null when the creator has not configured one, so the platform Gemini key is used.
 */
export async function resolveOpenAiCompatibleProvider(
  db: Database,
  userId: string,
  env: Pick<Bindings, 'APP_SECRET' | 'ENVIRONMENT'>
): Promise<OpenAiCompatibleProvider | null> {
  const config = await db.query.aiProviderConfigs.findFirst({
    where: eq(aiProviderConfigs.userId, userId),
  });
  if (!config) {
    return null;
  }
  const apiKey = await decryptWithAppSecret(config.encryptedApiKey, env.APP_SECRET, env.ENVIRONMENT);
  return { baseUrl: config.baseUrl, apiKey, model: config.model };
}

aiProviderRouter.use('*', nip98AuthMiddleware);

/**
 * GET /api/ai-provider
 * Returns the creator's OpenAI-compatible endpoint (API key redacted), or null when none is set.
 */
aiProviderRouter.get('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const config = await db.query.aiProviderConfigs.findFirst({
    where: eq(aiProviderConfigs.userId, user.id),
  });

  return c.json<ApiResponse>({
    success: true,
    data: config ? toClientView(config) : null,
    timestamp: Date.now(),
  });
});

/**
 * PUT /api/ai-provider
 * Creates or replaces the creator's OpenAI-compatible endpoint. The first save requires an apiKey.
 */
aiProviderRouter.put('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  const parsed = parseAiProviderInput(await c.req.json().catch(() => null));
  if (!parsed.ok) {
    return c.json(badRequest(parsed.error), 400);
  }
  const input = parsed.value;

  const baseUrl = normalizeAiBaseUrl(input.baseUrl);
  if (!baseUrl.ok) {
    return c.json(badRequest(`baseUrl rejected: ${baseUrl.reason}`), 400);
  }

  const existing = await db.query.aiProviderConfigs.findFirst({
    where: eq(aiProviderConfigs.userId, user.id),
  });

  let sealedKey: { encryptedPayload: string; iv: string; authTag: string };
  if (input.apiKey !== undefined) {
    sealedKey = await encryptWithAppSecret(input.apiKey, c.env.APP_SECRET, c.env.ENVIRONMENT);
  } else if (existing) {
    sealedKey = {
      encryptedPayload: existing.encryptedApiKey,
      iv: existing.iv,
      authTag: existing.authTag,
    };
  } else {
    return c.json(badRequest('apiKey is required when first configuring an AI provider'), 400);
  }

  const now = Math.floor(Date.now() / 1000);
  const stored = {
    baseUrl: baseUrl.baseUrl,
    model: input.model,
    encryptedApiKey: sealedKey.encryptedPayload,
    iv: sealedKey.iv,
    authTag: sealedKey.authTag,
  };

  const [saved] = await db
    .insert(aiProviderConfigs)
    .values({
      id: existing?.id ?? crypto.randomUUID(),
      userId: user.id,
      ...stored,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: aiProviderConfigs.userId,
      set: { ...stored, updatedAt: now },
    })
    .returning();

  if (!saved) {
    return c.json<ApiResponse>(
      { success: false, error: 'Failed to save AI provider', timestamp: Date.now() },
      500
    );
  }

  return c.json<ApiResponse>({
    success: true,
    data: toClientView(saved),
    timestamp: Date.now(),
  });
});

/**
 * DELETE /api/ai-provider
 * Removes the creator's own endpoint; synthesis falls back to the platform Gemini key.
 */
aiProviderRouter.delete('/', async (c) => {
  const user = c.get('user')!;
  const db = c.get('db');

  await db.delete(aiProviderConfigs).where(eq(aiProviderConfigs.userId, user.id));

  return c.json<ApiResponse>({
    success: true,
    data: { deleted: true },
    timestamp: Date.now(),
  });
});
