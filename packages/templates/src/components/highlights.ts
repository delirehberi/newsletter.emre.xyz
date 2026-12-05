/**
 * Highlight & Quote Block Component (Hallmark Design System)
 * Renders stylized quotes, text passages, and curator reflections.
 */

import type { HighlightQuoteItem } from '@nostr-newsletter/core';
import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface RenderHighlightsOptions {
  highlights: HighlightQuoteItem[];
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  accentColor?: string;
  language?: string;
}

export function renderHighlights({
  highlights,
  variant = 'atelier',
  accentColor = '#c2410c',
  language,
}: RenderHighlightsOptions): string {
  if (!highlights || highlights.length === 0) return '';
  const t = getTemplateTranslations(language);

  const itemsHtml = highlights
    .map((hl) => {
      const quoteText = escapeHtml(hl.quote || '').replace(/\n/g, '<br />');
      const author = hl.author ? escapeHtml(hl.author) : '';
      const sourceTitle = hl.sourceTitle ? escapeHtml(hl.sourceTitle) : '';
      const comment = hl.comment ? escapeHtml(hl.comment) : '';
      const sourceUrl = hl.sourceUrl ? sanitizeUrl(hl.sourceUrl) : '';

      if (variant === 'terminal') {
        return `
        <div style="background-color: #0b1329; border-left: 3px solid #10b981; border: 1px solid #1e293b; border-left-width: 3px; border-left-color: #10b981; padding: 14px 16px; margin-bottom: 14px; border-radius: 4px;">
          <div style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 13px; line-height: 1.6; color: #f8fafc; font-style: italic;">
            &ldquo;${quoteText}&rdquo;
          </div>
          ${author || sourceTitle ? `
          <div style="margin-top: 8px; font-family: ui-monospace, monospace; font-size: 11px; color: #10b981;">
            // ${author ? author : ''} ${sourceTitle ? `&mdash; ${sourceTitle}` : ''}
          </div>` : ''}
          ${comment ? `
          <div style="margin-top: 6px; font-family: ui-monospace, monospace; font-size: 12px; color: #94a3b8; border-top: 1px dashed #1e293b; padding-top: 6px;">
            &gt; ${comment}
          </div>` : ''}
          ${sourceUrl ? `
          <div style="margin-top: 8px;">
            <a href="${sourceUrl}" style="color: #38bdf8; font-family: ui-monospace, monospace; font-size: 11px; text-decoration: underline;">${t.highlights.terminalViewSource} &rarr;</a>
          </div>` : ''}
        </div>`;
      }

      if (variant === 'bento') {
        return `
        <div style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; padding: 18px; margin-bottom: 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.03);">
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.6; color: #0f172a; font-weight: 500;">
            &ldquo;${quoteText}&rdquo;
          </div>
          ${author || sourceTitle ? `
          <div style="margin-top: 8px; font-family: -apple-system, sans-serif; font-size: 12px; color: #64748b;">
            &mdash; <strong>${author || t.highlights.bentoDefaultSource}</strong> ${sourceTitle ? `(${sourceTitle})` : ''}
          </div>` : ''}
          ${comment ? `
          <div style="margin-top: 8px; background-color: #f8fafc; border-radius: 8px; padding: 10px; font-family: -apple-system, sans-serif; font-size: 13px; color: #475569;">
            💡 ${comment}
          </div>` : ''}
          ${sourceUrl ? `
          <div style="margin-top: 10px;">
            <a href="${sourceUrl}" style="color: ${accentColor}; font-family: -apple-system, sans-serif; font-size: 12px; font-weight: 600; text-decoration: none;">${t.highlights.bentoReadOriginal} &rarr;</a>
          </div>` : ''}
        </div>`;
      }

      if (variant === 'riso') {
        return `
        <div style="background-color: #ffffff; border: 2px dashed #1e1b4b; border-radius: 8px; padding: 16px; margin-bottom: 14px;">
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.6; color: #1e1b4b; font-weight: 600;">
            &ldquo;${quoteText}&rdquo;
          </div>
          ${author || sourceTitle ? `
          <div style="margin-top: 8px; font-family: -apple-system, sans-serif; font-size: 12px; color: #e11d48; font-weight: 700;">
            &bull; ${author} ${sourceTitle ? `&mdash; ${sourceTitle}` : ''}
          </div>` : ''}
          ${comment ? `
          <div style="margin-top: 8px; font-family: -apple-system, sans-serif; font-size: 13px; color: #4b5563;">
            ${t.highlights.risoNotePrefix} ${comment}
          </div>` : ''}
          ${sourceUrl ? `
          <div style="margin-top: 8px;">
            <a href="${sourceUrl}" style="color: #2563eb; font-family: -apple-system, sans-serif; font-size: 12px; font-weight: 700; text-decoration: underline;">${t.highlights.risoOpenSource} &rarr;</a>
          </div>` : ''}
        </div>`;
      }

      // Atelier (Default Literary Serif)
      return `
      <div style="border-left: 3px solid ${accentColor}; padding-left: 18px; margin-bottom: 20px;">
        <blockquote style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.7; color: #1c1917; font-style: italic;">
          &ldquo;${quoteText}&rdquo;
        </blockquote>
        ${author || sourceTitle ? `
        <div style="margin-top: 8px; font-family: Georgia, serif; font-size: 13px; color: #78716c;">
          &mdash; ${author ? `<strong>${author}</strong>` : ''} ${sourceTitle ? `, <em>${sourceTitle}</em>` : ''}
        </div>` : ''}
        ${comment ? `
        <div style="margin-top: 8px; font-family: Georgia, serif; font-size: 14px; line-height: 1.6; color: #57534e;">
          ${comment}
        </div>` : ''}
        ${sourceUrl ? `
        <div style="margin-top: 6px;">
          <a href="${sourceUrl}" style="color: ${accentColor}; font-family: Georgia, serif; font-size: 13px; text-decoration: underline;">${t.highlights.atelierSourceArticle} &rarr;</a>
        </div>` : ''}
      </div>`;
    })
    .join('\n');

  let sectionTitle = t.highlights.defaultSectionTitle;
  if (variant === 'terminal') sectionTitle = t.highlights.terminalSectionTitle;
  if (variant === 'riso') sectionTitle = t.highlights.risoSectionTitle;

  return `
  <div class="highlights-section" style="margin-bottom: 28px;">
    <h3 style="margin: 0 0 16px 0; font-size: 18px; font-weight: 700; letter-spacing: -0.01em;">${sectionTitle}</h3>
    ${itemsHtml}
  </div>`;
}
