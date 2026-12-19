import { describe, it, expect } from 'vitest';
import type { NostrEvent } from 'nostr-tools';
import { processNostrAuthorEvents } from '../ingestion';

const AUTHOR_PUBKEY = '1'.repeat(64);
const ARTICLE_KIND = 30023;

function article(id: string, identifier: string, createdAt: number, title: string): NostrEvent {
  return {
    id,
    pubkey: AUTHOR_PUBKEY,
    created_at: createdAt,
    kind: ARTICLE_KIND,
    tags: [
      ['d', identifier],
      ['title', title],
    ],
    content: `# ${title}`,
    sig: 's',
  };
}

describe('processNostrAuthorEvents replaceable events', () => {
  it('keeps only the newest version of an addressable event', () => {
    const older = article('a'.repeat(64), 'my-post', 1700000000, 'Draft');
    const newer = article('b'.repeat(64), 'my-post', 1700000500, 'Edited');

    const activity = processNostrAuthorEvents(AUTHOR_PUBKEY, [older, newer]);

    expect(activity.articles).toHaveLength(1);
    expect(activity.articles[0]?.title).toBe('Edited');
  });

  it('keeps the newest version even when it arrives before the older one', () => {
    const older = article('a'.repeat(64), 'my-post', 1700000000, 'Draft');
    const newer = article('b'.repeat(64), 'my-post', 1700000500, 'Edited');

    const activity = processNostrAuthorEvents(AUTHOR_PUBKEY, [newer, older]);

    expect(activity.articles.map((parsed) => parsed.title)).toEqual(['Edited']);
  });

  it('breaks created_at ties with the lowest event id, as NIP-01 specifies', () => {
    const higherId = article('f'.repeat(64), 'my-post', 1700000000, 'Higher id');
    const lowerId = article('0'.repeat(63) + '1', 'my-post', 1700000000, 'Lower id');

    const activity = processNostrAuthorEvents(AUTHOR_PUBKEY, [higherId, lowerId]);

    expect(activity.articles.map((parsed) => parsed.title)).toEqual(['Lower id']);
  });

  it('keeps addressable events with different d tags', () => {
    const first = article('a'.repeat(64), 'first-post', 1700000000, 'First');
    const second = article('b'.repeat(64), 'second-post', 1700000000, 'Second');

    const activity = processNostrAuthorEvents(AUTHOR_PUBKEY, [first, second]);

    expect(activity.articles).toHaveLength(2);
  });

  it('does not collapse regular notes that share content', () => {
    const noteA: NostrEvent = {
      id: 'a'.repeat(64),
      pubkey: AUTHOR_PUBKEY,
      created_at: 1700000000,
      kind: 1,
      tags: [],
      content: 'same words',
      sig: 's',
    };
    const noteB: NostrEvent = { ...noteA, id: 'b'.repeat(64), created_at: 1700000100 };

    const activity = processNostrAuthorEvents(AUTHOR_PUBKEY, [noteA, noteB]);

    expect(activity.notes).toHaveLength(2);
  });
});
