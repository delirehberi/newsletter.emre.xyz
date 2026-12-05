/**
 * Media Highlights Component
 * Displays rich embeds, thumbnails, play buttons, and duration tags
 * styled specifically for each Hallmark design variant.
 */

import type { MediaHighlightItem } from '@nostr-newsletter/core';
import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface MediaHighlightsOptions {
  mediaHighlights: MediaHighlightItem[];
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  accentColor?: string;
  language?: string;
}

export function renderMediaHighlights(options: MediaHighlightsOptions): string {
  const { mediaHighlights, variant = 'atelier', accentColor, language } = options;
  if (!mediaHighlights || mediaHighlights.length === 0) return '';
  const t = getTemplateTranslations(language);

  // 1. Terminal Signal Media Highlights
  if (variant === 'terminal') {
    const accent = accentColor || '#10b981';
    const cyan = '#38bdf8';

    const cards = mediaHighlights
      .map((item) => {
        const safeTitle = escapeHtml(item.title);
        const safeDesc = escapeHtml(item.description);
        const targetUrl = sanitizeUrl(item.noteUrl || item.url || item.mediaUrl);
        const thumbUrl = item.thumbnailUrl ? sanitizeUrl(item.thumbnailUrl) : undefined;
        const durationTag = item.duration
          ? `<span style="background-color: #0b1120; border: 1px solid #1e293b; color: ${accent}; font-family: ui-monospace, monospace; font-size: 10px; padding: 2px 6px; border-radius: 2px; margin-left: 6px;">[${escapeHtml(
              item.duration
            )}]</span>`
          : '';

        const typeIcon =
          item.type === 'audio'
            ? t.media.terminalAudioBadge
            : item.type === 'image'
              ? t.media.terminalImageBadge
              : t.media.terminalVideoBadge;

        return `
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0b1120; border: 1px solid #1e293b; border-radius: 6px; margin-bottom: 12px; overflow: hidden;" role="presentation">
          ${
            thumbUrl
              ? `<tr>
                  <td>
                    <a href="${targetUrl}">
                      <img src="${thumbUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; display: block; border-bottom: 1px solid #1e293b;" />
                    </a>
                  </td>
                </tr>`
              : ''
          }
          <tr>
            <td style="padding: 14px 16px;">
              <div style="font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: ${accent}; text-transform: uppercase; margin-bottom: 4px;">
                ${typeIcon} ${durationTag}
              </div>
              <h4 style="margin: 0 0 6px 0; font-family: ui-monospace, monospace; font-size: 14px; font-weight: 700; color: #f1f5f9;">
                <a href="${targetUrl}" style="color: #f1f5f9; text-decoration: none;">${safeTitle}</a>
              </h4>
              <p style="margin: 0 0 10px 0; font-family: ui-monospace, monospace; font-size: 12px; line-height: 1.5; color: #94a3b8;">
                ${safeDesc}
              </p>
              <a href="${targetUrl}" style="display: inline-block; font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: ${cyan}; text-decoration: none;">
                [${t.media.terminalReadNote} &rarr;]
              </a>
            </td>
          </tr>
        </table>`;
      })
      .join('');

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 24px;" role="presentation">
      <tr>
        <td style="padding-bottom: 10px;">
          <h3 style="margin: 0; font-family: ui-monospace, monospace; font-size: 13px; font-weight: 700; color: ${accent}; text-transform: uppercase; letter-spacing: 0.08em;">
            ${t.media.terminalSectionTitle}
          </h3>
        </td>
      </tr>
      <tr>
        <td>
          ${cards}
        </td>
      </tr>
    </table>`;
  }

  // 2. Bento Workbench Media Highlights
  if (variant === 'bento') {
    const accent = accentColor || '#6366f1';
    const cards = mediaHighlights
      .map((item) => {
        const safeTitle = escapeHtml(item.title);
        const safeDesc = escapeHtml(item.description);
        const targetUrl = sanitizeUrl(item.noteUrl || item.url || item.mediaUrl);
        const thumbUrl = item.thumbnailUrl ? sanitizeUrl(item.thumbnailUrl) : undefined;
        const durationTag = item.duration
          ? `<span style="background-color: #0f172a; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 600; padding: 2px 6px; border-radius: 4px; margin-left: 6px;">⏱️ ${escapeHtml(
              item.duration
            )}</span>`
          : '';

        const typeIcon =
          item.type === 'audio'
            ? t.media.bentoAudioBadge
            : item.type === 'image'
              ? t.media.bentoImageBadge
              : t.media.bentoVideoBadge;

        return `
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 14px; overflow: hidden; box-shadow: 0 1px 2px rgba(0,0,0,0.03);" role="presentation">
          ${
            thumbUrl
              ? `<tr>
                  <td>
                    <a href="${targetUrl}">
                      <img src="${thumbUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; display: block; border-bottom: 1px solid #e2e8f0;" />
                    </a>
                  </td>
                </tr>`
              : ''
          }
          <tr>
            <td style="padding: 16px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; color: #64748b; text-transform: uppercase; margin-bottom: 4px;">
                ${typeIcon} ${durationTag}
              </div>
              <h4 style="margin: 0 0 6px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 700; color: #0f172a;">
                <a href="${targetUrl}" style="color: #0f172a; text-decoration: none;">${safeTitle}</a>
              </h4>
              <p style="margin: 0 0 12px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; line-height: 1.5; color: #475569;">
                ${safeDesc}
              </p>
              <a href="${targetUrl}" style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 600; color: ${accent}; text-decoration: none;">
                ${t.common.readNote} &rarr;
              </a>
            </td>
          </tr>
        </table>`;
      })
      .join('');

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 24px;" role="presentation">
      <tr>
        <td style="padding-bottom: 10px;">
          <h3 style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 700; color: #0f172a;">
            ${t.media.bentoSectionTitle}
          </h3>
        </td>
      </tr>
      <tr>
        <td>
          ${cards}
        </td>
      </tr>
    </table>`;
  }

  // 3. Riso Indie Media Highlights
  if (variant === 'riso') {
    const cobalt = accentColor || '#2563eb';
    const coral = '#f97316';
    const cards = mediaHighlights
      .map((item) => {
        const safeTitle = escapeHtml(item.title);
        const safeDesc = escapeHtml(item.description);
        const targetUrl = sanitizeUrl(item.noteUrl || item.url || item.mediaUrl);
        const thumbUrl = item.thumbnailUrl ? sanitizeUrl(item.thumbnailUrl) : undefined;
        const durationTag = item.duration
          ? `<span style="background-color: #fff7ed; color: ${coral}; border: 1px solid #ffedd5; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 10px; font-weight: 800; padding: 2px 6px; border-radius: 4px; margin-left: 6px;">⏱️ ${escapeHtml(
              item.duration
            )}</span>`
          : '';

        const typeIcon =
          item.type === 'audio'
            ? t.media.risoAudioBadge
            : item.type === 'image'
              ? t.media.risoImageBadge
              : t.media.risoVideoBadge;

        return `
        <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 12px; margin-bottom: 14px; overflow: hidden;" role="presentation">
          ${
            thumbUrl
              ? `<tr>
                  <td>
                    <a href="${targetUrl}">
                      <img src="${thumbUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; display: block; border-bottom: 2px dashed #cbd5e1;" />
                    </a>
                  </td>
                </tr>`
              : ''
          }
          <tr>
            <td style="padding: 16px;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 800; color: ${coral}; text-transform: uppercase; margin-bottom: 4px;">
                ${typeIcon} ${durationTag}
              </div>
              <h4 style="margin: 0 0 6px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 16px; font-weight: 800; color: #1e1b4b;">
                <a href="${targetUrl}" style="color: #1e1b4b; text-decoration: none;">${safeTitle}</a>
              </h4>
              <p style="margin: 0 0 12px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; line-height: 1.5; color: #475569;">
                ${safeDesc}
              </p>
              <a href="${targetUrl}" style="display: inline-block; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 800; color: ${cobalt}; text-decoration: none;">
                ${t.common.readNote} &rarr;
              </a>
            </td>
          </tr>
        </table>`;
      })
      .join('');

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 28px;" role="presentation">
      <tr>
        <td style="padding-bottom: 12px;">
          <h3 style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 17px; font-weight: 800; color: #1e1b4b;">
            ${t.media.risoSectionTitle}
          </h3>
        </td>
      </tr>
      <tr>
        <td>
          ${cards}
        </td>
      </tr>
    </table>`;
  }

  // 4. Atelier Magazine Media Highlights (Default / Editorial Luxury Serif)
  const terracotta = accentColor || '#c2410c';
  const cards = mediaHighlights
    .map((item) => {
      const safeTitle = escapeHtml(item.title);
      const safeDesc = escapeHtml(item.description);
      const targetUrl = sanitizeUrl(item.noteUrl || item.url || item.mediaUrl);
      const thumbUrl = item.thumbnailUrl ? sanitizeUrl(item.thumbnailUrl) : undefined;
      const durationTag = item.duration
        ? `<span style="color: #78716c; font-style: italic; font-size: 12px; margin-left: 6px;">(${escapeHtml(
            item.duration
          )})</span>`
        : '';

      return `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f5f5f4; border: 1px solid #e7e5e4; border-radius: 4px; margin-bottom: 14px; overflow: hidden;" role="presentation">
        ${
          thumbUrl
            ? `<tr>
                <td>
                  <a href="${targetUrl}">
                    <img src="${thumbUrl}" alt="${safeTitle}" width="560" style="width: 100%; max-width: 560px; height: auto; display: block; border-bottom: 1px solid #e7e5e4;" />
                  </a>
                </td>
              </tr>`
            : ''
        }
        <tr>
          <td style="padding: 16px 18px;">
            <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 11px; font-weight: 700; color: ${terracotta}; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 4px;">
              ${item.type === 'audio' ? t.media.atelierAudioEssay : t.media.atelierRecordedLecture} ${durationTag}
            </div>
            <h4 style="margin: 0 0 6px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; font-weight: 700; color: #1c1917;">
              <a href="${targetUrl}" style="color: #1c1917; text-decoration: none;">${safeTitle}</a>
            </h4>
            <p style="margin: 0 0 12px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 14px; line-height: 1.6; color: #57534e;">
              ${safeDesc}
            </p>
            <a href="${targetUrl}" style="display: inline-block; font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: 700; color: ${terracotta}; text-decoration: underline;">
              ${t.common.readNote} &rarr;
            </a>
          </td>
        </tr>
      </table>`;
    })
    .join('');

  return `
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 32px;" role="presentation">
    <tr>
      <td style="padding-bottom: 12px;">
        <h3 style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; font-weight: 700; color: #1c1917; text-transform: uppercase; letter-spacing: 0.06em;">
          ${t.media.atelierSectionTitle}
        </h3>
      </td>
    </tr>
    <tr>
      <td>
        ${cards}
      </td>
    </tr>
  </table>`;
}
