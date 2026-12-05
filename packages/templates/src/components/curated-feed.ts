/**
 * Curated Feed Component (Hallmark Design System)
 * Renders reading lists, upcoming events, live streams, polls, and code releases.
 */

import type {
  CuratedReadingItem,
  UpcomingEventItem,
  LiveStreamItem,
  CommunityPollItem,
  CodeReleaseItem,
} from '@nostr-newsletter/core';
import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface RenderCuratedFeedOptions {
  readingList?: CuratedReadingItem[];
  upcomingEvents?: UpcomingEventItem[];
  liveStreams?: LiveStreamItem[];
  communityPolls?: CommunityPollItem[];
  codeReleases?: CodeReleaseItem[];
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  accentColor?: string;
  language?: string;
}

export function renderCuratedFeed({
  readingList = [],
  upcomingEvents = [],
  liveStreams = [],
  communityPolls = [],
  codeReleases = [],
  variant = 'atelier',
  accentColor = '#c2410c',
  language,
}: RenderCuratedFeedOptions): string {
  const sections: string[] = [];
  const t = getTemplateTranslations(language);

  // 1. Reading & Watch List
  if (readingList && readingList.length > 0) {
    const listHtml = readingList
      .map((item) => {
        const title = escapeHtml(item.title || t.curatedFeed.defaultReadingItemTitle);
        const summary = item.summary ? escapeHtml(item.summary) : '';
        const author = item.author ? escapeHtml(item.author) : '';
        const url = item.url ? sanitizeUrl(item.url) : '';

        return `
        <div style="margin-bottom: 12px; padding-bottom: 10px; border-bottom: 1px dashed ${variant === 'terminal' ? '#1e293b' : '#e2e8f0'};">
          <div style="font-weight: 600; font-size: 14px; margin-bottom: 3px;">
            ${url ? `<a href="${url}" style="color: ${accentColor}; text-decoration: underline;">${title}</a>` : title}
            ${author ? `<span style="font-weight: 400; font-size: 12px; opacity: 0.75;"> &mdash; ${author}</span>` : ''}
          </div>
          ${summary ? `<div style="font-size: 13px; line-height: 1.5; opacity: 0.85;">${summary}</div>` : ''}
        </div>`;
      })
      .join('\n');

    sections.push(`
      <div style="margin-bottom: 24px;">
        <h4 style="margin: 0 0 12px 0; font-size: 16px; font-weight: 700;">${t.curatedFeed.readingListTitle}</h4>
        ${listHtml}
      </div>`);
  }

  // 2. Upcoming Events
  if (upcomingEvents && upcomingEvents.length > 0) {
    const eventsHtml = upcomingEvents
      .map((ev) => {
        const title = escapeHtml(ev.title || t.curatedFeed.defaultEventItemTitle);
        const date = escapeHtml(ev.date || '');
        const location = ev.location ? escapeHtml(ev.location) : '';
        const desc = ev.description ? escapeHtml(ev.description) : '';
        const url = ev.url ? sanitizeUrl(ev.url) : '';

        return `
        <div style="background-color: ${variant === 'terminal' ? '#0b1329' : variant === 'bento' ? '#f8fafc' : '#ffffff'}; border: 1px solid ${variant === 'terminal' ? '#1e293b' : '#e2e8f0'}; border-radius: 8px; padding: 12px 14px; margin-bottom: 10px;">
          <div style="font-weight: 700; font-size: 14px; margin-bottom: 2px;">
            📅 ${title}
          </div>
          <div style="font-size: 12px; font-weight: 600; color: ${accentColor}; margin-bottom: 4px;">
            ${date}${location ? ` &bull; ${location}` : ''}
          </div>
          ${desc ? `<div style="font-size: 13px; line-height: 1.5; margin-bottom: 6px;">${desc}</div>` : ''}
          ${url ? `<div><a href="${url}" style="font-size: 12px; font-weight: 600; color: ${accentColor};">${t.curatedFeed.eventDetailsCta} &rarr;</a></div>` : ''}
        </div>`;
      })
      .join('\n');

    sections.push(`
      <div style="margin-bottom: 24px;">
        <h4 style="margin: 0 0 12px 0; font-size: 16px; font-weight: 700;">${t.curatedFeed.upcomingEventsTitle}</h4>
        ${eventsHtml}
      </div>`);
  }

  // 3. Live Streams & Spaces
  if (liveStreams && liveStreams.length > 0) {
    const streamsHtml = liveStreams
      .map((ls) => {
        const title = escapeHtml(ls.title || t.curatedFeed.defaultStreamItemTitle);
        const status = ls.status || 'live';
        const statusLabel =
          status === 'live'
            ? t.curatedFeed.streamStatusLive
            : status === 'ended'
              ? t.curatedFeed.streamStatusEnded
              : status === 'planned'
                ? t.curatedFeed.streamStatusPlanned
                : escapeHtml(status);
        const summary = ls.summary ? escapeHtml(ls.summary) : '';
        const url = ls.url ? sanitizeUrl(ls.url) : '';

        const badgeColor = status === 'live' ? '#ef4444' : status === 'ended' ? '#64748b' : '#3b82f6';
        return `
        <div style="margin-bottom: 12px; padding: 12px; border-radius: 6px; border: 1px solid ${variant === 'terminal' ? '#1e293b' : '#e2e8f0'};">
          <div style="margin-bottom: 4px;">
            <span style="background-color: ${badgeColor}; color: #ffffff; font-size: 10px; font-weight: 700; padding: 2px 6px; border-radius: 4px; text-transform: uppercase;">
              ${statusLabel}
            </span>
            <strong style="margin-left: 6px; font-size: 14px;">${title}</strong>
          </div>
          ${summary ? `<div style="font-size: 13px; line-height: 1.5; margin-top: 4px;">${summary}</div>` : ''}
          ${url ? `<div style="margin-top: 6px;"><a href="${url}" style="font-size: 12px; color: ${accentColor}; font-weight: 600;">${t.curatedFeed.watchReplayCta} &rarr;</a></div>` : ''}
        </div>`;
      })
      .join('\n');

    sections.push(`
      <div style="margin-bottom: 24px;">
        <h4 style="margin: 0 0 12px 0; font-size: 16px; font-weight: 700;">${t.curatedFeed.liveStreamsTitle}</h4>
        ${streamsHtml}
      </div>`);
  }

  // 4. Community Polls
  if (communityPolls && communityPolls.length > 0) {
    const pollsHtml = communityPolls
      .map((poll) => {
        const question = escapeHtml(poll.question || t.curatedFeed.defaultPollQuestion);
        const url = poll.url ? sanitizeUrl(poll.url) : '';
        const optionsHtml = poll.options
          .map((opt) => `<li style="margin-bottom: 4px; font-size: 13px;">${escapeHtml(opt)}</li>`)
          .join('');

        return `
        <div style="background-color: ${variant === 'terminal' ? '#0b1329' : '#f8fafc'}; border: 1px solid ${variant === 'terminal' ? '#1e293b' : '#e2e8f0'}; border-radius: 8px; padding: 14px; margin-bottom: 12px;">
          <div style="font-weight: 700; font-size: 14px; margin-bottom: 8px;">📊 ${question}</div>
          <ul style="margin: 0 0 8px 18px; padding: 0;">
            ${optionsHtml}
          </ul>
          ${url ? `<div><a href="${url}" style="font-size: 12px; font-weight: 600; color: ${accentColor};">${t.curatedFeed.voteOnNostrCta} &rarr;</a></div>` : ''}
        </div>`;
      })
      .join('\n');

    sections.push(`
      <div style="margin-bottom: 24px;">
        <h4 style="margin: 0 0 12px 0; font-size: 16px; font-weight: 700;">${t.curatedFeed.communityPollsTitle}</h4>
        ${pollsHtml}
      </div>`);
  }

  // 5. Code Releases
  if (codeReleases && codeReleases.length > 0) {
    const codeHtml = codeReleases
      .map((code) => {
        const name = escapeHtml(code.repoName || t.curatedFeed.defaultProjectName);
        const desc = code.description ? escapeHtml(code.description) : '';
        const url = code.url ? sanitizeUrl(code.url) : '';

        return `
        <div style="margin-bottom: 10px; padding: 10px 12px; background-color: ${variant === 'terminal' ? '#0b1329' : '#f8fafc'}; border-radius: 6px; border: 1px solid ${variant === 'terminal' ? '#1e293b' : '#e2e8f0'};">
          <div style="font-weight: 700; font-size: 13px; font-family: ui-monospace, monospace;">
            📦 ${name}
          </div>
          ${desc ? `<div style="font-size: 12px; line-height: 1.5; margin-top: 4px;">${desc}</div>` : ''}
          ${url ? `<div style="margin-top: 6px;"><a href="${url}" style="font-size: 11px; font-family: ui-monospace, monospace; color: ${accentColor}; font-weight: 600;">${t.curatedFeed.repositoryCta} &rarr;</a></div>` : ''}
        </div>`;
      })
      .join('\n');

    sections.push(`
      <div style="margin-bottom: 24px;">
        <h4 style="margin: 0 0 12px 0; font-size: 16px; font-weight: 700;">${t.curatedFeed.codeReleasesTitle}</h4>
        ${codeHtml}
      </div>`);
  }

  return sections.join('\n');
}
