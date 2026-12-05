/**
 * Gemini AI Model Registry & Tier Router
 * Supports 3 Free models and 2 Premium models with pricing and capabilities.
 *
 * Model lineup (Gemini 3 generation, as of September 2026):
 *   Free    - gemini-3.8-flash       : Most capable stable flash (long-horizon agentic tasks)
 *   Free    - gemini-3.7-flash       : Previous-gen flash for complex coding & agentic workflows
 *   Free    - gemini-3.5-flash-lite  : Ultra-fast, cost-efficient for high-throughput summaries
 *   Premium - gemini-3.1-pro-preview : Top reasoning & multimodal, complex editorial synthesis
 *   Premium - gemini-3.1-flash-lite  : Frontier performance at lower cost than full Pro
 */

export type ModelTier = 'free' | 'premium';

export type GeminiModelName =
  | 'gemini-3.8-flash'
  | 'gemini-3.7-flash'
  | 'gemini-3.5-flash-lite'
  | 'gemini-3.1-pro-preview'
  | 'gemini-3.1-flash-lite';

export interface ModelConfig {
  id: GeminiModelName;
  name: string;
  tier: ModelTier;
  creditCost: number; // In SaaS credits per generation
  contextWindow: number;
  maxOutputTokens: number;
  temperature: number;
  description: string;
}

export const GEMINI_MODELS: Record<GeminiModelName, ModelConfig> = {
  'gemini-3.8-flash': {
    id: 'gemini-3.8-flash',
    name: 'Gemini 3.8 Flash',
    tier: 'free',
    creditCost: 5,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    temperature: 0.7,
    description:
      'Most intelligent Flash model, engineered for long-horizon agentic workflows and complex newsletter synthesis.',
  },
  'gemini-3.7-flash': {
    id: 'gemini-3.7-flash',
    name: 'Gemini 3.7 Flash',
    tier: 'free',
    creditCost: 5,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    temperature: 0.7,
    description:
      'Previous-generation Flash model optimised for complex coding, agentic workflows, and reliable multi-step execution.',
  },
  'gemini-3.5-flash-lite': {
    id: 'gemini-3.5-flash-lite',
    name: 'Gemini 3.5 Flash-Lite',
    tier: 'free',
    creditCost: 5,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    temperature: 0.7,
    description:
      'Fastest, most cost-effective model for high-throughput short summaries and quick newsletter digests.',
  },
  'gemini-3.1-pro-preview': {
    id: 'gemini-3.1-pro-preview',
    name: 'Gemini 3.1 Pro',
    tier: 'premium',
    creditCost: 15,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    temperature: 0.6,
    description:
      'Advanced intelligence with broad world knowledge, deep reasoning, and multimodal understanding for editorial synthesis.',
  },
  'gemini-3.1-flash-lite': {
    id: 'gemini-3.1-flash-lite',
    name: 'Gemini 3.1 Flash-Lite',
    tier: 'premium',
    creditCost: 5,
    contextWindow: 1_048_576,
    maxOutputTokens: 65_536,
    temperature: 0.6,
    description:
      'Frontier-class performance rivaling larger models at a fraction of the cost. Ideal for premium-tier newsletter generation.',
  },
};

export const DEFAULT_FREE_MODEL: GeminiModelName = 'gemini-3.8-flash';
export const DEFAULT_PREMIUM_MODEL: GeminiModelName = 'gemini-3.1-pro-preview';

/**
 * Validates and retrieves configuration for a requested Gemini model name.
 */
export function getModelConfig(modelName: string): ModelConfig {
  if (modelName in GEMINI_MODELS) {
    return GEMINI_MODELS[modelName as GeminiModelName];
  }
  return GEMINI_MODELS[DEFAULT_FREE_MODEL];
}

/**
 * Checks if the user's tier has permission to access the selected model.
 */
export function validateModelAccess(modelName: GeminiModelName, isPremiumUser: boolean): boolean {
  const model = GEMINI_MODELS[modelName];
  if (!model) return false;
  if (model.tier === 'premium' && !isPremiumUser) {
    return false;
  }
  return true;
}
