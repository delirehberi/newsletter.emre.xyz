/**
 * Newsletter Synthesizer
 * Produces structured, schema-validated newsletters with Gemini by default, or with the creator's
 * own OpenAI-compatible endpoint (bring-your-own-key) when one is supplied.
 */

import { GoogleGenAI } from '@google/genai';
import type { NostrAuthorActivity } from '../nostr/ingestion';
import { getModelConfig, type GeminiModelName } from './models';
import { NewsletterContentSchema, type NewsletterContent } from './schemas';
import { buildSystemPrompt, buildSynthesisPrompt, type PromptOptions } from './prompts';
import { filterSourceUrls } from './source-urls';
import { generateWithOpenAiCompatible, type OpenAiCompatibleProvider } from './openai-compatible';

export interface SynthesisOptions extends PromptOptions {
  modelName?: GeminiModelName;
  /** Gemini API key, required unless `openAiCompatible` is supplied. */
  apiKey?: string;
  /** Creator's own OpenAI-compatible endpoint; when present it replaces Gemini for this run. */
  openAiCompatible?: OpenAiCompatibleProvider;
}

export interface SynthesisResult {
  content: NewsletterContent;
  /** Gemini model name, or the configured model identifier for an OpenAI-compatible endpoint. */
  modelUsed: string;
  tokensUsed?: number;
  generatedAt: number;
}

/**
 * Extracts and cleans JSON from a model response string.
 * Handles markdown code fences, leading/trailing conversational text, and minor formatting quirks.
 */
export function cleanJsonOutput(rawText: string): string {
  let cleaned = rawText.trim();

  // Strip markdown ```json ... ``` or ``` ... ``` fences if present
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (fenceMatch && fenceMatch[1]) {
    cleaned = fenceMatch[1].trim();
  } else if (cleaned.startsWith('```')) {
    cleaned = cleaned.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '').trim();
  }

  // If there is still preamble or trailing text outside the root JSON object, extract from first { to last }
  const firstBrace = cleaned.indexOf('{');
  const lastBrace = cleaned.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace !== -1 && lastBrace > firstBrace) {
    cleaned = cleaned.substring(firstBrace, lastBrace + 1);
  }

  // Remove illegal trailing commas before closing braces/brackets
  cleaned = cleaned.replace(/,\s*([\]}])/g, '$1');

  return cleaned.trim();
}

/**
 * Parses and schema-validates a model's raw text output into newsletter content.
 * `providerLabel` names the source in error messages only.
 */
function parseSynthesisOutput(
  rawOutputText: string,
  activity: NostrAuthorActivity,
  linkProvider: PromptOptions['linkProvider'],
  providerLabel: string
): NewsletterContent {
  const cleanedJson = cleanJsonOutput(rawOutputText);

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleanedJson);
  } catch (err) {
    throw new Error(
      `Failed to parse JSON response from ${providerLabel}: ${(err as Error).message}\nRaw Output: ${rawOutputText.slice(0, 300)}`
    );
  }

  // Validate strictly with Zod schema
  const parseResult = NewsletterContentSchema.safeParse(parsedJson);
  if (!parseResult.success) {
    throw new Error(
      `${providerLabel} output failed schema validation: ${JSON.stringify(parseResult.error.format())}`
    );
  }

  return filterSourceUrls(parseResult.data, activity, linkProvider);
}

/**
 * Executes newsletter synthesis: via the creator's OpenAI-compatible endpoint when supplied,
 * otherwise via the Google Gemini API.
 */
export async function synthesizeNewsletter(
  activity: NostrAuthorActivity,
  options: SynthesisOptions
): Promise<SynthesisResult> {
  const systemInstruction = buildSystemPrompt(options);
  const userPrompt = buildSynthesisPrompt(activity, options);

  if (options.openAiCompatible) {
    const provider = options.openAiCompatible;
    const generation = await generateWithOpenAiCompatible({ provider, systemInstruction, userPrompt });
    if (!generation.text) {
      throw new Error(`AI provider (${provider.model}) returned an empty response during synthesis`);
    }
    return {
      content: parseSynthesisOutput(generation.text, activity, options.linkProvider, `AI provider (${provider.model})`),
      modelUsed: provider.model,
      tokensUsed: generation.totalTokens,
      generatedAt: Math.floor(Date.now() / 1000),
    };
  }

  if (!options.apiKey) {
    throw new Error('Google Gemini API key is required for newsletter synthesis');
  }

  const modelName: GeminiModelName = options.modelName || 'gemini-3.8-flash';
  const modelConfig = getModelConfig(modelName);

  const ai = new GoogleGenAI({ apiKey: options.apiKey });

  const response = await ai.models.generateContent({
    model: modelConfig.id,
    contents: [
      {
        role: 'user',
        parts: [{ text: userPrompt }],
      },
    ],
    config: {
      systemInstruction: {
        parts: [{ text: systemInstruction }],
      },
      temperature: modelConfig.temperature,
      maxOutputTokens: modelConfig.maxOutputTokens,
      responseMimeType: 'application/json',
    },
  });

  const rawOutputText = response.text || '';
  if (!rawOutputText) {
    throw new Error('Gemini API returned an empty response during synthesis');
  }

  return {
    content: parseSynthesisOutput(rawOutputText, activity, options.linkProvider, `Gemini (${modelName})`),
    modelUsed: modelName,
    tokensUsed: response.usageMetadata?.totalTokenCount,
    generatedAt: Math.floor(Date.now() / 1000),
  };
}
