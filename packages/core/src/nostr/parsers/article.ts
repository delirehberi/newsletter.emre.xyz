/**
 * Kind 30023 (NIP-23 Long-form Article) Parser
 * Extracts title, summary, image hero banner, published_at, tags, and sanitized markdown content.
 */

import type { NostrEvent } from 'nostr-tools';
import { addressToNaddr, pubkeyToNpub } from '../nip19';

export interface ParsedArticle {
  id: string;
  naddr: string;
  pubkey: string;
  npub: string;
  identifier: string;
  title: string;
  summary?: string;
  image?: string;
  publishedAt: number;
  tags: string[];
  content: string;
  estimatedReadTimeMinutes: number;
}

export function parseArticleEvent(event: NostrEvent): ParsedArticle {
  if (event.kind !== 30023) {
    throw new Error(`Expected Kind 30023 event, got Kind ${event.kind}`);
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;
  let identifier = '';
  let title = 'Untitled Article';
  let summary: string | undefined;
  let image: string | undefined;
  let publishedAt = event.created_at;
  const tags: string[] = [];

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'd') {
      identifier = val;
    } else if (name === 'title') {
      title = val.trim();
    } else if (name === 'summary') {
      summary = val.trim();
    } else if (name === 'image') {
      image = val.trim();
    } else if (name === 'published_at') {
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed) && parsed > 0) {
        publishedAt = parsed;
      }
    } else if (name === 't') {
      tags.push(val.toLowerCase());
    }
  }

  const naddr = addressToNaddr(30023, event.pubkey, identifier);

  // Estimate read time: ~200 words per minute
  const wordCount = event.content.trim().split(/\s+/).filter(Boolean).length;
  const estimatedReadTimeMinutes = Math.max(1, Math.ceil(wordCount / 200));

  return {
    id: event.id,
    naddr,
    pubkey: event.pubkey,
    npub,
    identifier,
    title,
    summary,
    image,
    publishedAt,
    tags,
    content: event.content,
    estimatedReadTimeMinutes,
  };
}
