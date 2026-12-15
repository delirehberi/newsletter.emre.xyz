import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey } from 'nostr-tools';
import { pubkeyToNpub } from '../src/nostr/nip19';
import {
  isValidEmailAddress,
  validateSenderIdentity,
  formatSenderAddress,
  resolveBuiltinSenderAddress,
  evaluatePlatformSender,
} from '../src/email/validation';

function identity(name = 'creator') {
  const secretKey = generateSecretKey();
  const pubkey = getPublicKey(secretKey);
  return { name, secretKey, pubkey, npub: pubkeyToNpub(pubkey) };
}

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

  describe('Security: platform sender uniqueness', () => {
    it('Security: derives the sender from the full npub and ignores display names and NIP-05', () => {
      const alice = identity('alice');
      const email = resolveBuiltinSenderAddress({
        npub: alice.npub,
        pubkey: alice.pubkey,
        platformDomain: 'blogy.app',
      });
      expect(email).toBe(`no-reply@${alice.npub}.${'blogy.app'}`);
      expect(email).not.toContain('alice');
      expect(isValidEmailAddress(email)).toBe(true);
    });

    it('Security: two creators never share a platform sender address', () => {
      const alice = identity('alice');
      const bob = identity('bob');
      const aliceFrom = resolveBuiltinSenderAddress({ pubkey: alice.pubkey, platformDomain: 'blogy.app' });
      const bobFrom = resolveBuiltinSenderAddress({ npub: bob.npub, platformDomain: 'blogy.app' });
      expect(aliceFrom).not.toBe(bobFrom);
    });

    it('Security: the same creator always gets the same platform sender', () => {
      const alice = identity('alice');
      const first = resolveBuiltinSenderAddress({ npub: alice.npub, platformDomain: '@Blogy.app' });
      const second = resolveBuiltinSenderAddress({ pubkey: alice.pubkey, platformDomain: 'blogy.app' });
      expect(first).toBe(second);
    });

    it('Security: rejects another creator npub and reserved platform names', () => {
      const alice = identity('alice');
      const bob = identity('bob');
      const domain = 'blogy.app';
      const bobFrom = resolveBuiltinSenderAddress({ npub: bob.npub, pubkey: bob.pubkey, platformDomain: domain });

      const stolen = evaluatePlatformSender(bobFrom, {
        npub: alice.npub,
        pubkey: alice.pubkey,
        platformDomain: domain,
      });
      expect(stolen.allowed).toBe(false);
      expect(stolen.error).toMatch(/does not belong/i);

      for (const label of ['support', 'billing', 'admin', 'security']) {
        const reserved = evaluatePlatformSender(`no-reply@${label}.${domain}`, {
          npub: alice.npub,
          pubkey: alice.pubkey,
          platformDomain: domain,
        });
        expect(reserved.allowed).toBe(false);
        expect(reserved.error).toMatch(/reserved/i);
      }

      const owned = evaluatePlatformSender(
        resolveBuiltinSenderAddress({ npub: alice.npub, pubkey: alice.pubkey, platformDomain: domain }),
        { npub: alice.npub, pubkey: alice.pubkey, platformDomain: domain }
      );
      expect(owned.allowed).toBe(true);
    });

    it('Security: a from address on the creator own domain is not rewritten', () => {
      const alice = identity('alice');
      const decision = evaluatePlatformSender('News@Creator.example', {
        npub: alice.npub,
        pubkey: alice.pubkey,
        platformDomain: 'blogy.app',
      });
      expect(decision).toEqual({ allowed: true, normalizedFromEmail: 'news@creator.example' });
    });

    it('refuses to invent a shared sender when the npub is missing', () => {
      expect(() => resolveBuiltinSenderAddress({ platformDomain: 'blogy.app' })).toThrow(/npub/i);
    });

    it('uses the default domain when the platform domain is empty', () => {
      const alice = identity('alice');
      expect(resolveBuiltinSenderAddress({ pubkey: alice.pubkey })).toBe(
        `no-reply@${alice.npub}.newsletter.local`
      );
    });
  });
});
