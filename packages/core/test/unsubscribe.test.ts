import { describe, it, expect } from 'vitest';
import {
  UNSUBSCRIBE_URL_PLACEHOLDER,
  applyUnsubscribeUrl,
  buildUnsubscribeUrl,
  signUnsubscribeToken,
  verifyUnsubscribeToken,
} from '../src/email/unsubscribe';

const SECRET = 'a1b2c3d4e5f60718293a4b5c6d7e8f90a1b2c3d4e5f60718293a4b5c6d7e8f90';

describe('Security: unsubscribe token signing', () => {
  it('Security: unsubscribe token round-trips for the signed contact and campaign', async () => {
    const sig = await signUnsubscribeToken('con_1', 'camp_1', SECRET);
    expect(sig).toMatch(/^[0-9a-f]{64}$/);
    await expect(verifyUnsubscribeToken('con_1', 'camp_1', sig, SECRET)).resolves.toBe(true);
  });

  it('Security: unsubscribe token rejects tampered contact, campaign, secret or signature', async () => {
    const sig = await signUnsubscribeToken('con_1', 'camp_1', SECRET);
    await expect(verifyUnsubscribeToken('con_2', 'camp_1', sig, SECRET)).resolves.toBe(false);
    await expect(verifyUnsubscribeToken('con_1', 'camp_2', sig, SECRET)).resolves.toBe(false);
    await expect(verifyUnsubscribeToken('con_1', null, sig, SECRET)).resolves.toBe(false);
    await expect(verifyUnsubscribeToken('con_1', 'camp_1', sig, 'f'.repeat(64))).resolves.toBe(false);
    await expect(verifyUnsubscribeToken('con_1', 'camp_1', '0'.repeat(64), SECRET)).resolves.toBe(false);
    await expect(verifyUnsubscribeToken('con_1', 'camp_1', undefined, SECRET)).resolves.toBe(false);
    await expect(verifyUnsubscribeToken('con_1', 'camp_1', 'not-hex', SECRET)).resolves.toBe(false);
  });
});

describe('unsubscribe URL helpers', () => {
  it('builds a public API unsubscribe URL with signed parameters', () => {
    const url = new URL(buildUnsubscribeUrl('https://newsletter.example.com/', 'con_1', 'camp_1', 'ab'.repeat(32)));
    expect(url.origin + url.pathname).toBe('https://newsletter.example.com/api/public/unsubscribe');
    expect(url.searchParams.get('id')).toBe('con_1');
    expect(url.searchParams.get('c')).toBe('camp_1');
    expect(url.searchParams.get('sig')).toBe('ab'.repeat(32));
  });

  it('replaces the placeholder and the legacy stored URL with an attribute-safe URL', () => {
    const target = 'https://newsletter.example.com/api/public/unsubscribe?id=con_1&c=camp_1&sig=ff';
    const html =
      `<a href="${UNSUBSCRIBE_URL_PLACEHOLDER}">A</a>` +
      '<a href="https://newsletter.emre.xyz/unsubscribe?id={{RECIPIENT_ID}}">B</a>';
    const out = applyUnsubscribeUrl(html, target);
    expect(out).not.toContain(UNSUBSCRIBE_URL_PLACEHOLDER);
    expect(out).not.toContain('newsletter.emre.xyz');
    expect(out.match(/id=con_1&amp;c=camp_1&amp;sig=ff/g)).toHaveLength(2);
  });
});
