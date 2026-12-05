/**
 * Credit Ledger & Pricing Calculations
 * Manages SaaS credit pricing, deduction calculations, and balance health.
 */

import { GEMINI_MODELS, type GeminiModelName } from '../ai/models';

export interface CreditPackage {
  id: string;
  name: string;
  credits: number;
  priceSats: number;
  discountPercentage: number;
  /** Highlighted as the recommended package in the billing UI. */
  popular: boolean;
}

export const CREDIT_PACKAGES: CreditPackage[] = [
  {
    id: 'starter',
    name: 'Starter Pack',
    credits: 100,
    priceSats: 10_000, // 100 sats/credit
    discountPercentage: 0,
    popular: false,
  },
  {
    id: 'growth',
    name: 'Growth Pack',
    credits: 500,
    priceSats: 45_000, // 90 sats/credit (10% discount)
    discountPercentage: 10,
    popular: true,
  },
  {
    id: 'pro',
    name: 'Pro Creator Pack',
    credits: 2000,
    priceSats: 160_000, // 80 sats/credit (20% discount)
    discountPercentage: 20,
    popular: false,
  },
];

export const CUSTOM_CREDIT_PRICE_SATS = 100;
export const MIN_CUSTOM_CREDITS = 10;
export const MAX_CUSTOM_CREDITS = 100_000;

export interface CreditPurchase {
  credits: number;
  priceSats: number;
  packageId?: string;
}

/**
 * Resolves the credits and sats price for a purchase request.
 * - `packageId` selects a fixed package.
 * - `credits` matching a package's credit amount uses that package's price.
 * - Otherwise `credits` must be an integer in [MIN_CUSTOM_CREDITS, MAX_CUSTOM_CREDITS],
 *   priced at CUSTOM_CREDIT_PRICE_SATS per credit.
 * - With neither, the smallest package is used.
 * Throws on unknown packages and invalid amounts.
 */
export function resolveCreditPurchase(request: { packageId?: unknown; credits?: unknown }): CreditPurchase {
  if (request.packageId !== undefined && request.packageId !== null && request.packageId !== '') {
    const pkg = CREDIT_PACKAGES.find((p) => p.id === request.packageId);
    if (!pkg) {
      throw new Error(`Unknown packageId: ${String(request.packageId)}`);
    }
    return { credits: pkg.credits, priceSats: pkg.priceSats, packageId: pkg.id };
  }

  if (request.credits === undefined || request.credits === null) {
    const smallest = CREDIT_PACKAGES[0]!;
    return { credits: smallest.credits, priceSats: smallest.priceSats, packageId: smallest.id };
  }

  const credits = request.credits;
  if (typeof credits !== 'number' || !Number.isInteger(credits)) {
    throw new Error('Credit amount must be an integer');
  }

  const pkg = CREDIT_PACKAGES.find((p) => p.credits === credits);
  if (pkg) {
    return { credits: pkg.credits, priceSats: pkg.priceSats, packageId: pkg.id };
  }

  if (credits < MIN_CUSTOM_CREDITS || credits > MAX_CUSTOM_CREDITS) {
    throw new Error(`Credit amount must be between ${MIN_CUSTOM_CREDITS} and ${MAX_CUSTOM_CREDITS}`);
  }
  return { credits, priceSats: credits * CUSTOM_CREDIT_PRICE_SATS };
}

export const PLATFORM_SERVICE_FEE_CREDITS = 5;
export const DEFAULT_EMAIL_DELIVERY_UNIT_RECIPIENTS = 50;
export const DEFAULT_EMAIL_DELIVERY_UNIT_CREDITS = 5;
export const LOW_CREDIT_THRESHOLD = 5;
/** Cost of one test email sent through the platform sender. Sends through the creator's own provider are free. */
export const TEST_SEND_CREDIT_COST = 1;
/** One-time starter credits for creators who verify a NIP-05 identifier. */
export const STARTER_CREDITS = 50;

/**
 * Calculates credit cost for an AI newsletter generation run.
 * The model registry (`GEMINI_MODELS[model].creditCost`) is the single source of pricing.
 * Throws for a model that is not in the registry, so an unvalidated name can never be billed at a default price.
 */
export function calculateAiGenerationCost(modelName: GeminiModelName): number {
  if (!Object.prototype.hasOwnProperty.call(GEMINI_MODELS, modelName)) {
    throw new Error(`Unknown Gemini model "${String(modelName)}"`);
  }
  return GEMINI_MODELS[modelName].creditCost;
}

/**
 * Calculates credit cost for an email campaign broadcast delivery transmission.
 * - BYOP (Bring Your Own Provider): 0 credits (user pays provider directly)
 * - Built-in Platform Sender: 5 credits per 50 email recipients (minimum 5 credits if recipients > 0)
 */
export function calculateEmailDeliveryCost(recipientCount: number, isCustomProvider = false): number {
  if (isCustomProvider || recipientCount <= 0) return 0;
  return Math.max(
    DEFAULT_EMAIL_DELIVERY_UNIT_CREDITS,
    Math.ceil(recipientCount / DEFAULT_EMAIL_DELIVERY_UNIT_RECIPIENTS) * DEFAULT_EMAIL_DELIVERY_UNIT_CREDITS
  );
}

export interface CampaignCostBreakdown {
  platformServiceCredits: number;
  emailDeliveryCredits: number;
  totalCredits: number;
}

/**
 * Computes complete itemized campaign broadcast cost breakdown.
 */
export function calculateCampaignTotalCost(params: {
  recipientCount: number;
  isCustomProvider?: boolean;
}): CampaignCostBreakdown {
  const isCustomProvider = params.isCustomProvider ?? false;
  const platformServiceCredits = PLATFORM_SERVICE_FEE_CREDITS;
  const emailDeliveryCredits = calculateEmailDeliveryCost(params.recipientCount, isCustomProvider);
  const totalCredits = platformServiceCredits + emailDeliveryCredits;

  return {
    platformServiceCredits,
    emailDeliveryCredits,
    totalCredits,
  };
}

/**
 * Validates if the user has sufficient credits for an operation.
 */
export function hasSufficientCredits(currentBalance: number, requiredCredits: number): boolean {
  return currentBalance >= requiredCredits;
}

/**
 * Checks if the balance has dropped to or below the low credit threshold.
 */
export function isLowBalance(currentBalance: number): boolean {
  return currentBalance <= LOW_CREDIT_THRESHOLD;
}

