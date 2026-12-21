import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import {
  compileNewsletter,
  formatLocalizedDate,
  type NewsletterContent,
  type NewsletterRenderContext,
  type TemplateSlug,
} from '@nostr-newsletter/templates';
import type { NewsletterItem, UserProfile } from '../../lib/api';
import { SAMPLE_NEWSLETTER_CONTENT } from './sampleNewsletterContent';
import { TEMPLATES } from './studioConstants';

export const DEFAULT_DIGEST_TITLE = 'Nostr Weekly Digest';
export const DEFAULT_TEMPLATE_SLUG: TemplateSlug = 'atelier-magazine';
export const DEFAULT_TARGET_LANGUAGE = 'en';
const SECONDS_TO_MILLISECONDS = 1000;

export function resolveTemplateSlug(slug: string | null | undefined): TemplateSlug {
  if (slug && TEMPLATES.some((t) => t.slug === slug)) {
    return slug as TemplateSlug;
  }
  return DEFAULT_TEMPLATE_SLUG;
}

/** Creator and working-copy state that every compile of the Studio preview reads from. */
export interface StudioCompileSource {
  profile: UserProfile | null;
  npub: string | null;
  newsletter: NewsletterItem | null;
  title: string;
  targetLanguage: string;
}

export interface StudioCompileOptions {
  slug: TemplateSlug;
  contentData?: NewsletterContent | null;
  issueTitle?: string;
  issueSubtitle?: string;
  rawFallbackHtml?: string;
  languageOverride?: string;
}

export type StudioCompiled = ReturnType<typeof compileNewsletter> & { isSample: boolean };

/**
 * Compiles the Studio preview for a template. With neither structured content
 * nor a raw HTML fallback, the bundled sample content is used so the layout can
 * still be previewed before the first edition exists.
 */
export function compileStudioNewsletter(source: StudioCompileSource, options: StudioCompileOptions): StudioCompiled {
  const { profile, npub, newsletter, title, targetLanguage } = source;
  const { slug, contentData, issueTitle, issueSubtitle, rawFallbackHtml, languageOverride } = options;
  const isSample = !contentData && !rawFallbackHtml;
  const content = contentData || (isSample ? SAMPLE_NEWSLETTER_CONTENT : undefined);
  const effectiveLanguage = languageOverride || newsletter?.targetLanguage || targetLanguage || DEFAULT_TARGET_LANGUAGE;
  const issueTimestamp = newsletter?.createdAt ? newsletter.createdAt * SECONDS_TO_MILLISECONDS : Date.now();

  const context: NewsletterRenderContext = {
    creatorName: profile?.displayName || profile?.name || profile?.nip05 || 'Nostr Creator',
    creatorAvatar: profile?.picture || undefined,
    creatorNpub: npub || 'npub1nostr...',
    creatorNip05: profile?.nip05 || undefined,
    lightningAddress: profile?.lud16 || undefined,
    editionNumber: newsletter?.editionNumber || 1,
    issueDate: issueTimestamp,
    dateFormatted: formatLocalizedDate(issueTimestamp, effectiveLanguage),
    language: effectiveLanguage,
    issueTitle: issueTitle || (isSample ? SAMPLE_NEWSLETTER_CONTENT.issueTitle : title),
    issueSubtitle: issueSubtitle || (isSample ? SAMPLE_NEWSLETTER_CONTENT.issueSubtitle : newsletter?.subtitle || undefined),
    content,
    rawHtmlContent: !content && rawFallbackHtml ? rawFallbackHtml : undefined,
    unsubscribeUrl: UNSUBSCRIBE_URL_PLACEHOLDER,
    currentYear: new Date().getFullYear(),
  };

  return {
    ...compileNewsletter(slug, context),
    isSample,
  };
}
