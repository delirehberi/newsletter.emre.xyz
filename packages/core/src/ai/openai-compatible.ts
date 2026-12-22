/**
 * OpenAI-compatible chat completions client for bring-your-own-key newsletter synthesis.
 * Works with any server exposing POST {baseUrl}/chat/completions (OpenAI, OpenRouter, Groq, vLLM, ...).
 */

import { validateWebhookUrl } from '../webhooks/ssrf';

/** Abort synthesis requests that the provider has not answered within this window. */
export const OPENAI_COMPATIBLE_TIMEOUT_MS = 120_000;
/** Sampling temperature used for BYOK synthesis, matching the balanced editorial tone of the Gemini tiers. */
export const OPENAI_COMPATIBLE_TEMPERATURE = 0.7;
/** Output token ceiling for one edition; long enough for the full newsletter JSON. */
export const OPENAI_COMPATIBLE_MAX_OUTPUT_TOKENS = 8_192;
/** Maximum accepted length of a provider base URL. */
export const MAX_AI_BASE_URL_LENGTH = 512;
/** Maximum accepted length of a provider model identifier. */
export const MAX_AI_MODEL_LENGTH = 128;

export interface OpenAiCompatibleProvider {
  baseUrl: string;
  apiKey: string;
  model: string;
}

export interface OpenAiCompatibleGenerationInput {
  provider: OpenAiCompatibleProvider;
  systemInstruction: string;
  userPrompt: string;
}

export interface OpenAiCompatibleGenerationResult {
  text: string;
  totalTokens?: number;
}

interface ChatCompletionResponse {
  choices?: Array<{ message?: { content?: string | null } }>;
  usage?: { total_tokens?: number };
}

/**
 * Validates a user-supplied provider base URL. Only public HTTPS endpoints are accepted,
 * which blocks requests from the worker to private or internal networks.
 * Returns the normalised base URL (no trailing slash) or an error message.
 */
export function normalizeAiBaseUrl(rawUrl: string): { ok: true; baseUrl: string } | { ok: false; reason: string } {
  if (rawUrl.length > MAX_AI_BASE_URL_LENGTH) {
    return { ok: false, reason: `Base URL must be at most ${MAX_AI_BASE_URL_LENGTH} characters.` };
  }
  const verdict = validateWebhookUrl(rawUrl, false);
  if (!verdict.allowed) {
    return { ok: false, reason: verdict.reason ?? 'Base URL is not allowed.' };
  }
  return { ok: true, baseUrl: rawUrl.trim().replace(/\/+$/, '') };
}

/**
 * Requests a JSON-mode chat completion from an OpenAI-compatible endpoint and returns the raw text.
 * Redirects are refused so a public host cannot bounce the request to an internal address.
 */
export async function generateWithOpenAiCompatible(
  input: OpenAiCompatibleGenerationInput
): Promise<OpenAiCompatibleGenerationResult> {
  const { provider } = input;
  const response = await fetch(`${provider.baseUrl}/chat/completions`, {
    method: 'POST',
    redirect: 'error',
    signal: AbortSignal.timeout(OPENAI_COMPATIBLE_TIMEOUT_MS),
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${provider.apiKey}`,
    },
    body: JSON.stringify({
      model: provider.model,
      messages: [
        { role: 'system', content: input.systemInstruction },
        { role: 'user', content: input.userPrompt },
      ],
      temperature: OPENAI_COMPATIBLE_TEMPERATURE,
      max_tokens: OPENAI_COMPATIBLE_MAX_OUTPUT_TOKENS,
      response_format: { type: 'json_object' },
    }),
  });

  if (!response.ok) {
    // The provider body is deliberately not echoed: it can reflect request details back into logs.
    throw new Error(`AI provider responded with HTTP ${response.status} during synthesis`);
  }

  const payload = (await response.json()) as ChatCompletionResponse;
  const text = payload.choices?.[0]?.message?.content ?? '';
  return { text, totalTokens: payload.usage?.total_tokens };
}
