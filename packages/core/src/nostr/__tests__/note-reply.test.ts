import { describe, it, expect } from 'vitest';
import type { NostrEvent } from 'nostr-tools';
import { parseNoteEvent } from '../parsers/note';

const AUTHOR_PUBKEY = 'a'.repeat(64);
const ROOT_EVENT_ID = 'b'.repeat(64);
const PARENT_EVENT_ID = 'c'.repeat(64);
const QUOTED_EVENT_ID = 'd'.repeat(64);

function noteWithTags(tags: string[][]): NostrEvent {
  return {
    id: 'e'.repeat(64),
    pubkey: AUTHOR_PUBKEY,
    created_at: 1700000000,
    kind: 1,
    tags,
    content: 'hello nostr',
    sig: 'f'.repeat(128),
  };
}

describe('parseNoteEvent reply detection', () => {
  it('treats a note that only quotes another note as a root', () => {
    const parsed = parseNoteEvent(noteWithTags([['e', QUOTED_EVENT_ID, '', 'mention']]));

    expect(parsed.isRoot).toBe(true);
    expect(parsed.isReply).toBe(false);
    expect(parsed.replyToEventId).toBeUndefined();
  });

  it('uses the reply-marked e-tag as the parent, ignoring mention tags', () => {
    const parsed = parseNoteEvent(
      noteWithTags([
        ['e', ROOT_EVENT_ID, '', 'root'],
        ['e', QUOTED_EVENT_ID, '', 'mention'],
        ['e', PARENT_EVENT_ID, '', 'reply'],
      ])
    );

    expect(parsed.isReply).toBe(true);
    expect(parsed.replyToEventId).toBe(PARENT_EVENT_ID);
  });

  it('treats a lone root marker as a reply to the thread root', () => {
    const parsed = parseNoteEvent(noteWithTags([['e', ROOT_EVENT_ID, '', 'root']]));

    expect(parsed.isReply).toBe(true);
    expect(parsed.replyToEventId).toBe(ROOT_EVENT_ID);
  });

  it('reads the last unmarked e-tag as the parent in the deprecated positional form', () => {
    const parsed = parseNoteEvent(noteWithTags([['e', ROOT_EVENT_ID], ['e', PARENT_EVENT_ID]]));

    expect(parsed.isReply).toBe(true);
    expect(parsed.replyToEventId).toBe(PARENT_EVENT_ID);
  });
});
