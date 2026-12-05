/**
 * Email Footer Component
 * RFC 8058 & CAN-SPAM compliant footer with unsubscribe links,
 * Nostr creator public key, social profiles, and copyright
 * styled specifically for each Hallmark design variant.
 */

import type { SocialLink } from '../types';
import { escapeHtml, sanitizeUrl } from '../compiler/sanitizer';
import { getTemplateTranslations } from '../compiler/i18n';

export interface FooterOptions {
  creatorName: string;
  creatorNpub?: string;
  creatorNip05?: string;
  lightningAddress?: string;
  unsubscribeUrl: string;
  managePreferencesUrl?: string;
  currentYear: number;
  physicalAddress?: string;
  socialLinks?: SocialLink[];
  variant?: 'atelier' | 'terminal' | 'bento' | 'riso';
  language?: string;
}

export function renderFooter(options: FooterOptions): string {
  const t = getTemplateTranslations(options.language);
  const cleanCreator =
    options.creatorName &&
    !options.creatorName.startsWith('npub1') &&
    !options.creatorName.startsWith('nprofile1') &&
    options.creatorName !== 'Nostr Creator'
      ? options.creatorName
      : options.creatorNip05 || t.common.defaultCreatorName;
  const safeCreator = escapeHtml(cleanCreator);
  const safeUnsub = sanitizeUrl(options.unsubscribeUrl);
  const safePref = options.managePreferencesUrl
    ? sanitizeUrl(options.managePreferencesUrl)
    : undefined;
  const safeAddress = options.physicalAddress
    ? escapeHtml(options.physicalAddress)
    : undefined;
  const variant = options.variant || 'atelier';

  // Resolve human-friendly Nostr identifier label (NIP-05 -> Display Name -> Nostr Creator)
  const displayIdent = escapeHtml(
    options.creatorNip05 ||
      (options.creatorName &&
      options.creatorName !== 'Nostr Creator' &&
      !options.creatorName.startsWith('npub1') &&
      !options.creatorName.startsWith('nprofile1')
        ? options.creatorName
        : t.common.defaultCreatorName)
  );
  const nostrLink = options.creatorNpub
    ? sanitizeUrl(`nostr:${options.creatorNpub}`)
    : options.creatorNip05
      ? sanitizeUrl(`nostr:${options.creatorNip05}`)
      : '#';

  // 1. Terminal Signal Footer (Dark Monospace / Cyber Colophon)
  if (variant === 'terminal') {
    let identHtml = '';
    if (options.creatorNpub || options.creatorNip05) {
      identHtml = `
      <div style="font-family: ui-monospace, monospace; font-size: 11px; color: #64748b; margin-bottom: 6px;">
        [${escapeHtml(t.footer.terminalIdentPrefix)} <a href="${nostrLink}" style="color: #38bdf8; text-decoration: none;">${displayIdent}</a>]
      </div>`;
    }

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 32px;" role="presentation">
      <tr>
        <td align="center" style="padding-top: 20px; border-top: 1px solid #1e293b; font-family: ui-monospace, monospace; font-size: 11px; line-height: 1.6; color: #64748b; text-align: center;">
          ${identHtml}
          <div style="margin-bottom: 6px;">
            // NOSTR_SIGNAL &bull; &copy; ${options.currentYear} ${safeCreator}.
          </div>
          ${safeAddress ? `<div style="margin-bottom: 6px; color: #475569;">${safeAddress}</div>` : ''}
          <div>
            <a href="${safeUnsub}" style="color: #94a3b8; text-decoration: underline;">${escapeHtml(t.footer.terminalUnsubscribe)}</a>
            ${safePref ? ` &bull; <a href="${safePref}" style="color: #94a3b8; text-decoration: underline;">${escapeHtml(t.footer.terminalPreferences)}</a>` : ''}
          </div>
          <div style="margin-top: 14px; color: #334155; font-size: 10px;">
            ${escapeHtml(t.footer.terminalColophon).replace(' • ', ' &bull; ')}
          </div>
        </td>
      </tr>
    </table>`;
  }

  // 2. Bento Workbench Footer (Modern-Minimal SaaS Colophon)
  if (variant === 'bento') {
    let socialHtml = '';
    if (options.socialLinks && options.socialLinks.length > 0) {
      const links = options.socialLinks
        .map((l) => {
          const label = escapeHtml(l.label || l.platform);
          return `<a href="${sanitizeUrl(l.url)}" style="color: #64748b; text-decoration: none; margin: 0 8px; font-size: 12px; font-weight: 500;">${label}</a>`;
        })
        .join('&bull;');

      socialHtml = `
      <div style="margin-bottom: 12px; text-align: center;">
        ${links}
      </div>`;
    }

    let identHtml = '';
    if (options.creatorNpub || options.creatorNip05) {
      identHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, monospace; font-size: 11px; color: #94a3b8; margin-bottom: 8px;">
        ${escapeHtml(t.footer.bentoNostrIdentity)} <a href="${nostrLink}" style="color: #6366f1; text-decoration: underline;">${displayIdent}</a>
      </div>`;
    }

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 32px;" role="presentation">
      <tr>
        <td align="center" style="padding-top: 24px; border-top: 1px solid #e2e8f0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; line-height: 1.6; color: #64748b; text-align: center;">
          ${socialHtml}
          ${identHtml}
          <div style="margin-bottom: 6px;">
            &copy; ${options.currentYear} <strong>${safeCreator}</strong>. ${escapeHtml(t.common.allRightsReserved)}
          </div>
          ${safeAddress ? `<div style="margin-bottom: 6px; color: #94a3b8;">${safeAddress}</div>` : ''}
          <div style="margin-top: 10px;">
            <a href="${safeUnsub}" style="color: #64748b; text-decoration: underline;">${escapeHtml(t.common.unsubscribe)}</a>
            ${safePref ? ` &bull; <a href="${safePref}" style="color: #64748b; text-decoration: underline;">${escapeHtml(t.common.managePreferences)}</a>` : ''}
          </div>
          <div style="margin-top: 14px; font-size: 11px; color: #cbd5e1;">
            ${escapeHtml(t.footer.bentoPoweredByPrefix)}<a href="https://nostr.com" style="color: #94a3b8; text-decoration: none;">Nostr Newsletter</a>${escapeHtml(t.footer.bentoPoweredBySuffix)}
          </div>
        </td>
      </tr>
    </table>`;
  }

  // 3. Riso Indie Footer (Playful Tactile Print Zine)
  if (variant === 'riso') {
    let identHtml = '';
    if (options.creatorNpub || options.creatorNip05) {
      identHtml = `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; font-weight: 700; color: #2563eb; margin-bottom: 8px;">
        ★ Nostr: <a href="${nostrLink}" style="color: #2563eb; text-decoration: underline;">${displayIdent}</a> ★
      </div>`;
    }

    return `
    <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 32px;" role="presentation">
      <tr>
        <td align="center" style="padding-top: 24px; border-top: 2px dashed #cbd5e1; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif; font-size: 12px; line-height: 1.6; color: #475569; text-align: center;">
          ${identHtml}
          <div style="margin-bottom: 6px; font-weight: 700; color: #1e1b4b;">
            ${escapeHtml(t.footer.risoMadeWithLovePrefix)}${safeCreator}${escapeHtml(t.footer.risoMadeWithLoveSuffix)} &bull; ${escapeHtml(t.footer.risoVolumeLabel)} ${options.currentYear}
          </div>
          ${safeAddress ? `<div style="margin-bottom: 6px; color: #94a3b8;">${safeAddress}</div>` : ''}
          <div style="margin-top: 10px;">
            <a href="${safeUnsub}" style="color: #64748b; text-decoration: underline;">${escapeHtml(t.footer.risoUnsubscribeFromZine)}</a>
            ${safePref ? ` &bull; <a href="${safePref}" style="color: #64748b; text-decoration: underline;">${escapeHtml(t.common.settings)}</a>` : ''}
          </div>
          <div style="margin-top: 14px; font-size: 11px; color: #94a3b8;">
            ${escapeHtml(t.footer.risoSovereignPublishing)}
          </div>
        </td>
      </tr>
    </table>`;
  }

  // 4. Atelier Magazine Footer (Default / Editorial Luxury Serif)
  let identHtml = '';
  if (options.creatorNpub || options.creatorNip05) {
    identHtml = `
    <div style="font-family: Georgia, 'Times New Roman', serif; font-size: 12px; font-style: italic; color: #78716c; margin-bottom: 8px;">
      ${escapeHtml(t.footer.atelierPublishedOnNostr)} <a href="${nostrLink}" style="color: #1c1917; text-decoration: underline;">${displayIdent}</a>
    </div>`;
  }

  return `
  <table border="0" cellpadding="0" cellspacing="0" width="100%" style="margin-top: 36px;" role="presentation">
    <tr>
      <td align="center" style="padding-top: 24px; border-top: 1px solid #e7e5e4; font-family: Georgia, 'Times New Roman', serif; font-size: 12px; line-height: 1.7; color: #78716c; text-align: center;">
        ${identHtml}
        <div style="margin-bottom: 6px;">
          &copy; ${options.currentYear} <strong>${safeCreator}</strong>. ${escapeHtml(t.footer.atelierPublishedIndependently)}
        </div>
        ${safeAddress ? `<div style="margin-bottom: 6px; color: #a8a29e;">${safeAddress}</div>` : ''}
        <div style="margin-top: 12px; font-family: Georgia, 'Times New Roman', serif;">
          <a href="${safeUnsub}" style="color: #78716c; text-decoration: underline;">${escapeHtml(t.common.unsubscribe)}</a>
          ${safePref ? ` &bull; <a href="${safePref}" style="color: #78716c; text-decoration: underline;">${escapeHtml(t.common.preferences)}</a>` : ''}
        </div>
        <div style="margin-top: 16px; font-size: 11px; color: #a8a29e; font-style: italic;">
          ${escapeHtml(t.footer.atelierPrintedDigitally)}
        </div>
      </td>
    </tr>
  </table>`;
}

