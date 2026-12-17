/**
 * HTML Template Slot-Filling Engine
 *
 * Takes a predefined full HTML template layout and injects structured AI content,
 * creator metadata, and compliance links into designated placeholder slots.
 * Evaluates conditional blocks to cleanly prune unused sections without leaving gaps.
 */

import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import type { NewsletterRenderContext } from '../types';
import { escapeHtml, sanitizeUrl } from './sanitizer';
import { formatEditionCode } from './edition';
import { getTemplateTranslations, formatLocalizedDate } from './i18n';
import { renderHeader } from '../components/header';
import { renderArticleCard } from '../components/article';
import { renderQuickTakes } from '../components/quick-takes';
import { renderHighlights } from '../components/highlights';
import { renderCuratedFeed } from '../components/curated-feed';
import { renderMediaHighlights } from '../components/media';
import { renderSupporters } from '../components/supporters';
import { renderFooter } from '../components/footer';

export interface FillOptions {
  /** Template visual theme variant for rendering component sub-cards */
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  /** Default accent color if none specified in context */
  defaultAccentColor?: string;
  /** Whether to strip any unreplaced {{placeholder}} tags from the final HTML */
  cleanUnusedPlaceholders?: boolean;
}

/**
 * Evaluates and processes conditional HTML comment blocks.
 * Syntax: <!-- IF:CONDITION_NAME -->...<!-- /IF:CONDITION_NAME -->
 * If the condition evaluates to true, the tags are removed and the inner content is kept.
 * If false, the entire block (including tags and inner content) is stripped.
 */
export function processConditionals(html: string, conditions: Record<string, boolean>): string {
  let result = html;

  for (const [key, isTrue] of Object.entries(conditions)) {
    // Matches conditional blocks, optionally consuming surrounding line indentation when removed
    const falseRegex = new RegExp(`(?:\\r?\\n[ \\t]*)?<!--\\s*IF:${key}\\s*-->([\\s\\S]*?)<!--\\s*\\/IF:${key}\\s*-->`, 'gi');
    const trueRegex = new RegExp(`<!--\\s*IF:${key}\\s*-->([\\s\\S]*?)<!--\\s*\\/IF:${key}\\s*-->`, 'gi');
    if (isTrue) {
      result = result.replace(trueRegex, '$1');
    } else {
      result = result.replace(falseRegex, '');
    }
  }

  return result;
}

const PLACEHOLDER_TOKEN_REGEX = /\{\{[a-zA-Z0-9_]+\}\}/g;

/**
 * Escapes `{` in already-escaped HTML fragments so user text cannot form `{{...}}` placeholders.
 */
