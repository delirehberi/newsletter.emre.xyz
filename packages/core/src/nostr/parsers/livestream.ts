/**
 * Kind 30311 (NIP-53 Live Activities & Streams) Parser
 * Extracts live stream broadcasts, audio rooms, webinar recordings, status, and participants.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub, addressToNaddr } from '../nip19';

export type LiveStreamStatus = 'live' | 'ended' | 'planned';

export interface LiveParticipant {
  pubkey: string;
  npub: string;
  role?: string; // host, speaker, participant
}

export interface ParsedLiveStream {
  id: string;
  naddr: string;
  pubkey: string;
  npub: string;
  identifier: string;
  title: string;
  summary?: string;
  streamingUrl?: string;
  recordingUrl?: string;
  status: LiveStreamStatus;
  startsAt?: number;
  endsAt?: number;
  image?: string;
  participants: LiveParticipant[];
  hashtags: string[];
  createdAt: number;
}

export function parseLiveStreamEvent(event: NostrEvent): ParsedLiveStream {
  if (event.kind !== 30311) {
    throw new Error(`Expected Kind 30311 live stream event, got Kind ${event.kind}`);
  }

  const npub = pubkeyToNpub(event.pubkey);
  let identifier = '';
  let title = 'Live Stream Broadcast';
  let summary: string | undefined;
  let streamingUrl: string | undefined;
  let recordingUrl: string | undefined;
  let status: LiveStreamStatus = 'planned';
  let startsAt: number | undefined;
  let endsAt: number | undefined;
  let image: string | undefined;
  const participants: LiveParticipant[] = [];
  const hashtags: string[] = [];

  for (const tag of event.tags) {
    const [name, val, extra, role] = tag;
    if (!val) continue;

    if (name === 'd') {
      identifier = val;
    } else if (name === 'title' || name === 'name') {
      title = val.trim();
    } else if (name === 'summary') {
      summary = val.trim();
    } else if (name === 'streaming') {
      streamingUrl = val.trim();
    } else if (name === 'recording') {
      recordingUrl = val.trim();
    } else if (name === 'status') {
      const s = val.toLowerCase().trim();
      if (s === 'live' || s === 'ended' || s === 'planned') {
        status = s;
      }
    } else if (name === 'starts') {
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed)) startsAt = parsed;
    } else if (name === 'ends') {
      const parsed = parseInt(val, 10);
      if (!isNaN(parsed)) endsAt = parsed;
    } else if (name === 'image' || name === 'thumb') {
      image = val.trim();
    } else if (name === 'p') {
      participants.push({
        pubkey: val,
        npub: pubkeyToNpub(val),
        role: role || extra,
      });
    } else if (name === 't') {
      hashtags.push(val.toLowerCase().trim());
    }
  }

  const naddr = addressToNaddr(event.kind, event.pubkey, identifier);

  return {
    id: event.id,
    naddr,
    pubkey: event.pubkey,
    npub,
    identifier,
    title,
    summary: summary || (event.content ? event.content.trim() : undefined),
    streamingUrl,
    recordingUrl,
    status,
    startsAt,
    endsAt,
    image,
    participants,
    hashtags,
    createdAt: event.created_at,
  };
}
