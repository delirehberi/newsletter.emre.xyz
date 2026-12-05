/**
 * Kind 31922 / 31923 (NIP-52 Calendar Events) Parser
 * Extracts scheduled meetups, date/time based events, locations, links, and descriptions.
 */

import type { NostrEvent } from 'nostr-tools';
import { pubkeyToNpub, addressToNaddr } from '../nip19';

export interface ParsedCalendarEvent {
  id: string;
  naddr: string;
  pubkey: string;
  npub: string;
  identifier: string;
  title: string;
  summary?: string;
  description: string;
  start: string; // ISO date string or unix timestamp string
  startTimestamp?: number; // Normalized epoch second when applicable
  end?: string;
  endTimestamp?: number;
  timezone?: string;
  location?: string; // Physical venue address or virtual meeting URL
  image?: string;
  isAllDay: boolean;
  hashtags: string[];
  createdAt: number;
}

export function parseCalendarEvent(event: NostrEvent): ParsedCalendarEvent {
  if (event.kind !== 31922 && event.kind !== 31923) {
    throw new Error(`Expected Kind 31922 or 31923 calendar event, got Kind ${event.kind}`);
  }

  const isAllDay = event.kind === 31922;
  const npub = pubkeyToNpub(event.pubkey);
  let identifier = '';
  let title = 'Untitled Event';
  let summary: string | undefined;
  let start = '';
  let end: string | undefined;
  let timezone: string | undefined;
  let location: string | undefined;
  let image: string | undefined;
  const hashtags: string[] = [];

  for (const tag of event.tags) {
    const [name, val] = tag;
    if (!val) continue;

    if (name === 'd') {
      identifier = val;
    } else if (name === 'title' || name === 'name') {
      title = val.trim();
    } else if (name === 'summary') {
      summary = val.trim();
    } else if (name === 'start') {
      start = val.trim();
    } else if (name === 'end') {
      end = val.trim();
    } else if (name === 'start_tzid' || name === 'tz') {
      timezone = val.trim();
    } else if (name === 'location') {
      location = val.trim();
    } else if (name === 'image' || name === 'thumb') {
      image = val.trim();
    } else if (name === 't') {
      hashtags.push(val.toLowerCase().trim());
    }
  }

  // Calculate numeric timestamps when available
  let startTimestamp: number | undefined;
  if (start) {
    const parsedNum = parseInt(start, 10);
    if (!isNaN(parsedNum) && parsedNum > 100000000) {
      startTimestamp = parsedNum;
    } else {
      const parsedDate = Date.parse(start);
      if (!isNaN(parsedDate)) {
        startTimestamp = Math.floor(parsedDate / 1000);
      }
    }
  }

  let endTimestamp: number | undefined;
  if (end) {
    const parsedNum = parseInt(end, 10);
    if (!isNaN(parsedNum) && parsedNum > 100000000) {
      endTimestamp = parsedNum;
    } else {
      const parsedDate = Date.parse(end);
      if (!isNaN(parsedDate)) {
        endTimestamp = Math.floor(parsedDate / 1000);
      }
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
    summary,
    description: (event.content || '').trim(),
    start: start || new Date(event.created_at * 1000).toISOString(),
    startTimestamp: startTimestamp ?? event.created_at,
    end,
    endTimestamp,
    timezone,
    location,
    image,
    isAllDay,
    hashtags,
    createdAt: event.created_at,
  };
}
