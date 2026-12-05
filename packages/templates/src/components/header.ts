/**
 * Email Header Component
 * Flexible header blocks for the 4 Hallmark template aesthetics:
 * - Atelier Magazine (Editorial Luxury Serif)
 * - Terminal Signal (Atmospheric Sovereign Monospace)
 * - Bento Workbench (Modern-Minimal Modular Sans)
 * - Riso Indie (Playful Tactile Print Zine)
 */

import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';
import { formatEditionCode } from '../compiler/edition';
import { getTemplateTranslations, formatLocalizedDate } from '../compiler/i18n';

export interface HeaderOptions {
  creatorName: string;
  creatorAvatar?: string;
  creatorNpub?: string;
  creatorNip05?: string;
  editionNumber?: number | string;
  editionCode?: string;
  dateFormatted?: string;
  issueDate?: Date | string | number;
  language?: string;
  issueTitle: string;
  issueSubtitle?: string;
  accentColor?: string;
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
}

export function renderHeader(options: HeaderOptions): string {
  const t = getTemplateTranslations(options.language);
  const cleanCreator =
    options.creatorName &&
    !options.creatorName.startsWith('npub1') &&
    !options.creatorName.startsWith('nprofile1') &&
    options.creatorName !== 'Nostr Creator'
      ? options.creatorName
      : options.creatorNip05 || t.common.defaultCreatorName;
  const safeCreator = escapeHtml(cleanCreator);
  const safeTitle = escapeHtml(options.issueTitle);
  const safeSubtitle = options.issueSubtitle ? escapeHtml(options.issueSubtitle) : '';
  const localizedDate = options.dateFormatted
    ? formatLocalizedDate(options.dateFormatted, options.language)
    : options.issueDate
      ? formatLocalizedDate(options.issueDate, options.language)
      : '';
  const safeDate = localizedDate ? escapeHtml(localizedDate) : '';
  const editionCode =
    options.editionCode ||
    formatEditionCode(options.issueDate ?? options.dateFormatted, options.editionNumber);
  const safeEdition = escapeHtml(editionCode);
  const variant = options.variant || 'atelier';

  // 1. Terminal Signal Header (Atmospheric Dark / Monospace)
  if (variant === 'terminal') {
    const accent = options.accentColor || '#10b981';
    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0b1120; border: 1px solid #1e293b; border-radius: 8px; margin-bottom: 28px;" role="presentation">
      <tr>
        <td style="padding: 20px 24px; border-bottom: 1px solid #1e293b;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td align="left" style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; color: ${accent}; letter-spacing: 0.08em; text-transform: uppercase;">
                // ${escapeHtml(t.header.terminalDispatchPrefix)}_${safeEdition} &bull; ${escapeHtml(t.header.terminalStatusActive)}
              </td>
              ${safeDate ? `<td align="right" style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 11px; color: #64748b;">${safeDate}</td>` : ''}
            </tr>
          </table>
        </td>
      </tr>
      <tr>
        <td style="padding: 24px;">
          <h1 style="margin: 0 0 10px 0; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 24px; line-height: 1.3; font-weight: 700; color: #f8fafc; letter-spacing: -0.01em;">
            ${safeTitle}
          </h1>
          ${safeSubtitle ? `<p style="margin: 0 0 16px 0; font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 14px; line-height: 1.5; color: #94a3b8;">&gt; ${safeSubtitle}</p>` : ''}
          <table border="0" cellpadding="0" cellspacing="0" role="presentation">
            <tr>
              ${options.creatorAvatar ? `<td style="padding-right: 10px;"><img src="${sanitizeUrl(options.creatorAvatar)}" width="28" height="28" style="border-radius: 4px; width: 28px; height: 28px; display: block; border: 1px solid #334155;" alt="${safeCreator}" /></td>` : ''}
              <td style="font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; font-size: 12px; color: #64748b;">
                ${escapeHtml(t.header.terminalNodeLabel)} <span style="color: #cbd5e1;">${safeCreator}</span>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 2. Bento Workbench Header (Modern-Minimal Modular Sans)
  if (variant === 'bento') {
    const accent = options.accentColor || '#6366f1';
    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 14px; margin-bottom: 24px;" role="presentation">
      <tr>
        <td style="padding: 28px 24px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 14px;" role="presentation">
            <tr>
              <td align="left">
                <span style="display: inline-block; background-color: #eef2ff; color: ${accent}; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 700; padding: 4px 10px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.05em; border: 1px solid #e0e7ff;">
                  ${escapeHtml(t.common.editionLabel)} ${safeEdition}
                </span>
              </td>
              ${safeDate ? `<td align="right" style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; color: #64748b; font-weight: 500;">${safeDate}</td>` : ''}
            </tr>
          </table>
          <h1 style="margin: 0 0 10px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 26px; line-height: 1.3; font-weight: 800; color: #0f172a; letter-spacing: -0.02em;">
            ${safeTitle}
          </h1>
          ${safeSubtitle ? `<p style="margin: 0 0 18px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.55; color: #475569;">${safeSubtitle}</p>` : ''}
          <table border="0" cellpadding="0" cellspacing="0" role="presentation" style="width: 100%;">
            <tr>
              <td align="left" style="border-top: 1px solid #f1f5f9; padding-top: 14px;">
                <table border="0" cellpadding="0" cellspacing="0" role="presentation">
                  <tr>
                    ${options.creatorAvatar ? `<td style="padding-right: 10px;"><img src="${sanitizeUrl(options.creatorAvatar)}" width="32" height="32" style="border-radius: 50%; width: 32px; height: 32px; display: block; border: 1px solid #e2e8f0;" alt="${safeCreator}" /></td>` : ''}
                    <td style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; color: #64748b;">
                      ${escapeHtml(t.header.bentoCuratedByPrefix)}<strong style="color: #0f172a;">${safeCreator}</strong>${escapeHtml(t.header.bentoCuratedBySuffix)}
                    </td>
                  </tr>
                </table>
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 3. Riso Indie Header (Playful Tactile Print Zine)
  if (variant === 'riso') {
    const accent = options.accentColor || '#2563eb';
    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 16px; margin-bottom: 28px;" role="presentation">
      <tr>
        <td style="padding: 28px 24px; text-align: center;" align="center">
          ${options.creatorAvatar ? `
          <div style="margin-bottom: 14px;">
            <img src="${sanitizeUrl(options.creatorAvatar)}" width="56" height="56" style="border-radius: 50%; width: 56px; height: 56px; display: inline-block; border: 2px solid ${accent};" alt="${safeCreator}" />
          </div>` : ''}
          <div style="display: inline-block; background-color: #fff7ed; border: 1px solid #ffedd5; color: #ea580c; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 11px; font-weight: 800; padding: 4px 12px; border-radius: 9999px; text-transform: uppercase; letter-spacing: 0.08em; margin-bottom: 12px;">
            ★ ${safeCreator} &bull; ${safeEdition} ★
          </div>
          <h1 style="margin: 0 0 10px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 26px; line-height: 1.25; font-weight: 800; color: #1e1b4b; letter-spacing: -0.01em;">
            ${safeTitle}
          </h1>
          ${safeSubtitle ? `<p style="margin: 0 auto; max-width: 480px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; line-height: 1.55; color: #475569;">${safeSubtitle}</p>` : ''}
          ${safeDate ? `<div style="margin-top: 14px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 600; color: #94a3b8;">${safeDate}</div>` : ''}
        </td>
      </tr>
    </table>`;
  }

  // 4. Atelier Magazine Header (Default / Editorial Luxury Serif)
  const terracotta = options.accentColor || '#c2410c';
  return `
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 32px;" role="presentation">
    <tr>
      <td style="padding-bottom: 14px; border-bottom: 1px solid #e7e5e4;">
        <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
          <tr>
            <td align="left" style="font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: 700; color: ${terracotta}; text-transform: uppercase; letter-spacing: 0.12em;">
              ${safeCreator}
            </td>
            <td align="right" style="font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-style: italic; color: #78716c;">
              ${escapeHtml(t.common.editionLabel)} ${safeEdition} ${safeDate ? `&bull; ${safeDate}` : ''}
            </td>
          </tr>
        </table>
      </td>
    </tr>
    <tr>
      <td style="padding: 24px 0 20px 0; border-bottom: 2px solid #1c1917;">
        <h1 style="margin: 0 0 12px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 30px; line-height: 1.25; font-weight: 700; color: #1c1917; letter-spacing: -0.01em;">
          ${safeTitle}
        </h1>
        ${safeSubtitle ? `<p style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; line-height: 1.6; font-style: italic; color: #57534e;">${safeSubtitle}</p>` : ''}
      </td>
    </tr>
  </table>`;
}
