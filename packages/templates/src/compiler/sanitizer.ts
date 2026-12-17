/**
 * HTML Sanitizer & Security Utilities
 * Protects email markup from XSS, malicious URL schemes, and invalid characters.
 */

import { UNSUBSCRIBE_URL_PLACEHOLDER } from '@nostr-newsletter/core';
import { formatLocalizedReadingTime } from './i18n';

export { sanitizeEmailDocument as sanitizeHtmlContent } from './document-sanitizer';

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
