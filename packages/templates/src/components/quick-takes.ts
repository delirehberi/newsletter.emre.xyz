/**
 * Quick Takes Component
 * Renders short-form notes, curated takeaways, and category tags
 * styled specifically for each Hallmark design variant.
 */

import type { QuickTakeItem } from '@nostr-newsletter/core';
import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface QuickTakesOptions {
  quickTakes: QuickTakeItem[];
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  accentColor?: string;
  language?: string;
}

export function renderQuickTakes(options: QuickTakesOptions): string {
  const { quickTakes, variant = 'atelier', accentColor, language } = options;
  if (!quickTakes || quickTakes.length === 0) return '';
  const t = getTemplateTranslations(language);

  // 1. Terminal Signal Quick Takes (Dark Monospace / Cyber)
  if (variant === 'terminal') {
    const accent = accentColor || '#10b981';
    const items = quickTakes
      .map((take) => {
        const cat = take.category
          ? `<span style="color: ${accent}; font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700;">[${escapeHtml(
              take.category.toUpperCase()
            )}]</span> `
          : '';
        const author = take.authorName
          ? ` <span style="color: #64748b; font-size: 11px;">-- @${escapeHtml(
              take.authorName
            )}</span>`
          : '';
        const noteUrl = take.url
          ? sanitizeUrl(take.url)
          : take.originalNoteId
            ? sanitizeUrl(`https://primal.net/e/${take.originalNoteId}`)
            : undefined;
        const linkHtml = noteUrl
          ? ` <a href="${noteUrl}" style="color: #38bdf8; text-decoration: none; font-size: 11px; margin-left: 6px; font-weight: 700;">[${t.quickTakes.terminalReadNote} &rarr;]</a>`
          : '';

        return `
        <tr>
          <td style="padding: 12px 0; border-bottom: 1px solid #1e293b; font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.5; color: #cbd5e1;">
            <span style="color: #38bdf8;">&gt;</span> ${cat}${escapeHtml(take.summary)}${author}${linkHtml}
          </td>
        </tr>`;
      })
      .join('');

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0f172a; border: 1px solid #1e293b; border-radius: 8px; margin-bottom: 20px;" role="presentation">
      <tr>
        <td style="padding: 18px 20px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td style="padding-bottom: 12px; border-bottom: 1px solid #1e293b;">
                <h3 style="margin: 0; font-family: ui-monospace, monospace; font-size: 13px; font-weight: 700; color: ${accent}; text-transform: uppercase; letter-spacing: 0.08em;">
                  ${t.quickTakes.terminalSectionTitle}
                </h3>
              </td>
            </tr>
            ${items}
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 2. Bento Workbench Quick Takes (Modern-Minimal Card Modules)
  if (variant === 'bento') {
    const accent = accentColor || '#6366f1';
    const items = quickTakes
      .map((take) => {
        const cat = take.category
          ? `<span style="background-color: #eef2ff; color: ${accent}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 4px; margin-right: 6px; text-transform: uppercase;">${escapeHtml(
              take.category
            )}</span>`
          : '';
        const author = take.authorName
          ? ` <span style="color: #64748b; font-size: 12px;">${t.quickTakes.bentoViaPrefix}${escapeHtml(
              take.authorName
            )}${t.quickTakes.bentoViaSuffix}</span>`
          : '';
        const noteUrl = take.url
          ? sanitizeUrl(take.url)
          : take.originalNoteId
            ? sanitizeUrl(`https://primal.net/e/${take.originalNoteId}`)
            : undefined;
        const linkHtml = noteUrl
          ? ` <a href="${noteUrl}" style="color: ${accent}; text-decoration: none; font-size: 12px; font-weight: 600; margin-left: 6px;">${t.common.readNote} &rarr;</a>`
          : '';

        return `
        <tr>
          <td style="padding: 12px 0; border-bottom: 1px solid #f1f5f9; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; line-height: 1.5; color: #334155;">
            ${cat}${escapeHtml(take.summary)}${author}${linkHtml}
          </td>
        </tr>`;
      })
      .join('');

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(0,0,0,0.03);" role="presentation">
      <tr>
        <td style="padding: 20px 22px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td style="padding-bottom: 12px; border-bottom: 1px solid #f1f5f9;">
                <h3 style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; font-weight: 700; color: #0f172a;">
                  ${t.quickTakes.bentoSectionTitle}
                </h3>
              </td>
            </tr>
            ${items}
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 3. Riso Indie Quick Takes (Playful Tactile Print Zine)
  if (variant === 'riso') {
    const coral = '#f97316';
    const cobalt = accentColor || '#2563eb';
    const items = quickTakes
      .map((take) => {
        const cat = take.category
          ? `<span style="color: ${coral}; font-weight: 800; font-size: 12px;">#${escapeHtml(
              take.category
            )}</span> `
          : '';
        const author = take.authorName
          ? ` <span style="color: ${cobalt}; font-size: 12px; font-weight: 600;">— ${escapeHtml(
              take.authorName
            )}</span>`
          : '';
        const noteUrl = take.url
          ? sanitizeUrl(take.url)
          : take.originalNoteId
            ? sanitizeUrl(`https://primal.net/e/${take.originalNoteId}`)
            : undefined;
        const linkHtml = noteUrl
          ? ` <a href="${noteUrl}" style="color: ${cobalt}; text-decoration: underline; font-size: 12px; font-weight: 700; margin-left: 6px;">${t.common.readNote} &rarr;</a>`
          : '';

        return `
        <div style="background-color: #fff7ed; border-radius: 8px; padding: 12px 14px; margin-bottom: 10px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 1.5; color: #1e1b4b; border: 1px solid #ffedd5;">
          ${cat}${escapeHtml(take.summary)}${author}${linkHtml}
        </div>`;
      })
      .join('');

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 14px; margin-bottom: 24px;" role="presentation">
      <tr>
        <td style="padding: 20px 22px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td style="padding-bottom: 14px;">
                <h3 style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 17px; font-weight: 800; color: #1e1b4b;">
                  ${t.quickTakes.risoSectionTitle}
                </h3>
              </td>
            </tr>
            <tr>
              <td>
                ${items}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 4. Atelier Magazine Quick Takes (Default / Editorial Luxury Serif)
  const terracotta = accentColor || '#c2410c';
  const items = quickTakes
    .map((take) => {
      const cat = take.category
        ? `<strong style="color: ${terracotta}; text-transform: uppercase; font-size: 11px; letter-spacing: 0.08em;">[${escapeHtml(
            take.category.toUpperCase()
          )}]</strong> `
        : '';
      const author = take.authorName
        ? ` <span style="font-style: italic; color: #78716c;">— ${escapeHtml(
            take.authorName
          )}</span>`
        : '';
      const noteUrl = take.url
        ? sanitizeUrl(take.url)
        : take.originalNoteId
          ? sanitizeUrl(`https://primal.net/e/${take.originalNoteId}`)
          : undefined;
      const linkHtml = noteUrl
        ? ` <a href="${noteUrl}" style="color: ${terracotta}; text-decoration: underline; font-size: 13px; margin-left: 6px;">${t.common.readNote} &rarr;</a>`
        : '';

      return `
      <tr>
        <td style="padding: 12px 0; border-bottom: 1px solid #f5f5f4; font-family: Georgia, 'Times New Roman', serif; font-size: 15px; line-height: 1.6; color: #44403c;">
          ${cat}${escapeHtml(take.summary)}${author}${linkHtml}
        </td>
      </tr>`;
    })
    .join('');

  return `
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 32px;" role="presentation">
    <tr>
      <td style="padding-bottom: 8px;">
        <h3 style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; font-weight: 700; color: #1c1917; text-transform: uppercase; letter-spacing: 0.06em;">
          ${t.quickTakes.atelierSectionTitle}
        </h3>
      </td>
    </tr>
    ${items}
  </table>`;
}
