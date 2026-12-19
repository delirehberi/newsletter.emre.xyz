import { describe, it, expect } from 'vitest';
import { generateSecretKey, getPublicKey, finalizeEvent, nip19 } from 'nostr-tools';
import { NewsletterContentSchema } from '../../ai/schemas';
import {
  LONG_FORM_KIND,
  buildLongFormEvent,
  buildLongFormIdentifier,
  getEventTag,
  longFormNaddr,
  newsletterContentToMarkdown,
} from '../nip23';

const content = NewsletterContentSchema.parse({
  editorialIntro: 'Welcome to the week.',
  featuredArticles: [
    { title: 'Relays', summary: 'All about relays.', url: 'https://example.com/a', imageUrl: 'https://example.com/i.png', keyTakeaways: ['Run one'] },
  ],
  quickTakes: [
    { category: 'Bitcoin', summary: 'Fees are low.', url: 'https://example.com/n' },
    { category: 'bitcoin', summary: 'Dup topic.' },
  ],
  closingThought: 'See you next week.',
});

const base = { newsletterId: 'abc-123', title: 'Issue #4', content, publishedAt: 1_700_000_000, createdAt: 1_700_000_100 };

describe('NIP-23 builder', () => {
  it('builds a kind 30023 event with required tags', () => {
    const event = buildLongFormEvent({ ...base, canonicalUrl: 'https://news.example.com/i/4' });
    expect(event.kind).toBe(LONG_FORM_KIND);
    expect(event.created_at).toBe(1_700_000_100);
    expect(getEventTag(event.tags, 'd')).toBe('newsletter-abc-123');
    expect(getEventTag(event.tags, 'title')).toBe('Issue #4');
    expect(getEventTag(event.tags, 'published_at')).toBe('1700000000');
    expect(getEventTag(event.tags, 'image')).toBe('https://example.com/i.png');
    expect(getEventTag(event.tags, 'r')).toBe('https://news.example.com/i/4');
    expect(getEventTag(event.tags, 'summary')).toBe('Welcome to the week.');
    expect(event.tags.filter((t) => t[0] === 't').map((t) => t[1])).toEqual(['newsletter', 'bitcoin']);
  });

  it('prefers the subtitle as summary and drops non-http canonical links', () => {
    const event = buildLongFormEvent({ ...base, subtitle: 'A sub', canonicalUrl: 'javascript:alert(1)' });
    expect(getEventTag(event.tags, 'summary')).toBe('A sub');
    expect(getEventTag(event.tags, 'r')).toBeUndefined();
  });

  it('keeps the d tag stable so re-publishing replaces the article', () => {
    const first = buildLongFormEvent(base);
    const second = buildLongFormEvent({ ...base, createdAt: 1_800_000_000 });
    expect(getEventTag(first.tags, 'd')).toBe(getEventTag(second.tags, 'd'));
  });

  it('rejects empty titles and empty content', () => {
    expect(() => buildLongFormEvent({ ...base, title: '  ' })).toThrow(/title/);
    expect(() => buildLongFormEvent({ ...base, content: NewsletterContentSchema.parse({}) })).toThrow(/no content/);
  });

  it('strips characters that are unsafe in the identifier', () => {
    expect(buildLongFormIdentifier('a/b c?d')).toBe('newsletter-abcd');
    expect(() => buildLongFormIdentifier('///')).toThrow();
  });

  it('renders markdown links only for http(s) URLs', () => {
    const md = newsletterContentToMarkdown(
      NewsletterContentSchema.parse({
        featuredArticles: [{ title: 'Bad', summary: 's', url: 'javascript:alert(1)' }],
      })
    );
    expect(md).toContain('### Bad');
    expect(md).not.toContain('javascript:');
  });

  it('produces a signable event whose naddr round-trips', () => {
    const secretKey = generateSecretKey();
    const pubkey = getPublicKey(secretKey);
    const event = finalizeEvent(buildLongFormEvent(base), secretKey);
    const identifier = getEventTag(event.tags, 'd')!;
    const decoded = nip19.decode(longFormNaddr(pubkey, identifier, ['wss://relay.example.com', 'https://bad']));
    expect(decoded.type).toBe('naddr');
    if (decoded.type !== 'naddr') throw new Error('unreachable');
    expect(decoded.data).toMatchObject({ kind: LONG_FORM_KIND, pubkey, identifier, relays: ['wss://relay.example.com'] });
  });
});