function escapeBraces(html: string): string {
  return html.replace(/\{/g, '&#123;');
}

/**
 * Escapes unsafe HTML characters and `{` in user text.
 */
function escapeUserText(text: string | null | undefined): string {
  return escapeBraces(escapeHtml(text));
}

/**
 * Converts plain multi-line editorial text into styled semantic <p> paragraphs.
 */
export function formatParagraphs(text: string, paragraphStyle?: string): string {
  if (!text || !text.trim()) return '';
  const styleAttr = paragraphStyle ? ` style="${paragraphStyle}"` : '';
  return escapeUserText(text.trim())
    .split(/\n\s*\n/)
    .filter((p) => p.trim().length > 0)
    .map((p) => `<p${styleAttr}>${p.trim().replace(/\n/g, '<br />')}</p>`)
    .join('\n');
}

/**
 * Fills a predefined full HTML template with newsletter context data.
 */
export function fillHtmlTemplate(
  htmlLayout: string,
  context: NewsletterRenderContext,
  options: FillOptions = {}
): string {
  const variant = options.variant || 'atelier';
  const defaultAccent =
    variant === 'terminal'
      ? '#10b981'
      : variant === 'bento'
      ? '#6366f1'
      : variant === 'riso'
      ? '#2563eb'
      : '#c2410c';

  const accent = context.accentColor || options.defaultAccentColor || defaultAccent;
  const cleanUnused = options.cleanUnusedPlaceholders !== false;
  const language = context.language;
  const t = getTemplateTranslations(language);

  const content = context.content;

  // Determine section existence flags
  const hasIntro = Boolean(content?.editorialIntro && content.editorialIntro.trim().length > 0);
  const hasArticles = Boolean(content?.featuredArticles && content.featuredArticles.length > 0);
  const hasQuickTakes = Boolean(content?.quickTakes && content.quickTakes.length > 0);
  const hasHighlights = Boolean(content?.highlights && content.highlights.length > 0);
  const hasCuratedFeed = Boolean(
    (content?.readingList && content.readingList.length > 0) ||
    (content?.upcomingEvents && content.upcomingEvents.length > 0) ||
    (content?.liveStreams && content.liveStreams.length > 0) ||
    (content?.communityPolls && content.communityPolls.length > 0) ||
    (content?.codeReleases && content.codeReleases.length > 0)
  );
  const hasMedia = Boolean(content?.mediaHighlights && content.mediaHighlights.length > 0);
  const hasSupporters = Boolean(
    (content?.topSupporters && content.topSupporters.length > 0) || Boolean(context.lightningAddress)
  );
  const hasClosing = Boolean(content?.closingThought && content.closingThought.trim().length > 0);
  const hasSubtitle = Boolean(context.issueSubtitle && context.issueSubtitle.trim().length > 0);
  const hasAvatar = Boolean(context.creatorAvatar && context.creatorAvatar.trim().length > 0);
  const hasLightning = Boolean(context.lightningAddress && context.lightningAddress.trim().length > 0);
  const hasRawContent = Boolean(context.rawHtmlContent && context.rawHtmlContent.trim().length > 0);

  // 1. Process conditional blocks
  let filled = processConditionals(htmlLayout, {
    HAS_INTRO: hasIntro,
    HAS_ARTICLES: hasArticles,
    HAS_QUICK_TAKES: hasQuickTakes,
    HAS_HIGHLIGHTS: hasHighlights,
    HAS_CURATED_FEED: hasCuratedFeed,
    HAS_MEDIA: hasMedia,
    HAS_SUPPORTERS: hasSupporters,
    HAS_CLOSING: hasClosing,
    HAS_SUBTITLE: hasSubtitle,
    HAS_AVATAR: hasAvatar,
    HAS_LIGHTNING: hasLightning,
    HAS_RAW_CONTENT: hasRawContent,
    NOT_HAS_RAW_CONTENT: !hasRawContent,
  });

  // Localize document lang attribute and static layout chrome headings before injecting user content
  if (t.langAttr !== 'en') {
    filled = filled
      .replace(/<html([^>]*)\blang="en"/i, `<html$1lang="${t.langAttr}"`)
      .replace('// TRANSMISSION_OVERVIEW', t.layout.terminalIntroHeading)
      .replace('// SYSTEM_LOG_FINAL', t.layout.terminalClosingHeading)
      .replace('✦ Executive Summary', t.layout.bentoIntroHeading)
      .replace(
        /(<div[^>]*>\s*)Closing Note(\s*<\/div>)/,
        `$1${t.layout.bentoClosingHeading}$2`
      )
      .replace('★ From the Desk ★', t.layout.risoIntroHeading)
      .replace('★ Parting Words', t.layout.risoClosingHeading);
  }

  // 2. Render structured section blocks
  let articlesHtml = '';
  if (hasArticles && content?.featuredArticles) {
    articlesHtml = escapeBraces(
      content.featuredArticles
        .map((article) => renderArticleCard({ article, variant, accentColor: accent, language }))
        .join('\n')
    );
  }

  let quickTakesHtml = '';
  if (hasQuickTakes && content?.quickTakes) {
    quickTakesHtml = escapeBraces(
      renderQuickTakes({
        quickTakes: content.quickTakes,
        variant,
        accentColor: accent,
        language,
      })
    );
  }

  let highlightsHtml = '';
  if (hasHighlights && content?.highlights) {
    highlightsHtml = escapeBraces(
      renderHighlights({
        highlights: content.highlights,
        variant,
        accentColor: accent,
        language,
      })
    );
  }

  let curatedFeedHtml = '';
  if (hasCuratedFeed && content) {
    curatedFeedHtml = escapeBraces(
      renderCuratedFeed({
        readingList: content.readingList,
        upcomingEvents: content.upcomingEvents,
        liveStreams: content.liveStreams,
        communityPolls: content.communityPolls,
        codeReleases: content.codeReleases,
        variant,
        accentColor: accent,
        language,
      })
    );
  }

  let mediaHtml = '';
  if (hasMedia && content?.mediaHighlights) {
    mediaHtml = escapeBraces(
      renderMediaHighlights({
        mediaHighlights: content.mediaHighlights,
        variant,
        accentColor: accent,
        language,
      })
    );
  }

  let supportersHtml = '';
  if (hasSupporters) {
    supportersHtml = escapeBraces(
      renderSupporters({
        topSupporters: content?.topSupporters || [],
        lightningAddress: context.lightningAddress,
        variant,
        accentColor: accent,
        language,
      })
    );
  }

  // 3. Render composite header and footer components for templates that use {{header}} and {{footer}}
  const editionCode =
    context.editionCode ||
    formatEditionCode(context.issueDate ?? context.dateFormatted, context.editionNumber);
  const localizedDate = formatLocalizedDate(
    context.issueDate ?? context.dateFormatted,
    language,
    context.dateFormatted
  );

  const headerHtml = escapeBraces(
    renderHeader({
      creatorName: context.creatorName,
      creatorAvatar: context.creatorAvatar,
      creatorNpub: context.creatorNpub,
      creatorNip05: context.creatorNip05,
      editionNumber: context.editionNumber,
      editionCode,
      dateFormatted: localizedDate,
      issueDate: context.issueDate,
      issueTitle: context.issueTitle,
      issueSubtitle: context.issueSubtitle,
      accentColor: accent,
      variant,
      language,
    })
  );

  const sanitizedUnsubUrl = sanitizeUrl(context.unsubscribeUrl || '#');
  const hasUnsubPlaceholder = sanitizedUnsubUrl === UNSUBSCRIBE_URL_PLACEHOLDER;
  let unsubSentinel = 'https://unsubscribe-placeholder.invalid/0/';
  if (hasUnsubPlaceholder) {
    const footerInputs = [
      context.creatorName,
      context.creatorNpub,
      context.creatorNip05,
      context.lightningAddress,
      context.managePreferencesUrl,
      context.physicalAddress,
      ...(context.socialLinks?.flatMap((link) => [link.platform, link.url, link.label]) ?? []),
    ]
      .filter(Boolean)
      .join('\0');
    let counter = 0;
    while (footerInputs.includes(unsubSentinel)) {
      counter += 1;
      unsubSentinel = `https://unsubscribe-placeholder.invalid/${counter}/`;
    }
  }

  const rawFooterHtml = renderFooter({
    creatorName: context.creatorName,
    creatorNpub: context.creatorNpub,
    creatorNip05: context.creatorNip05,
    lightningAddress: context.lightningAddress,
    unsubscribeUrl: hasUnsubPlaceholder ? unsubSentinel : context.unsubscribeUrl,
    managePreferencesUrl: context.managePreferencesUrl,
    currentYear: context.currentYear,
    physicalAddress: context.physicalAddress,
    socialLinks: context.socialLinks,
    variant,
    language,
  });
  const footerHtml = hasUnsubPlaceholder
    ? escapeBraces(rawFooterHtml).split(unsubSentinel).join(UNSUBSCRIBE_URL_PLACEHOLDER)
    : escapeBraces(rawFooterHtml);

  // Paragraph styling matching theme
  let introParagraphStyle: string;
  if (variant === 'terminal') {
    introParagraphStyle =
      "margin: 0 0 14px 0; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 13px; line-height: 1.6; color: #cbd5e1;";
  } else if (variant === 'bento') {
    introParagraphStyle =
      "margin: 0 0 16px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.65; color: #334155;";
  } else if (variant === 'riso') {
    introParagraphStyle =
      "margin: 0 0 16px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; line-height: 1.7; color: #1e1b4b;";
  } else {
    // Atelier (Default)
    introParagraphStyle =
      "margin: 0 0 16px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.75; color: #292524;";
  }

  const formattedIntro = content?.editorialIntro ? formatParagraphs(content.editorialIntro, introParagraphStyle) : '';
  const formattedClosing = content?.closingThought
    ? escapeUserText(content.closingThought).replace(/\n/g, '<br />')
    : '';

  const cleanCreator =
    context.creatorName &&
    !context.creatorName.startsWith('npub1') &&
    !context.creatorName.startsWith('nprofile1') &&
    context.creatorName !== 'Nostr Creator'
      ? context.creatorName
      : context.creatorNip05 || t.common.defaultCreatorName;

  // 4. Token dictionary for replacement
  const tokens: Record<string, string> = {
    '{{issueTitle}}': escapeUserText(context.issueTitle || ''),
    '{{issueSubtitle}}': escapeUserText(context.issueSubtitle || ''),
    '{{preheader}}': escapeUserText(context.issueSubtitle || context.issueTitle || ''),
    '{{creatorName}}': escapeUserText(cleanCreator),
    '{{creatorAvatar}}': context.creatorAvatar ? escapeBraces(sanitizeUrl(context.creatorAvatar)) : '',
    '{{creatorNpub}}': escapeUserText(context.creatorNpub || ''),
    '{{creatorNip05}}': escapeUserText(context.creatorNip05 || ''),
    '{{editionNumber}}': escapeUserText(editionCode),
    '{{editionCode}}': escapeUserText(editionCode),
    '{{dateFormatted}}': escapeUserText(localizedDate || ''),
    '{{accentColor}}': accent,
    '{{customCss}}': context.customCss || '',
    '{{editorialIntro}}': formattedIntro,
    '{{featuredArticles}}': articlesHtml,
    '{{quickTakes}}': quickTakesHtml,
    '{{highlights}}': highlightsHtml,
    '{{curatedFeed}}': curatedFeedHtml,
    '{{mediaHighlights}}': mediaHtml,
    '{{topSupporters}}': supportersHtml,
    '{{closingThought}}': formattedClosing,
    '{{header}}': headerHtml,
    '{{footer}}': footerHtml,
    '{{lightningAddress}}': escapeUserText(context.lightningAddress || ''),
    '{{unsubscribeUrl}}': hasUnsubPlaceholder ? UNSUBSCRIBE_URL_PLACEHOLDER : escapeBraces(sanitizedUnsubUrl),
    '{{managePreferencesUrl}}': context.managePreferencesUrl
      ? escapeBraces(sanitizeUrl(context.managePreferencesUrl))
      : '',
    '{{currentYear}}': String(context.currentYear || new Date().getFullYear()),
    '{{physicalAddress}}': escapeUserText(context.physicalAddress || ''),
    '{{rawHtmlContent}}': context.rawHtmlContent || '',
  };

  // 5. Replace known placeholders and optionally clean unused {{...}} slots in a single pass
  //    so injected content cannot expand secondary tokens or have literal tokens deleted.
  //    The send-time unsubscribe placeholder is kept: the email consumer replaces it with a signed link.
  filled = filled.replace(PLACEHOLDER_TOKEN_REGEX, (token) => {
    if (Object.prototype.hasOwnProperty.call(tokens, token)) {
      return tokens[token]!;
    }
    if (!cleanUnused || token === UNSUBSCRIBE_URL_PLACEHOLDER) {
      return token;
    }
    return '';
  });

  return filled;
}
