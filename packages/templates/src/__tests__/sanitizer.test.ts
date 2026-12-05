import { describe, it, expect } from 'vitest';
import {
  escapeHtml,
  sanitizeUrl,
  sanitizeHtmlContent,
  formatReadingTime,
  formatSats,
  formatNpubShort,
} from '../compiler/sanitizer';

describe('Sanitizer & Utility Functions', () => {
  describe('escapeHtml', () => {
    it('escapes special characters', () => {
      expect(escapeHtml('<script>alert("xss")</script>')).toBe(
        '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'
      );
      expect(escapeHtml("Alice & Bob's")).toBe('Alice &amp; Bob&#39;s');
      expect(escapeHtml(null)).toBe('');
      expect(escapeHtml(undefined)).toBe('');
    });
  });

  describe('sanitizeUrl', () => {
    it('allows safe HTTP and HTTPS URLs', () => {
      expect(sanitizeUrl('https://nostr.com')).toBe('https://nostr.com');
      expect(sanitizeUrl('http://example.com/path?foo=bar')).toBe(
        'http://example.com/path?foo=bar'
      );
    });

    it('allows mailto, lightning, and nostr protocols', () => {
      expect(sanitizeUrl('mailto:alice@example.com')).toBe(
        'mailto:alice@example.com'
      );
      expect(sanitizeUrl('lightning:alice@getalby.com')).toBe(
        'lightning:alice@getalby.com'
      );
      expect(sanitizeUrl('nostr:npub123456')).toBe('nostr:npub123456');
    });

    it('rejects dangerous javascript: and data: URLs', () => {
      expect(sanitizeUrl('javascript:alert(1)')).toBe('#');
      expect(sanitizeUrl('data:text/html,<script>')).toBe('#');
      expect(sanitizeUrl('', 'https://fallback.com')).toBe('https://fallback.com');
    });
  });

  describe('sanitizeHtmlContent', () => {
    it('strips script, iframe, and inline event handlers', () => {
      const malicious = '<p>Hello</p><script>alert(1)</script><iframe src="evil.com"></iframe><div onclick="bad()">Click</div>';
      const clean = sanitizeHtmlContent(malicious);
      expect(clean).not.toContain('<script>');
      expect(clean).not.toContain('alert(1)');
      expect(clean).not.toContain('<iframe>');
      expect(clean).not.toContain('onclick');
      expect(clean).toContain('<p>Hello</p>');
    });
  });

  describe('formatReadingTime', () => {
    it('formats minutes into read time', () => {
      expect(formatReadingTime(3)).toBe('3 min read');
      expect(formatReadingTime(0.5)).toBe('1 min read');
      expect(formatReadingTime(5.8)).toBe('6 min read');
    });
  });

  describe('formatSats', () => {
    it('formats satoshis with commas', () => {
      expect(formatSats(1000)).toBe('1,000 sats');
      expect(formatSats(50000)).toBe('50,000 sats');
      expect(formatSats(0)).toBe('0 sats');
    });
  });

  describe('formatNpubShort', () => {
    it('shortens long npub strings', () => {
      expect(formatNpubShort('npub180cvv07tjdrrgpa0j7j7tmnyl2yr6yr7l8j4s3evf6u64qv6jseq3gxfcw')).toBe(
        'npub180c...3gxfcw'
      );
      expect(formatNpubShort('short')).toBe('short');
      expect(formatNpubShort(undefined)).toBe('');
    });
  });
});
