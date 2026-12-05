/**
 * Plain Text Email Generator
 * Produces clean, readable ASCII plaintext counterparts for multipart/alternative MIME emails.
 */

import type { NewsletterRenderContext } from '../types';
import { formatEditionCode } from './edition';
import { getTemplateTranslations, formatLocalizedDate } from './i18n';
import { formatReadingTime } from './sanitizer';

/**
 * Strips HTML tags and normalizes whitespace into readable plain text.
 */
export function htmlToPlainText(html: string): string {
  let text = html;

  // Remove <style> and <script> contents entirely
  text = text.replace(/<style\b[^<]*(?:(?!<\/style>)<[^<]*)*<\/style>/gi, '');
  text = text.replace(/<script\b[^<]*(?:(?!<\/script>)<[^<]*)*<\/script>/gi, '');
  text = text.replace(/<!--[\s\S]*?-->/g, '');

  // Convert headings
  text = text.replace(/<h1[^>]*>([\s\S]*?)<\/h1>/gi, '\n\n# $1\n\n');
  text = text.replace(/<h2[^>]*>([\s\S]*?)<\/h2>/gi, '\n\n## $1\n\n');
  text = text.replace(/<h3[^>]*>([\s\S]*?)<\/h3>/gi, '\n\n### $1\n\n');

  // Convert links: <a href="url">text</a> -> text (url)
  text = text.replace(
    /<a\b[^>]*href=["']([^"']*)["'][^>]*>([\s\S]*?)<\/a>/gi,
    (_match, href, linkText) => {
      const cleanText = linkText.replace(/<[^>]+>/g, '').trim();
      if (!cleanText || cleanText === href) return href;
      return `${cleanText} (${href})`;
    }
  );

  // Convert list items
  text = text.replace(/<li[^>]*>([\s\S]*?)<\/li>/gi, '\n* $1');

  // Convert paragraphs and line breaks
  text = text.replace(/<p[^>]*>/gi, '\n\n');
  text = text.replace(/<\/p>/gi, '');
  text = text.replace(/<br\s*\/?>/gi, '\n');
  text = text.replace(/<hr\s*\/?>/gi, '\n----------------------------------------\n');

  // Strip remaining HTML tags
  text = text.replace(/<[^>]+>/g, '');

  // Decode common HTML entities
  text = text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;/gi, "'")
    .replace(/&zwnj;/gi, '')
    .replace(/&#847;/gi, '');

  // Normalize excessive blank lines
  text = text.replace(/\n{3,}/g, '\n\n');

  return text.trim();
}

/**
 * Builds a structured plain-text version from a NewsletterRenderContext.
 */
