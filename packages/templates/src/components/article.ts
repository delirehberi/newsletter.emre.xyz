/**
 * Featured Article Component
 * Renders structured long-form article cards, key takeaways callout boxes, and read time chips
 * styled specifically for each Hallmark design variant.
 */

import type { FeaturedArticleItem } from '@nostr-newsletter/core';
import {
  escapeHtml,
  sanitizeUrl,
  formatReadingTime,
} from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface ArticleCardOptions {
  article: FeaturedArticleItem;
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  accentColor?: string;
  language?: string;
}

export function renderArticleCard(options: ArticleCardOptions): string {
  const { article, variant = 'atelier', accentColor = '#c2410c', language } = options;
  const t = getTemplateTranslations(language);
  const safeTitle = escapeHtml(article.title);
  const safeSummary = escapeHtml(article.summary).replace(/\n/g, '<br />');
  const readTime = formatReadingTime(article.readTimeMinutes || 3, language);
  const articleUrl = article.url ? sanitizeUrl(article.url) : undefined;
  const imageUrl = article.imageUrl ? sanitizeUrl(article.imageUrl) : undefined;

  // 1. Terminal Signal Article Card (Dark Monospace / Cyber)
  if (variant === 'terminal') {
    const accent = options.accentColor || '#10b981';
    const cyan = '#38bdf8';

    let takeawaysHtml = '';
    if (article.keyTakeaways && article.keyTakeaways.length > 0) {
      const items = article.keyTakeaways
        .map(
          (item) =>
            `<li style="margin-bottom: 6px; font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.5; color: #cbd5e1;">&gt; ${escapeHtml(
              item
            )}</li>`
        )
        .join('');

      takeawaysHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0b1120; border-left: 2px solid ${accent}; margin: 16px 0;" role="presentation">
        <tr>
          <td style="padding: 12px 14px;">
            <div style="font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: ${accent}; margin-bottom: 6px;">
              ${escapeHtml(t.article.terminalKeyFindings)}
            </div>
            <ul style="margin: 0; padding-left: 0; list-style-type: none;">
              ${items}
            </ul>
          </td>
        </tr>
      </table>`;
    }

    const imageHtml = imageUrl
      ? `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 14px;" role="presentation">
        <tr>
          <td>
            <img src="${imageUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; border-radius: 4px; display: block; border: 1px solid #1e293b;" />
          </td>
        </tr>
      </table>`
      : '';

    const linkHtml = articleUrl
      ? `
      <div style="margin-top: 14px;">
        <a href="${articleUrl}" style="display: inline-block; font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; color: ${cyan}; text-decoration: none;">
          [${escapeHtml(t.article.terminalReadArticle)} &rarr;]
        </a>
      </div>`
      : '';

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0f172a; border: 1px solid #1e293b; border-radius: 8px; margin-bottom: 20px;" role="presentation">
      <tr>
        <td style="padding: 20px;">
          ${imageHtml}
          <div style="font-family: ui-monospace, monospace; font-size: 11px; color: ${accent}; margin-bottom: 6px; letter-spacing: 0.06em;">
            ${escapeHtml(t.article.terminalReadTimePrefix)} ${escapeHtml(readTime.toUpperCase())}
          </div>
          <h2 style="margin: 0 0 10px 0; font-family: ui-monospace, monospace; font-size: 18px; line-height: 1.35; font-weight: 700; color: #f1f5f9;">
            ${articleUrl ? `<a href="${articleUrl}" style="color: #f1f5f9; text-decoration: none;">${safeTitle}</a>` : safeTitle}
          </h2>
          <div style="font-family: ui-monospace, monospace; font-size: 13px; line-height: 1.6; color: #94a3b8;">
            ${safeSummary}
          </div>
          ${takeawaysHtml}
          ${linkHtml}
        </td>
      </tr>
    </table>`;
  }

  // 2. Bento Workbench Article Card (Modern-Minimal Card Box)
  if (variant === 'bento') {
    const accent = options.accentColor || '#6366f1';

    let takeawaysHtml = '';
    if (article.keyTakeaways && article.keyTakeaways.length > 0) {
      const items = article.keyTakeaways
        .map(
          (item) =>
            `<li style="margin-bottom: 6px; font-size: 13px; line-height: 1.5; color: #334155;">${escapeHtml(
              item
            )}</li>`
        )
        .join('');

      takeawaysHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin: 16px 0;" role="presentation">
        <tr>
          <td style="padding: 14px 16px;">
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.05em; color: ${accent}; margin-bottom: 6px;">
              ${escapeHtml(t.article.bentoKeyInsights)}
            </div>
            <ul style="margin: 0; padding-left: 18px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
              ${items}
            </ul>
          </td>
        </tr>
      </table>`;
    }

    const imageHtml = imageUrl
      ? `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 14px;" role="presentation">
        <tr>
          <td>
            <img src="${imageUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; border-radius: 8px; display: block;" />
          </td>
        </tr>
      </table>`
      : '';

    const linkHtml = articleUrl
      ? `
      <div style="margin-top: 14px;">
        <a href="${articleUrl}" style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 600; color: ${accent}; text-decoration: none;">
          ${escapeHtml(t.common.readArticle)} &rarr;
        </a>
      </div>`
      : '';

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 20px; box-shadow: 0 1px 2px rgba(0, 0, 0, 0.04);" role="presentation">
      <tr>
        <td style="padding: 22px;">
          ${imageHtml}
          <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 8px;" role="presentation">
            <tr>
              <td align="left">
                <span style="background-color: #f1f5f9; color: #475569; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 4px; text-transform: uppercase;">
                  ${escapeHtml(t.article.bentoFeaturedBadge)}
                </span>
              </td>
              <td align="right" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; color: #64748b;">
                ${escapeHtml(readTime)}
              </td>
            </tr>
          </table>
          <h2 style="margin: 0 0 10px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 19px; line-height: 1.35; font-weight: 700; color: #0f172a;">
            ${articleUrl ? `<a href="${articleUrl}" style="color: #0f172a; text-decoration: none;">${safeTitle}</a>` : safeTitle}
          </h2>
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 1.6; color: #334155;">
            ${safeSummary}
          </div>
          ${takeawaysHtml}
          ${linkHtml}
        </td>
      </tr>
    </table>`;
  }

  // 3. Riso Indie Article Card (Playful Tactile Print Zine)
  if (variant === 'riso') {
    const cobalt = options.accentColor || '#2563eb';
    const coral = '#f97316';

    let takeawaysHtml = '';
    if (article.keyTakeaways && article.keyTakeaways.length > 0) {
      const items = article.keyTakeaways
        .map(
          (item) =>
            `<li style="margin-bottom: 6px; font-size: 14px; line-height: 1.5; color: #1e1b4b;">${escapeHtml(
              item
            )}</li>`
        )
        .join('');

      takeawaysHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #fff7ed; border-left: 3px solid ${coral}; border-radius: 6px; margin: 16px 0;" role="presentation">
        <tr>
          <td style="padding: 14px 16px;">
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 800; text-transform: uppercase; letter-spacing: 0.06em; color: ${coral}; margin-bottom: 6px;">
              ${escapeHtml(t.article.risoQuickPoints)}
            </div>
            <ul style="margin: 0; padding-left: 18px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;">
              ${items}
            </ul>
          </td>
        </tr>
      </table>`;
    }

    const imageHtml = imageUrl
      ? `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 14px;" role="presentation">
        <tr>
          <td>
            <img src="${imageUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; border-radius: 10px; display: block; border: 2px solid #1e1b4b;" />
          </td>
        </tr>
      </table>`
      : '';

    const linkHtml = articleUrl
      ? `
      <div style="margin-top: 14px;">
        <a href="${articleUrl}" style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 800; color: ${cobalt}; text-decoration: none;">
          ${escapeHtml(t.common.readArticle)} &rarr;
        </a>
      </div>`
      : '';

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 14px; margin-bottom: 24px;" role="presentation">
      <tr>
        <td style="padding: 22px;">
          ${imageHtml}
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; color: ${coral}; text-transform: uppercase; letter-spacing: 0.05em; margin-bottom: 6px;">
            ${escapeHtml(t.article.risoSpotlightBadge)} &bull; ${escapeHtml(readTime)}
          </div>
          <h2 style="margin: 0 0 10px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 20px; line-height: 1.35; font-weight: 800; color: #1e1b4b;">
            ${articleUrl ? `<a href="${articleUrl}" style="color: #1e1b4b; text-decoration: none;">${safeTitle}</a>` : safeTitle}
          </h2>
          <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.6; color: #334155;">
            ${safeSummary}
          </div>
          ${takeawaysHtml}
          ${linkHtml}
        </td>
      </tr>
    </table>`;
  }

  // 4. Atelier Magazine Article Card (Default / Editorial Luxury Serif)
  let takeawaysHtml = '';
  if (article.keyTakeaways && article.keyTakeaways.length > 0) {
    const items = article.keyTakeaways
      .map(
        (item) =>
          `<li style="margin-bottom: 6px; font-family: Georgia, 'Times New Roman', serif; font-size: 15px; line-height: 1.6; color: #44403c;">${escapeHtml(
            item
          )}</li>`
      )
      .join('');

    takeawaysHtml = `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f5f5f4; border-left: 3px solid ${accentColor}; margin: 18px 0;" role="presentation">
      <tr>
        <td style="padding: 14px 18px;">
          <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.08em; color: ${accentColor}; margin-bottom: 6px;">
            ${escapeHtml(t.article.atelierKeyTakeaways)}
          </div>
          <ul style="margin: 0; padding-left: 18px;">
            ${items}
          </ul>
        </td>
      </tr>
    </table>`;
  }

  const imageHtml = imageUrl
    ? `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 16px;" role="presentation">
      <tr>
        <td>
          <img src="${imageUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; border-radius: 4px; display: block; border: 1px solid #e7e5e4;" />
        </td>
      </tr>
    </table>`
    : '';

  const linkHtml = articleUrl
    ? `
    <div style="margin-top: 14px;">
      <a href="${articleUrl}" style="display: inline-block; font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: 700; color: ${accentColor}; text-decoration: underline;">
        ${escapeHtml(t.common.readArticle)} &rarr;
      </a>
    </div>`
    : '';

  return `
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 36px;" role="presentation">
    <tr>
      <td style="padding-bottom: 28px; border-bottom: 1px solid #e7e5e4;">
        ${imageHtml}
        <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 12px; font-style: italic; color: #78716c; margin-bottom: 6px;">
          ⏱️ ${escapeHtml(readTime)}
        </div>
        <h2 style="margin: 0 0 12px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 23px; line-height: 1.3; font-weight: 700; color: #1c1917;">
          ${articleUrl ? `<a href="${articleUrl}" style="color: #1c1917; text-decoration: none;">${safeTitle}</a>` : safeTitle}
        </h2>
        <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 16px; line-height: 1.7; color: #44403c;">
          ${safeSummary}
        </div>
        ${takeawaysHtml}
        ${linkHtml}
      </td>
    </tr>
  </table>`;
}
