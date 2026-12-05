/**
 * Email Template System Types
 * Defines data structures for templates, rendering contexts, and compiled output.
 */

import type { NewsletterContent } from '@nostr-newsletter/core';
export type { NewsletterContent };

export type TemplateSlug =
  | 'atelier-magazine'
  | 'terminal-signal'
  | 'bento-workbench'
  | 'riso-indie';

export interface TemplateMetadata {
  slug: TemplateSlug;
  name: string;
  description: string;
  category: 'editorial' | 'terminal' | 'bento' | 'indie';
  previewThumbnail?: string;
  tags: string[];
}

export interface SocialLink {
  platform: 'nostr' | 'twitter' | 'github' | 'youtube' | 'website' | string;
  url: string;
  label?: string;
}

export interface NewsletterRenderContext {
  /** Creator or publication display name */
  creatorName: string;
  /** Creator avatar image URL */
  creatorAvatar?: string;
  /** Creator Nostr public key in npub or hex format */
  creatorNpub?: string;
  /** Creator NIP-05 identifier (e.g. delirehberi@workouse.com or _@domain.com) */
  creatorNip05?: string;
  /** Lightning Address (e.g. delirehberi@emre.xyz or LNURL) */
  lightningAddress?: string;
  /** Sequential edition number or date code (e.g. 02/01/25) */
  editionNumber?: number | string;
  /** Explicit formatted edition code (WW/MM/YY format, e.g. "02/01/25") */
  editionCode?: string;
  /** Formatted date string (e.g. "September 20, 2026" or "19 Ekim 2026") */
  dateFormatted?: string;
  /** Raw date / timestamp used for edition code and localized date formatting */
  issueDate?: Date | string | number;
  /** Target language code or name for template chrome localization (e.g. "en", "tr") */
  language?: string;
  /** Main issue subject and headline */
  issueTitle: string;
  /** Optional secondary headline or preheader preview text */
  issueSubtitle?: string;
  /** Structured newsletter data produced by the AI synthesis engine */
  content?: Partial<NewsletterContent> | NewsletterContent;
  /** Optional raw HTML / markdown content for custom freeform editions */
  rawHtmlContent?: string;
  /** One-click RFC 8058 / unsubscribe endpoint URL */
  unsubscribeUrl: string;
  /** Optional manage subscriber preferences URL */
  managePreferencesUrl?: string;
  /** Copyright year */
  currentYear: number;
  /** Optional physical mailing address for CAN-SPAM compliance */
  physicalAddress?: string;
  /** Optional social media / Nostr profile links */
  socialLinks?: SocialLink[];
  /** Custom CSS injection */
  customCss?: string;
  /** Brand primary accent color (hex code) */
  accentColor?: string;
  /** Whether dark mode colors should be enabled by default */
  darkMode?: boolean;
}

export interface CompiledNewsletter {
  /** Fully inlined, universal email client-compatible HTML string */
  html: string;
  /** Clean plaintext fallback for multipart/alternative MIME emails */
  text: string;
  /** Email subject line */
  subject: string;
  /** Email inbox preheader preview text */
  preheader: string;
}

export interface TemplateDefinition {
  meta: TemplateMetadata;
  /** Predefined full HTML template layout containing placeholder slots */
  htmlLayout: string;
  /** Generates the raw HTML by filling the placeholders in htmlLayout */
  render: (context: NewsletterRenderContext) => string;
  /** Base CSS styles to be inlined into HTML elements */
  cssStyles: string;
}

export const STANDARD_PLACEHOLDERS = [
  '{{issueTitle}}',
  '{{issueSubtitle}}',
  '{{preheader}}',
  '{{creatorName}}',
  '{{creatorAvatar}}',
  '{{creatorNpub}}',
  '{{creatorNip05}}',
  '{{editionNumber}}',
  '{{dateFormatted}}',
  '{{editorialIntro}}',
  '{{featuredArticles}}',
  '{{quickTakes}}',
  '{{mediaHighlights}}',
  '{{topSupporters}}',
  '{{closingThought}}',
  '{{lightningAddress}}',
  '{{unsubscribeUrl}}',
  '{{managePreferencesUrl}}',
  '{{currentYear}}',
  '{{physicalAddress}}',
  '{{accentColor}}',
  '{{customCss}}',
] as const;

export type StandardPlaceholder = (typeof STANDARD_PLACEHOLDERS)[number];

