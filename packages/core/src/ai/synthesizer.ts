/**
 * Gemini Newsletter Synthesizer
 * Integrates with @google/genai to produce structured, schema-validated newsletters.
 */

import { GoogleGenAI } from '@google/genai';
import type { NostrAuthorActivity } from '../nostr/ingestion';
import { getModelConfig, type GeminiModelName } from './models';
import { NewsletterContentSchema, type NewsletterContent } from './schemas';
import { buildSystemPrompt, buildSynthesisPrompt, type PromptOptions } from './prompts';
import { filterSourceUrls } from './source-urls';

export interface SynthesisOptions extends PromptOptions {
  modelName?: GeminiModelName;
  apiKey: string;
}

export interface SynthesisResult {
  content: NewsletterContent;
  modelUsed: GeminiModelName;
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
 * Executes newsletter synthesis using Google Gemini API.
 */
export async function synthesizeNewsletter(
  activity: NostrAuthorActivity,
  options: SynthesisOptions
): Promise<SynthesisResult> {
  if (!options.apiKey) {
    throw new Error('Google Gemini API key is required for newsletter synthesis');
  }

  const modelName: GeminiModelName = options.modelName || 'gemini-3.8-flash';
  const modelConfig = getModelConfig(modelName);

  const ai = new GoogleGenAI({ apiKey: options.apiKey });

  const systemInstruction = buildSystemPrompt(options);
  const userPrompt = buildSynthesisPrompt(activity, options);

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

  const cleanedJson = cleanJsonOutput(rawOutputText);

  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(cleanedJson);
  } catch (err) {
    throw new Error(
      `Failed to parse JSON response from Gemini (${modelName}): ${(err as Error).message}\nRaw Output: ${rawOutputText.slice(0, 300)}`
    );
  }

  // Validate strictly with Zod schema
  const parseResult = NewsletterContentSchema.safeParse(parsedJson);
  if (!parseResult.success) {
    throw new Error(
      `Gemini output failed schema validation: ${JSON.stringify(parseResult.error.format())}`
    );
  }

  return {
    content: filterSourceUrls(parseResult.data, activity, options.linkProvider),
    modelUsed: modelName,
    tokensUsed: response.usageMetadata?.totalTokenCount,
    generatedAt: Math.floor(Date.now() / 1000),
  };
}
