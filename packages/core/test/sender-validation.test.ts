import { describe, it, expect } from 'vitest';
import {
  isValidEmailAddress,
  validateSenderIdentity,
  formatSenderAddress,
  resolveBuiltinSenderAddress,
} from '../src/email/validation';

describe('Sender Identity Validation', () => {
  describe('isValidEmailAddress', () => {
    it('accepts valid email addresses', () => {
      expect(isValidEmailAddress('alice@example.com')).toBe(true);
      expect(isValidEmailAddress('newsletter+updates@sub.domain.org')).toBe(true);
      expect(isValidEmailAddress('creator.nostr@domain.co.uk')).toBe(true);
    });

    it('rejects malformed email addresses', () => {
      expect(isValidEmailAddress('')).toBe(false);
      expect(isValidEmailAddress('notanemail')).toBe(false);
      expect(isValidEmailAddress('missing@domain')).toBe(false);
      expect(isValidEmailAddress('@domain.com')).toBe(false);
      expect(isValidEmailAddress('spaces in@email.com')).toBe(false);
    });

    it('rejects CRLF and null byte injection attempts in email', () => {
      expect(isValidEmailAddress('admin@example.com\r\nBcc: victim@example.com')).toBe(false);
      expect(isValidEmailAddress('admin@example.com%0aBcc: victim@example.com')).toBe(false);
      expect(isValidEmailAddress('admin@example.com\0')).toBe(false);
    });
  });

  describe('validateSenderIdentity', () => {
    it('validates and normalizes valid sender configuration', () => {
      const result = validateSenderIdentity({
        fromEmail: '  NEWSLETTER@Domain.COM  ',
        fromName: '  Alice in Wonderland  ',
        replyTo: '  Support@Domain.COM  ',
      });

      expect(result.valid).toBe(true);
      expect(result.normalizedFromEmail).toBe('newsletter@domain.com');
      expect(result.normalizedFromName).toBe('Alice in Wonderland');
      expect(result.normalizedReplyTo).toBe('support@domain.com');
    });

    it('handles optional replyTo and empty fromName', () => {
      const result = validateSenderIdentity({
        fromEmail: 'updates@domain.com',
      });

      expect(result.valid).toBe(true);
      expect(result.normalizedFromEmail).toBe('updates@domain.com');
      expect(result.normalizedFromName).toBeUndefined();
      expect(result.normalizedReplyTo).toBeUndefined();
    });

    it('rejects missing or empty fromEmail', () => {
      const result = validateSenderIdentity({
        fromEmail: '',
      });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('From email is required');
    });

    it('rejects CRLF injection in fromName', () => {
      const result = validateSenderIdentity({
        fromEmail: 'news@domain.com',
        fromName: 'Fake Name\r\nSubject: Injected',
      });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('illegal newline or control characters');
    });

    it('rejects invalid replyTo format', () => {
      const result = validateSenderIdentity({
        fromEmail: 'news@domain.com',
        replyTo: 'not-an-email',
      });
      expect(result.valid).toBe(false);
      expect(result.error).toContain('Invalid Reply-to email');
    });
  });

  describe('formatSenderAddress', () => {
    it('quotes the display name and lowercases the email', () => {
      expect(formatSenderAddress('News@Domain.com', 'Nostr Digest')).toBe(
        '"Nostr Digest" <news@domain.com>'
      );
    });

    it('keeps commas and colons inside the quoted display name', () => {
      expect(formatSenderAddress('ceo@bank.com', 'Support, ceo')).toBe('"Support, ceo" <ceo@bank.com>');
    });

    it('formats email only when name is omitted or whitespace', () => {
      expect(formatSenderAddress('news@domain.com')).toBe('news@domain.com');
      expect(formatSenderAddress('news@domain.com', '   ')).toBe('news@domain.com');
    });

    it('escapes backslashes and quotes in display name', () => {
      expect(formatSenderAddress('news@domain.com', 'John "The Boss" \\ Co')).toBe(
        '"John \\"The Boss\\" \\\\ Co" <news@domain.com>'
      );
    });

    it('strips angle brackets and CRLF so the name cannot inject a second mailbox or header', () => {
      expect(formatSenderAddress('news@domain.com', 'Evil <x@y.z>\r\nBcc: a@b.c')).toBe(
        '"Evil x@y.zBcc: a@b.c" <news@domain.com>'
      );
    });
  });

  describe('resolveBuiltinSenderAddress', () => {
    it('generates subdomain sender using username and configured platform domain', () => {
      const email = resolveBuiltinSenderAddress({
        username: 'alice',
        platformDomain: 'blogy.app',
      });
      expect(email).toBe('no-reply@alice.blogy.app');
    });

    it('extracts local part from nip05 identifier', () => {
      const email = resolveBuiltinSenderAddress({
        nip05: 'bob@customdomain.xyz',
        platformDomain: 'relay.app',
      });
      expect(email).toBe('no-reply@bob.relay.app');
    });

    it('sanitizes special characters in username', () => {
      const email = resolveBuiltinSenderAddress({
        username: 'Charlie_Crypto & Tech!',
        platformDomain: 'platform.test',
      });
      expect(email).toBe('no-reply@charlie-crypto-tech.platform.test');
    });

    it('falls back to npub slice when no name is provided', () => {
      const email = resolveBuiltinSenderAddress({
        npub: 'npub1qqqqqqqqqqqqqqqqqqqq',
        platformDomain: 'myhost.com',
      });
      expect(email).toBe('no-reply@npub1qqqqqqq.myhost.com');
    });

    it('uses default domain fallback if platformDomain is not provided', () => {
      const email = resolveBuiltinSenderAddress({
        username: 'creator',
      });
      expect(email).toBe('no-reply@creator.newsletter.local');
    });
  });
});
