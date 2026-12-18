/**
 * Kind 1 (Short Text Note) Parser
 * Extracts media URLs, resolves nostr:... mentions, and categorizes root vs reply.
 */

import type { NostrEvent } from 'nostr-tools';
import { noteIdToNote, pubkeyToNpub } from '../nip19';

export interface ParsedNote {
  id: string;
  noteId: string;
  pubkey: string;
  npub: string;
  createdAt: number;
  content: string;
  cleanContent: string;
  isReply: boolean;
  isRoot: boolean;
  replyToEventId?: string;
  replyToPubkey?: string;
  imageUrls: string[];
  videoUrls: string[];
  linkUrls: string[];
  hashtags: string[];
  mentionedPubkeys: string[];
}

const IMAGE_REGEX = /(https?:\/\/[^\s]+\.(?:png|jpe?g|gif|webp|svg)(?:\?[^\s]*)?)/gi;
const VIDEO_REGEX = /(https?:\/\/[^\s]+\.(?:mp4|webm|mov|m4v)(?:\?[^\s]*)?)/gi;
const GENERIC_URL_REGEX = /(https?:\/\/[^\s]+)/gi;
export const NOSTR_MENTION_REGEX = /(nostr:(npub1[a-z0-9]+|note1[a-z0-9]+|nevent1[a-z0-9]+|nprofile1[a-z0-9]+|naddr1[a-z0-9]+))/gi;

export function parseNoteEvent(event: NostrEvent): ParsedNote {
  if (event.kind !== 1) {
    throw new Error(`Expected Kind 1 event, got Kind ${event.kind}`);
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;
  let noteId = event.id;
  if (/^[0-9a-fA-F]{64}$/.test(event.id)) {
    try {
      noteId = noteIdToNote(event.id);
    } catch {
      noteId = event.id;
    }
  }

  // Parse tags for e (event) and p (pubkey) references
  let replyToPubkey: string | undefined;
  const mentionedPubkeys: string[] = [];
  const hashtags: string[] = [];
  const eventTags: string[][] = [];

  for (const tag of event.tags) {
    if (tag[0] === 'e' && tag[1]) {
      eventTags.push(tag);
    }
    if (tag[0] === 'p' && tag[1]) {
      mentionedPubkeys.push(tag[1]);
      if (!replyToPubkey) {
        replyToPubkey = tag[1];
      }
    }
    if (tag[0] === 't' && tag[1]) {
      hashtags.push(tag[1].toLowerCase());
    }
  }

  // NIP-10: a 'reply' marker names the direct parent, a lone 'root' marker names the thread root (which is
  // also the parent). 'mention' and other markers are quotes or references, not replies. Without any markers
  // (deprecated positional form) the last unmarked e-tag is the parent.
  const markedReplyTag = eventTags.find((tag) => tag[3] === 'reply') ?? eventTags.find((tag) => tag[3] === 'root');
  const unmarkedEventTags = eventTags.filter((tag) => !tag[3]);
  const replyToEventId = markedReplyTag?.[1] ?? unmarkedEventTags[unmarkedEventTags.length - 1]?.[1];

  const isReply = replyToEventId !== undefined;
  const isRoot = !isReply;

  // Extract media URLs
  const imageUrls: string[] = [];
  const videoUrls: string[] = [];
  const linkUrls: string[] = [];

  const rawImages = event.content.match(IMAGE_REGEX) || [];
  for (const img of rawImages) {
    if (!imageUrls.includes(img)) imageUrls.push(img);
  }

  const rawVideos = event.content.match(VIDEO_REGEX) || [];
  for (const vid of rawVideos) {
    if (!videoUrls.includes(vid)) videoUrls.push(vid);
  }

  const allUrls = event.content.match(GENERIC_URL_REGEX) || [];
  for (const u of allUrls) {
    if (!imageUrls.includes(u) && !videoUrls.includes(u) && !linkUrls.includes(u)) {
      linkUrls.push(u);
    }
  }

  // Clean content (strip out naked media links that will be rendered as components)
  let cleanContent = event.content;
  for (const mediaUrl of [...imageUrls, ...videoUrls]) {
    cleanContent = cleanContent.replace(mediaUrl, '').trim();
  }

  return {
    id: event.id,
    noteId,
    pubkey: event.pubkey,
    npub,
    createdAt: event.created_at,
    content: event.content,
    cleanContent,
    isReply,
    isRoot,
    replyToEventId,
    replyToPubkey,
    imageUrls,
    videoUrls,
    linkUrls,
    hashtags,
    mentionedPubkeys,
  };
}
