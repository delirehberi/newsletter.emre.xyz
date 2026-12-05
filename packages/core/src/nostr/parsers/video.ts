/**
 * Kind 34235 / 34236 (NIP-71 Video Notes & Media Events) Parser
 * Extracts video stream URL, thumbnail, duration, title, and summary.
 */

import type { NostrEvent } from 'nostr-tools';
import { addressToNaddr, pubkeyToNpub } from '../nip19';

export interface ParsedVideo {
  id: string;
  naddr?: string;
  pubkey: string;
  npub: string;
  kind: number;
  identifier?: string;
  title: string;
  summary?: string;
  videoUrl: string;
  thumbnailUrl?: string;
  durationSeconds?: number;
  tags: string[];
  createdAt: number;
}

export function parseVideoEvent(event: NostrEvent): ParsedVideo {
  if (event.kind !== 34235 && event.kind !== 34236 && event.kind !== 1063) {
    throw new Error(`Expected video event (kind 34235, 34236, or 1063), got Kind ${event.kind}`);
  }

  const npub = /^[0-9a-fA-F]{64}$/.test(event.pubkey) ? pubkeyToNpub(event.pubkey) : event.pubkey;
  let identifier: string | undefined;
  let title = 'Untitled Video';
  let summary: string | undefined;
  let videoUrl = '';
  let thumbnailUrl: string | undefined;
  let durationSeconds: number | undefined;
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
    } else if (name === 'thumb' || name === 'image') {
      thumbnailUrl = val.trim();
    } else if (name === 'url') {
      videoUrl = val.trim();
    } else if (name === 'duration') {
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed) && parsed > 0) {
        durationSeconds = parsed;
      }
    } else if (name === 't') {
      tags.push(val.toLowerCase());
    }
  }

  // If no explicit 'url' tag, check event content for video url
  if (!videoUrl) {
    const urlMatch = event.content.match(/https?:\/\/[^\s]+\.(?:mp4|webm|m3u8|mov)/i);
    if (urlMatch && urlMatch[0]) {
      videoUrl = urlMatch[0];
    }
  }

  let naddr: string | undefined;
  if (identifier && (event.kind === 34235 || event.kind === 34236)) {
    naddr = addressToNaddr(event.kind, event.pubkey, identifier);
  }

  const cleanSummary = summary?.trim() || (event.content && !event.content.trim().startsWith('http') ? event.content.slice(0, 280).trim() : undefined);

  return {
    id: event.id,
    naddr,
    pubkey: event.pubkey,
    npub,
    kind: event.kind,
    identifier,
    title,
    summary: cleanSummary,
    videoUrl,
    thumbnailUrl,
    durationSeconds,
    tags,
    createdAt: event.created_at,
  };
}

/**
 * Validates whether a parsed media event contains meaningful commentary/caption
 * or a real audio/video stream, preventing raw uncaptioned image uploads from appearing.
 */
export function isValidMediaHighlight(video: ParsedVideo): boolean {
  if (!video.videoUrl || !video.videoUrl.startsWith('http')) {
    return false;
  }

  const isAudioVideo = /\.(mp4|webm|m3u8|mov|mp3|wav|ogg|m4a)(\?|$)/i.test(video.videoUrl);
  const hasMeaningfulSummary = Boolean(
    video.summary &&
    video.summary.trim().length >= 10 &&
    !video.summary.trim().startsWith('http')
  );
  const hasMeaningfulTitle = Boolean(
    video.title &&
    video.title !== 'Untitled Video' &&
    video.title.trim().length >= 3 &&
    !video.title.startsWith('http')
  );

  // For Kind 1063 (file metadata): must be audio/video or have substantive caption & title
  if (video.kind === 1063) {
    if (!isAudioVideo && (!hasMeaningfulSummary || !hasMeaningfulTitle)) {
      return false;
    }
  }

  // Reject generic untitled media with no commentary
  if (!hasMeaningfulTitle && !hasMeaningfulSummary) {
    return false;
  }

  return true;
}
