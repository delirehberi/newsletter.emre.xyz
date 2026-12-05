/**
 * Bitcoin Lightning & Zap Supporters Component
 * Renders weekly zap leaderboard, satoshi amounts, supporter comments, and 1-click zap callouts
 * styled specifically for each Hallmark design variant.
 */

import type { SupporterShoutoutItem } from '@nostr-newsletter/core';
import { escapeHtml, formatSats, sanitizeUrl, formatNpubShort } from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface SupportersOptions {
  topSupporters: SupporterShoutoutItem[];
  lightningAddress?: string;
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  accentColor?: string;
  language?: string;
}

function formatSupporterLabel(sup: SupporterShoutoutItem, defaultLabel: string): string {
  if (sup.name && sup.name.trim().length > 0 && !sup.name.startsWith('npub1')) {
    return escapeHtml(sup.name.trim());
  }
  if (sup.nip05 && sup.nip05.trim().length > 0) {
    return escapeHtml(sup.nip05.trim());
  }
  if (sup.name && sup.name.startsWith('npub1')) {
    return escapeHtml(formatNpubShort(sup.name));
  }
  if (sup.npub) {
    return escapeHtml(formatNpubShort(sup.npub));
  }
  return defaultLabel;
}

export function renderSupporters(options: SupportersOptions): string {
  const { topSupporters, lightningAddress, variant = 'atelier', language } = options;
  const t = getTemplateTranslations(language);

  // 1. Terminal Signal Supporters (Dark Monospace / Cyber Telemetry)
  if (variant === 'terminal') {
    const accent = options.accentColor || '#10b981';
    let leaderboardHtml = '';
    if (topSupporters && topSupporters.length > 0) {
      const rows = topSupporters
        .map((sup, idx) => {
          const safeName = formatSupporterLabel(sup, t.supporters.terminalAnonNode);
          const satsFormatted = formatSats(sup.totalSats);
          const commentHtml = sup.comment
            ? `<div style="font-size: 11px; color: #64748b; margin-top: 2px;">// &quot;${escapeHtml(
                sup.comment
              )}&quot;</div>`
            : '';

          const profUrl = sup.npub ? sanitizeUrl(`https://primal.net/p/${sup.npub}`) : undefined;
          const nameHtml = profUrl
            ? `<a href="${profUrl}" style="color: #f1f5f9; text-decoration: none;">${safeName}</a>`
            : safeName;

          return `
          <tr style="border-bottom: 1px solid #1e293b;">
            <td style="padding: 8px 0; width: 28px; font-family: ui-monospace, monospace; font-size: 11px; color: ${accent}; vertical-align: top;">
              [#${idx + 1}]
            </td>
            <td style="padding: 8px 0; vertical-align: top;">
              <div style="font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; color: #f1f5f9;">
                ${nameHtml}
              </div>
              ${commentHtml}
            </td>
            <td align="right" style="padding: 8px 0; font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; color: #fbbf24; vertical-align: top; white-space: nowrap;">
              +${satsFormatted}
            </td>
          </tr>`;
        })
        .join('');

      leaderboardHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 16px;" role="presentation">
        ${rows}
      </table>`;
    }

    let tipBoxHtml = '';
    if (lightningAddress) {
      const safeLn = escapeHtml(lightningAddress);
      const lnUrl = sanitizeUrl(`lightning:${lightningAddress}`);

      tipBoxHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0b1120; border: 1px solid #1e293b; border-radius: 6px; margin-top: 14px;" role="presentation">
        <tr>
          <td style="padding: 14px; text-align: center;" align="center">
            <div style="font-family: ui-monospace, monospace; font-size: 11px; font-weight: 700; color: #fbbf24; margin-bottom: 4px; text-transform: uppercase;">
              ${t.supporters.terminalLightningEndpoint}
            </div>
            <div style="font-family: ui-monospace, monospace; font-size: 12px; color: #cbd5e1; margin-bottom: 10px; word-break: break-all;">
              ${safeLn}
            </div>
            <a href="${lnUrl}" style="display: inline-block; background-color: #10b981; color: #090d16; font-family: ui-monospace, monospace; font-size: 12px; font-weight: 700; padding: 6px 14px; border-radius: 4px; text-decoration: none;">
              ${t.supporters.terminalTransmitZap}
            </a>
          </td>
        </tr>
      </table>`;
    }

    if (!leaderboardHtml && !tipBoxHtml) return '';

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #0f172a; border: 1px solid #1e293b; border-radius: 8px; margin-bottom: 24px;" role="presentation">
      <tr>
        <td style="padding: 18px 20px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td style="padding-bottom: 10px; border-bottom: 1px solid #1e293b;">
                <h3 style="margin: 0; font-family: ui-monospace, monospace; font-size: 13px; font-weight: 700; color: ${accent}; text-transform: uppercase; letter-spacing: 0.08em;">
                  ${t.supporters.terminalSectionTitle}
                </h3>
              </td>
            </tr>
            <tr>
              <td style="padding-top: 12px;">
                ${leaderboardHtml}
                ${tipBoxHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 2. Bento Workbench Supporters (Modern-Minimal Grid Card)
  if (variant === 'bento') {
    const accent = options.accentColor || '#6366f1';
    let leaderboardHtml = '';
    if (topSupporters && topSupporters.length > 0) {
      const rows = topSupporters
        .map((sup, idx) => {
          const safeName = formatSupporterLabel(sup, t.supporters.bentoAnonymous);
          const satsFormatted = formatSats(sup.totalSats);
          const commentHtml = sup.comment
            ? `<div style="font-size: 12px; color: #64748b; margin-top: 2px;">&ldquo;${escapeHtml(
                sup.comment
              )}&rdquo;</div>`
            : '';

          const medal =
            idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : '⚡';

          const profUrl = sup.npub ? sanitizeUrl(`https://primal.net/p/${sup.npub}`) : undefined;
          const nameHtml = profUrl
            ? `<a href="${profUrl}" style="color: #0f172a; text-decoration: none;">${safeName}</a>`
            : safeName;

          return `
          <tr style="border-bottom: 1px solid #f1f5f9;">
            <td style="padding: 10px 0; width: 30px; font-size: 15px; vertical-align: top;">
              ${medal}
            </td>
            <td style="padding: 10px 0; vertical-align: top;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 600; color: #0f172a;">
                ${nameHtml}
              </div>
              ${commentHtml}
            </td>
            <td align="right" style="padding: 10px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace; font-size: 13px; font-weight: 700; color: #d97706; vertical-align: top; white-space: nowrap;">
              ${satsFormatted}
            </td>
          </tr>`;
        })
        .join('');

      leaderboardHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 18px;" role="presentation">
        ${rows}
      </table>`;
    }

    let tipBoxHtml = '';
    if (lightningAddress) {
      const safeLn = escapeHtml(lightningAddress);
      const lnUrl = sanitizeUrl(`lightning:${lightningAddress}`);

      tipBoxHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; margin-top: 14px;" role="presentation">
        <tr>
          <td style="padding: 16px; text-align: center;" align="center">
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 700; color: #0f172a; margin-bottom: 4px;">
              ${t.supporters.bentoSupportViaLightning}
            </div>
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace; font-size: 12px; color: #64748b; margin-bottom: 12px; word-break: break-all;">
              ${safeLn}
            </div>
            <a href="${lnUrl}" style="display: inline-block; background-color: ${accent}; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 700; padding: 8px 18px; border-radius: 6px; text-decoration: none;">
              ${t.supporters.bentoSendZap}
            </a>
          </td>
        </tr>
      </table>`;
    }

    if (!leaderboardHtml && !tipBoxHtml) return '';

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 1px solid #e2e8f0; border-radius: 12px; margin-bottom: 24px; box-shadow: 0 1px 2px rgba(0,0,0,0.03);" role="presentation">
      <tr>
        <td style="padding: 20px 22px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td style="padding-bottom: 12px; border-bottom: 1px solid #f1f5f9;">
                <h3 style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 15px; font-weight: 700; color: #0f172a;">
                  ${t.supporters.bentoSectionTitle}
                </h3>
              </td>
            </tr>
            <tr>
              <td style="padding-top: 12px;">
                ${leaderboardHtml}
                ${tipBoxHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 3. Riso Indie Supporters (Playful Tactile Print Zine)
  if (variant === 'riso') {
    const coral = '#f97316';
    let leaderboardHtml = '';
    if (topSupporters && topSupporters.length > 0) {
      const rows = topSupporters
        .map((sup) => {
          const safeName = formatSupporterLabel(sup, t.supporters.risoIndieFriend);
          const satsFormatted = formatSats(sup.totalSats);
          const commentHtml = sup.comment
            ? `<div style="font-size: 12px; color: #475569; margin-top: 2px;">&ldquo;${escapeHtml(
                sup.comment
              )}&rdquo;</div>`
            : '';

          const profUrl = sup.npub ? sanitizeUrl(`https://primal.net/p/${sup.npub}`) : undefined;
          const nameHtml = profUrl
            ? `<a href="${profUrl}" style="color: #1e1b4b; text-decoration: none;">✦ ${safeName}</a>`
            : `✦ ${safeName}`;

          return `
          <tr style="border-bottom: 1px dashed #fed7aa;">
            <td style="padding: 10px 0; vertical-align: top;">
              <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 14px; font-weight: 800; color: #1e1b4b;">
                ${nameHtml}
              </div>
              ${commentHtml}
            </td>
            <td align="right" style="padding: 10px 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 800; color: ${coral}; vertical-align: top; white-space: nowrap;">
              ⚡ ${satsFormatted}
            </td>
          </tr>`;
        })
        .join('');

      leaderboardHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 16px;" role="presentation">
        ${rows}
      </table>`;
    }

    let tipBoxHtml = '';
    if (lightningAddress) {
      const safeLn = escapeHtml(lightningAddress);
      const lnUrl = sanitizeUrl(`lightning:${lightningAddress}`);

      tipBoxHtml = `
      <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #fff7ed; border: 2px dashed #fdba74; border-radius: 10px; margin-top: 14px;" role="presentation">
        <tr>
          <td style="padding: 16px; text-align: center;" align="center">
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 800; color: #9a3412; margin-bottom: 4px;">
              ${t.supporters.risoFeedTheZine}
            </div>
            <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace; font-size: 12px; color: #c2410c; margin-bottom: 12px; word-break: break-all;">
              ${safeLn}
            </div>
            <a href="${lnUrl}" style="display: inline-block; background-color: #f97316; color: #ffffff; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 13px; font-weight: 800; padding: 8px 20px; border-radius: 9999px; text-decoration: none;">
              ${t.supporters.risoZapTheCreator}
            </a>
          </td>
        </tr>
      </table>`;
    }

    if (!leaderboardHtml && !tipBoxHtml) return '';

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #ffffff; border: 2px dashed #cbd5e1; border-radius: 14px; margin-bottom: 28px;" role="presentation">
      <tr>
        <td style="padding: 20px 22px;">
          <table border="0" cellpadding="0" cellspacing="0" width="100%" role="presentation">
            <tr>
              <td style="padding-bottom: 12px; border-bottom: 2px dashed #cbd5e1;">
                <h3 style="margin: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 17px; font-weight: 800; color: #1e1b4b;">
                  ${t.supporters.risoSectionTitle}
                </h3>
              </td>
            </tr>
            <tr>
              <td style="padding-top: 12px;">
                ${leaderboardHtml}
                ${tipBoxHtml}
              </td>
            </tr>
          </table>
        </td>
      </tr>
    </table>`;
  }

  // 4. Atelier Magazine Supporters (Default / Editorial Luxury Serif)
  const terracotta = options.accentColor || '#c2410c';
  let leaderboardHtml = '';
  if (topSupporters && topSupporters.length > 0) {
    const rows = topSupporters
      .map((sup, idx) => {
        const safeName = formatSupporterLabel(sup, t.supporters.atelierAnonymousReader);
        const satsFormatted = formatSats(sup.totalSats);
        const commentHtml = sup.comment
          ? `<div style="font-size: 13px; color: #78716c; font-style: italic; margin-top: 2px;">&ldquo;${escapeHtml(
              sup.comment
            )}&rdquo;</div>`
          : '';

        const profUrl = sup.npub ? sanitizeUrl(`https://primal.net/p/${sup.npub}`) : undefined;
        const nameHtml = profUrl
          ? `<a href="${profUrl}" style="color: #1c1917; text-decoration: none;">${safeName}</a>`
          : safeName;

        return `
        <tr style="border-bottom: 1px solid #f5f5f4;">
          <td style="padding: 10px 0; width: 32px; font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-style: italic; color: #78716c; vertical-align: top;">
            ${idx + 1}.
          </td>
          <td style="padding: 10px 0; vertical-align: top;">
            <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: 700; color: #1c1917;">
              ${nameHtml}
            </div>
            ${commentHtml}
          </td>
          <td align="right" style="padding: 10px 0; font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: 700; color: ${terracotta}; vertical-align: top; white-space: nowrap;">
            ${satsFormatted}
          </td>
        </tr>`;
      })
      .join('');

    leaderboardHtml = `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 18px;" role="presentation">
      ${rows}
    </table>`;
  }

  let tipBoxHtml = '';
  if (lightningAddress) {
    const safeLn = escapeHtml(lightningAddress);
    const lnUrl = sanitizeUrl(`lightning:${lightningAddress}`);

    tipBoxHtml = `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="background-color: #f5f5f4; border: 1px solid #e7e5e4; border-radius: 4px; margin-top: 14px;" role="presentation">
      <tr>
        <td style="padding: 16px; text-align: center;" align="center">
          <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 14px; font-weight: 700; color: #1c1917; margin-bottom: 4px;">
            ${t.supporters.atelierValueForValueHeading}
          </div>
          <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-style: italic; color: #78716c; margin-bottom: 12px; word-break: break-all;">
            ${safeLn}
          </div>
          <a href="${lnUrl}" style="display: inline-block; background-color: ${terracotta}; color: #ffffff; font-family: Georgia, 'Times New Roman', serif; font-size: 13px; font-weight: 700; padding: 8px 20px; border-radius: 4px; text-decoration: none;">
            ${t.supporters.atelierSendDirectZap}
          </a>
        </td>
      </tr>
    </table>`;
  }

  if (!leaderboardHtml && !tipBoxHtml) return '';

  return `
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-bottom: 32px;" role="presentation">
    <tr>
      <td style="padding: 20px 0 12px 0; border-top: 1px solid #e7e5e4;">
        <h3 style="margin: 0; font-family: Georgia, 'Times New Roman', serif; font-size: 17px; font-weight: 700; color: #1c1917; text-transform: uppercase; letter-spacing: 0.06em;">
          ${t.supporters.atelierSectionTitle}
        </h3>
      </td>
    </tr>
    <tr>
      <td style="padding-bottom: 20px; border-bottom: 1px solid #e7e5e4;">
        ${leaderboardHtml}
        ${tipBoxHtml}
      </td>
    </tr>
  </table>`;
}
