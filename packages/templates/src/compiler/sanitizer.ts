/**
 * HTML Sanitizer & Security Utilities
 * Protects email markup from XSS, malicious URL schemes, and invalid characters.
 */

import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import { formatLocalizedReadingTime } from './i18n';

const HTML_ESCAPE_MAP: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/**
 * Escapes unsafe HTML characters in user text.
 */
export function escapeHtml(text: string | null | undefined): string {
  if (!text) return '';
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPE_MAP[char] || char);
}

/**
 * Validates and sanitizes URLs to prevent javascript:, vbscript:, or data: injection.
 */
export function sanitizeUrl(
  url: string | null | undefined,
  fallback = '#'
): string {
  if (!url) return fallback;
  
  // Strip control characters and whitespaces (including tabs and newlines used for evasion)
  const cleaned = url.replace(/[\u0000-\u001F\u007F-\u009F\s]/g, '');

  // The unsubscribe merge tag is substituted with a signed URL at send time.
  if (cleaned === UNSUBSCRIBE_URL_PLACEHOLDER) {
    return cleaned;
  }

  const lower = cleaned.toLowerCase();

  // Reject dangerous pseudo-protocols even if encoded or obfuscated
  if (
    lower.startsWith('javascript:') ||
    lower.startsWith('data:') ||
    lower.startsWith('vbscript:') ||
    lower.startsWith('file:') ||
    lower.startsWith('blob:')
  ) {
    return fallback;
  }

  // Allow standard protocols and lightning / nostr schemes
  if (
    lower.startsWith('http://') ||
    lower.startsWith('https://') ||
    lower.startsWith('mailto:') ||
    lower.startsWith('lightning:') ||
    lower.startsWith('nostr:') ||
    lower.startsWith('#')
  ) {
    return escapeHtml(cleaned);
  }

  // Reject anything else that doesn't match safe schemes
  return fallback;
}

/**
 * Strips script tags, style injections, iframes, and on* handlers from untrusted HTML.
 * Uses recursive parsing passes to neutralize nested tag evasion techniques.
 */
export function sanitizeHtmlContent(html: string | null | undefined): string {
  if (!html) return '';

  let sanitized = html;
  let previous = '';

  // Multi-pass loop to eliminate nested tags like <scr<script>ipt>
  while (sanitized !== previous) {
    previous = sanitized;

    // 1. Remove dangerous active tags and their full contents
    sanitized = sanitized.replace(
      /<(script|iframe|object|embed|applet|form|svg|math|base|meta|link)\b[^<]*(?:(?!<\/\1>)<[^<]*)*<\/\1>/gi,
      ''
    );

    // 2. Remove self-closing or lone start/end tags for dangerous elements
    sanitized = sanitized.replace(
      /<\/?(script|iframe|object|embed|applet|form|input|button|textarea|select|svg|math|base|meta|link)\b[^>]*>/gi,
      ''
    );
  }

  // 3. Remove inline event handlers like onclick="...", onload="...", onmouseover="..."
  sanitized = sanitized.replace(
    /\s+on[a-zA-Z0-9_-]+\s*=\s*(?:'[^']*'|"[^"]*"|[^\s>]+)/gi,
    ''
  );

  // 4. Remove javascript:, data:, vbscript: pseudo-protocols in any attribute
  sanitized = sanitized.replace(
    /(href|src|action|formaction|background|dynsrc|lowsrc)\s*=\s*["']?\s*(javascript|data|vbscript|blob|file):[^"'>\s]+/gi,
    '$1="#"'
  );

  // 5. Sanitize style attributes containing expression(), behavior:, or url(javascript:...)
  sanitized = sanitized.replace(
    /style\s*=\s*(['"])(.*?)\1/gi,
    (match, _quote, styleContent) => {
      const lowerStyle = styleContent.toLowerCase();
      if (
        lowerStyle.includes('expression(') ||
        lowerStyle.includes('behavior:') ||
        lowerStyle.includes('javascript:') ||
        lowerStyle.includes('data:')
      ) {
        return '';
      }
      return match;
    }
  );

  return sanitized;
}

/**
 * Formats a reading time in minutes into a localized human-friendly string.
 */
export function formatReadingTime(minutes: number, language?: string | null): string {
  return formatLocalizedReadingTime(minutes, language);
}

/**
 * Formats satoshi amounts with localized commas (e.g. 50,000 sats).
 */
export function formatSats(sats: number): string {
  return `${new Intl.NumberFormat('en-US').format(sats)} sats`;
}

/**
 * Shortens a Nostr npub key for clean display (e.g. npub1abc...xyz).
 */
export function formatNpubShort(npub: string | null | undefined): string {
  if (!npub) return '';
  if (npub.length <= 16) return npub;
  return `${npub.slice(0, 8)}...${npub.slice(-6)}`;
}