export function generatePlainText(context: NewsletterRenderContext): string {
  const parts: string[] = [];
  const t = getTemplateTranslations(context.language);

  // Header
  parts.push(context.issueTitle);
  if (context.issueSubtitle) {
    parts.push(context.issueSubtitle);
  }

  const metaParts: string[] = [];
  const editionCode =
    context.editionCode ||
    formatEditionCode(context.issueDate ?? context.dateFormatted, context.editionNumber);
  const localizedDate = formatLocalizedDate(
    context.issueDate ?? context.dateFormatted,
    context.language,
    context.dateFormatted
  );
  metaParts.push(`${t.common.editionLabel} ${editionCode}`);
  if (localizedDate) metaParts.push(localizedDate);
  metaParts.push(`${t.plainText.byAuthorPrefix}${context.creatorName}`);
  parts.push(metaParts.join(' | '));
  parts.push('============================================================');

  // Content
  if (context.content) {
    const c = context.content;

    // Editorial Intro
    if (c.editorialIntro) {
      parts.push('\n' + c.editorialIntro.trim());
    }

    // Featured Articles
    if (c.featuredArticles && c.featuredArticles.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.featuredStoriesHeading);
      parts.push('------------------------------------------------------------');

      for (const article of c.featuredArticles) {
        parts.push(`\n## ${article.title}`);
        if (article.readTimeMinutes) {
          parts.push(`⏱️ ${formatReadingTime(article.readTimeMinutes, context.language)}`);
        }
        parts.push(`\n${article.summary}`);

        if (article.keyTakeaways && article.keyTakeaways.length > 0) {
          parts.push(`\n${t.plainText.keyTakeawaysHeading}`);
          for (const item of article.keyTakeaways) {
            parts.push(`  • ${item}`);
          }
        }

        if (article.url) {
          parts.push(`${t.common.readArticle}: ${article.url}`);
        }
      }
    }

    // Quick Takes
    if (c.quickTakes && c.quickTakes.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.quickTakesHeading);
      parts.push('------------------------------------------------------------');

      for (const take of c.quickTakes) {
        const category = take.category ? `[${take.category.toUpperCase()}] ` : '';
        const author = take.authorName ? ` (${take.authorName})` : '';
        parts.push(`• ${category}${take.summary}${author}`);
        const noteTarget = take.url || (take.originalNoteId ? `https://primal.net/e/${take.originalNoteId}` : undefined);
        if (noteTarget) {
          parts.push(`  ${t.common.readNote}: ${noteTarget}`);
        }
      }
    }

    // Highlights & Quotes
    if (c.highlights && c.highlights.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.highlightsHeading);
      parts.push('------------------------------------------------------------');

      for (const hl of c.highlights) {
        parts.push(`\n> "${hl.quote}"`);
        const attribution: string[] = [];
        if (hl.author) attribution.push(`— ${hl.author}`);
        if (hl.sourceTitle) {
          attribution.push(`${t.plainText.inSourcePrefix}${hl.sourceTitle}`);
        }
        if (attribution.length > 0) {
          parts.push(`  ${attribution.join(' ')}`);
        }
        if (hl.comment) {
          parts.push(`  ${t.plainText.curatorNoteLabel} ${hl.comment}`);
        }
        if (hl.sourceUrl) {
          parts.push(`  ${t.plainText.sourceLabel} ${hl.sourceUrl}`);
        }
      }
    }

    // Reading & Watching List
    if (c.readingList && c.readingList.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.readingListHeading);
      parts.push('------------------------------------------------------------');

      for (const item of c.readingList) {
        const author = item.author ? `${t.plainText.byItemAuthorPrefix}${item.author}` : '';
        parts.push(`• ${item.title}${author}`);
        if (item.summary) {
          parts.push(`  ${item.summary}`);
        }
        if (item.url) {
          parts.push(`  ${t.plainText.linkLabel} ${item.url}`);
        }
      }
    }

    // Upcoming Events
    if (c.upcomingEvents && c.upcomingEvents.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.upcomingEventsHeading);
      parts.push('------------------------------------------------------------');

      for (const ev of c.upcomingEvents) {
        parts.push(`\n📅 ${ev.title} (${ev.date})`);
        if (ev.location) {
          parts.push(`  ${t.plainText.locationLinkLabel} ${ev.location}`);
        }
        if (ev.description) {
          parts.push(`  ${ev.description}`);
        }
        if (ev.url) {
          parts.push(`  ${t.plainText.detailsLabel} ${ev.url}`);
        }
      }
    }

    // Live Streams & Spaces
    if (c.liveStreams && c.liveStreams.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.liveStreamsHeading);
      parts.push('------------------------------------------------------------');

      for (const stream of c.liveStreams) {
        const statusLabel =
          stream.status === 'live'
            ? t.curatedFeed.streamStatusLive
            : stream.status === 'ended'
              ? t.curatedFeed.streamStatusEnded
              : stream.status === 'planned'
                ? t.curatedFeed.streamStatusPlanned
                : stream.status.toUpperCase();
        const statusBadge = `[${statusLabel.toUpperCase()}]`;
        parts.push(`• ${statusBadge} ${stream.title}`);
        if (stream.summary) {
          parts.push(`  ${stream.summary}`);
        }
        if (stream.url) {
          parts.push(`  ${t.plainText.watchListenLabel} ${stream.url}`);
        }
      }
    }

    // Community Polls
    if (c.communityPolls && c.communityPolls.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.communityPollsHeading);
      parts.push('------------------------------------------------------------');

      for (const poll of c.communityPolls) {
        parts.push(`\n📊 ${poll.question}`);
        for (const opt of poll.options) {
          parts.push(`  [ ] ${opt}`);
        }
        if (poll.url) {
          parts.push(`  ${t.curatedFeed.voteOnNostrCta}: ${poll.url}`);
        }
      }
    }

    // Open Source & Code Releases
    if (c.codeReleases && c.codeReleases.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.codeReleasesHeading);
      parts.push('------------------------------------------------------------');

      for (const code of c.codeReleases) {
        parts.push(`• ${code.repoName}`);
        if (code.description) {
          parts.push(`  ${code.description}`);
        }
        if (code.url) {
          parts.push(`  ${t.curatedFeed.repositoryCta}: ${code.url}`);
        }
      }
    }

    // Media Highlights
    if (c.mediaHighlights && c.mediaHighlights.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.mediaHighlightsHeading);
      parts.push('------------------------------------------------------------');

      for (const media of c.mediaHighlights) {
        const duration = media.duration ? ` [${media.duration}]` : '';
        parts.push(`• ${media.title}${duration}`);
        parts.push(`  ${media.description}`);
        const mediaTarget = media.noteUrl || media.url || media.mediaUrl;
        if (mediaTarget) {
          parts.push(`  ${t.common.readNote}: ${mediaTarget}`);
        }
      }
    }

    // Top Supporters
    if (c.topSupporters && c.topSupporters.length > 0) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.topSupportersHeading);
      parts.push('------------------------------------------------------------');

      for (const sup of c.topSupporters) {
        const comment = sup.comment ? ` — "${sup.comment}"` : '';
        parts.push(`• ${sup.name}: ${sup.totalSats.toLocaleString()} sats${comment}`);
      }
    }

    // Closing Thought
    if (c.closingThought) {
      parts.push('\n------------------------------------------------------------');
      parts.push(t.plainText.closingReflectionHeading);
      parts.push('------------------------------------------------------------');
      parts.push(c.closingThought);
    }
  } else if (context.rawHtmlContent) {
    parts.push('\n' + htmlToPlainText(context.rawHtmlContent));
  }

  // Footer & Compliance
  parts.push('\n============================================================');
  if (context.lightningAddress) {
    parts.push(`${t.plainText.zapTheAuthorLabel} ${context.lightningAddress}`);
  }
  if (context.creatorNpub) {
    parts.push(`Nostr: ${context.creatorNpub}`);
  }
  parts.push(`\n© ${context.currentYear} ${context.creatorName}. ${t.common.allRightsReserved}`);
  parts.push(`${t.common.unsubscribe}: ${context.unsubscribeUrl}`);
  if (context.managePreferencesUrl) {
    parts.push(`${t.common.managePreferences}: ${context.managePreferencesUrl}`);
  }

  return parts.join('\n');
}
