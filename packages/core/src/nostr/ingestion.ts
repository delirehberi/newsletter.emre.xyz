/**
 * Nostr Author Activity Aggregator
 * Processes raw Nostr events from relays and produces a structured, normalized activity graph.
 */

import type { NostrEvent } from 'nostr-tools';
import { normalizeToHexPubkey, pubkeyToNpub } from './nip19';
import { parseProfileEvent, type ParsedProfile } from './parsers/profile';
import { parseNoteEvent, type ParsedNote } from './parsers/note';
import { parseArticleEvent, type ParsedArticle } from './parsers/article';
import { parseVideoEvent, isValidMediaHighlight, type ParsedVideo } from './parsers/video';
import { verifyZapReceipt, aggregateZapLeaderboard, type ParsedZap, type ZapLeaderboardEntry } from './parsers/zaps';
import { parseHighlightEvent, type ParsedHighlight } from './parsers/highlight';
import { parseCalendarEvent, type ParsedCalendarEvent } from './parsers/calendar';
import { parseLiveStreamEvent, type ParsedLiveStream } from './parsers/livestream';
import { parseCuratedSetEvent, type ParsedCuratedSet } from './parsers/sets';
import { parsePollEvent, type ParsedPoll } from './parsers/poll';
import { parseGitRepoEvent, parseGitPatchEvent, type ParsedGitRepo, type ParsedGitPatch } from './parsers/git';
import { parseCuratedListEvent, parseRepostEvent, type ParsedCuratedList, type ParsedRepost } from './parsers/lists';

export type NostrContentType =
  | 'articles'
  | 'notes'
  | 'videos'
  | 'zaps'
  | 'highlights'
  | 'reading'
  | 'watching'
  | 'bookmarks'
  | 'events'
  | 'livestreams'
  | 'audio'
  | 'polls'
  | 'git';

export const NOSTR_CONTENT_KINDS: Record<NostrContentType, number[]> = {
  articles: [30023],
  notes: [1, 6, 16],
  videos: [34235, 34236, 1063],
  zaps: [9735],
  highlights: [9802],
  reading: [30004],
  watching: [30005],
  bookmarks: [10003, 30001, 30003],
  events: [31922, 31923, 31924],
  livestreams: [30311],
  audio: [31337, 30007],
  polls: [1068],
  git: [30617, 1617, 1621],
};

export interface IngestionFilterOptions {
  contentTypes?: NostrContentType[];
  includeNotes?: boolean;
  includeArticles?: boolean;
  includeVideos?: boolean;
  includeZaps?: boolean;
  includeHighlights?: boolean;
  includeReading?: boolean;
  includeWatching?: boolean;
  includeBookmarks?: boolean;
  includeEvents?: boolean;
  includeLiveStreams?: boolean;
  includeAudio?: boolean;
  includePolls?: boolean;
  includeGit?: boolean;
  /**
   * LNURL `nostrPubkey` of the author's Lightning address. Zap receipts are only counted when signed
   * by this key; without it no zap is counted (see `resolveAuthorZapReceiptSigner`).
   */
  zapReceiptSignerPubkey?: string;
}

export function resolveFilterFlags(filter?: IngestionFilterOptions): {
  includeNotes: boolean;
  includeArticles: boolean;
  includeVideos: boolean;
  includeZaps: boolean;
  includeHighlights: boolean;
  includeReading: boolean;
  includeWatching: boolean;
  includeBookmarks: boolean;
  includeEvents: boolean;
  includeLiveStreams: boolean;
  includeAudio: boolean;
  includePolls: boolean;
  includeGit: boolean;
} {
  if (!filter) {
    return {
      includeNotes: true,
      includeArticles: true,
      includeVideos: true,
      includeZaps: true,
      includeHighlights: true,
      includeReading: true,
      includeWatching: true,
      includeBookmarks: true,
      includeEvents: true,
      includeLiveStreams: true,
      includeAudio: true,
      includePolls: true,
      includeGit: true,
    };
  }
  if (filter.contentTypes && Array.isArray(filter.contentTypes)) {
    const types = new Set(filter.contentTypes);
    return {
      includeNotes: filter.includeNotes !== undefined ? filter.includeNotes : types.has('notes'),
      includeArticles: filter.includeArticles !== undefined ? filter.includeArticles : types.has('articles'),
      includeVideos: filter.includeVideos !== undefined ? filter.includeVideos : types.has('videos'),
      includeZaps: filter.includeZaps !== undefined ? filter.includeZaps : types.has('zaps'),
      includeHighlights: filter.includeHighlights !== undefined ? filter.includeHighlights : types.has('highlights'),
      includeReading: filter.includeReading !== undefined ? filter.includeReading : types.has('reading'),
      includeWatching: filter.includeWatching !== undefined ? filter.includeWatching : types.has('watching'),
      includeBookmarks: filter.includeBookmarks !== undefined ? filter.includeBookmarks : types.has('bookmarks'),
      includeEvents: filter.includeEvents !== undefined ? filter.includeEvents : types.has('events'),
      includeLiveStreams: filter.includeLiveStreams !== undefined ? filter.includeLiveStreams : types.has('livestreams'),
      includeAudio: filter.includeAudio !== undefined ? filter.includeAudio : types.has('audio'),
      includePolls: filter.includePolls !== undefined ? filter.includePolls : types.has('polls'),
      includeGit: filter.includeGit !== undefined ? filter.includeGit : types.has('git'),
    };
  }
  return {
    includeNotes: filter.includeNotes ?? true,
    includeArticles: filter.includeArticles ?? true,
    includeVideos: filter.includeVideos ?? true,
    includeZaps: filter.includeZaps ?? true,
    includeHighlights: filter.includeHighlights ?? true,
    includeReading: filter.includeReading ?? true,
    includeWatching: filter.includeWatching ?? true,
    includeBookmarks: filter.includeBookmarks ?? true,
    includeEvents: filter.includeEvents ?? true,
    includeLiveStreams: filter.includeLiveStreams ?? true,
    includeAudio: filter.includeAudio ?? true,
    includePolls: filter.includePolls ?? true,
    includeGit: filter.includeGit ?? true,
  };
}

export interface NostrAuthorActivity {
  pubkey: string;
  npub: string;
  profile?: ParsedProfile;
  notes: ParsedNote[];
  articles: ParsedArticle[];
  videos: ParsedVideo[];
  zaps: ParsedZap[];
  highlights: ParsedHighlight[];
  calendarEvents: ParsedCalendarEvent[];
  liveStreams: ParsedLiveStream[];
  curatedSets: ParsedCuratedSet[];
  polls: ParsedPoll[];
  gitRepos: ParsedGitRepo[];
  gitPatches: ParsedGitPatch[];
  topSupporters: ZapLeaderboardEntry[];
  curatedLists: ParsedCuratedList[];
  reposts: ParsedRepost[];
  stats: {
    totalNotes: number;
    totalArticles: number;
    totalVideos: number;
    totalZapsReceived: number;
    totalSatsReceived: number;
    totalHighlights: number;
    totalCalendarEvents: number;
    totalLiveStreams: number;
    totalCuratedSets: number;
    totalPolls: number;
    totalGitRepos: number;
  };
}

const REPLACEABLE_KIND_MIN = 10000;
const REPLACEABLE_KIND_MAX = 20000;
const ADDRESSABLE_KIND_MIN = 30000;
const ADDRESSABLE_KIND_MAX = 40000;

export function isReplaceableKind(kind: number): boolean {
  return (
    kind === 0 ||
    kind === 3 ||
    (kind >= REPLACEABLE_KIND_MIN && kind < REPLACEABLE_KIND_MAX) ||
    (kind >= ADDRESSABLE_KIND_MIN && kind < ADDRESSABLE_KIND_MAX)
  );
}

/**
 * Replaceable and addressable events are versioned by (kind, pubkey, d). Only the newest version of each
 * key is kept; ties on `created_at` go to the lowest event id, as NIP-01 specifies.
 */
export function replaceableKey(event: NostrEvent): string {
  const isAddressable = event.kind >= ADDRESSABLE_KIND_MIN && event.kind < ADDRESSABLE_KIND_MAX;
  const dTagValue = isAddressable ? (event.tags.find((tag) => tag[0] === 'd')?.[1] ?? '') : '';
  return `${event.kind}:${event.pubkey}:${dTagValue}`;
}

export function isNewerVersion(candidate: NostrEvent, current: NostrEvent): boolean {
  if (candidate.created_at !== current.created_at) {
    return candidate.created_at > current.created_at;
  }
  return candidate.id < current.id;
}

export function dropSupersededReplaceableEvents(events: NostrEvent[]): NostrEvent[] {
  const latestByKey = new Map<string, NostrEvent>();
  for (const event of events) {
    if (!isReplaceableKind(event.kind)) continue;
    const key = replaceableKey(event);
    const current = latestByKey.get(key);
    if (!current || isNewerVersion(event, current)) {
      latestByKey.set(key, event);
    }
  }
  return events.filter((event) => !isReplaceableKind(event.kind) || latestByKey.get(replaceableKey(event)) === event);
}

/**
 * Normalizes and categorizes a collection of Nostr events for an author.
 */
export function processNostrAuthorEvents(
  authorInput: string,
  events: NostrEvent[],
  filter?: IngestionFilterOptions
): NostrAuthorActivity {
  const authorPubkey = normalizeToHexPubkey(authorInput);
  const npub = pubkeyToNpub(authorPubkey);
  const flags = resolveFilterFlags(filter);

  let profile: ParsedProfile | undefined;
  const allProfiles = new Map<string, ParsedProfile>();
  const notes: ParsedNote[] = [];
  const articles: ParsedArticle[] = [];
  const videos: ParsedVideo[] = [];
  const zaps: ParsedZap[] = [];
  const highlights: ParsedHighlight[] = [];
  const calendarEvents: ParsedCalendarEvent[] = [];
  const liveStreams: ParsedLiveStream[] = [];
  const curatedSets: ParsedCuratedSet[] = [];
  const polls: ParsedPoll[] = [];
  const gitRepos: ParsedGitRepo[] = [];
  const gitPatches: ParsedGitPatch[] = [];
  const curatedLists: ParsedCuratedList[] = [];
  const reposts: ParsedRepost[] = [];

  const seenEventIds = new Set<string>();

  for (const event of dropSupersededReplaceableEvents(events)) {
    if (seenEventIds.has(event.id)) continue;
    seenEventIds.add(event.id);

    try {
      switch (event.kind) {
        case 0: {
          const parsed = parseProfileEvent(event);
          const existing = allProfiles.get(event.pubkey);
          if (!existing || parsed.updatedAt > existing.updatedAt) {
            allProfiles.set(event.pubkey, parsed);
          }
          if (event.pubkey === authorPubkey) {
            if (!profile || parsed.updatedAt > profile.updatedAt) {
              profile = parsed;
            }
          }
          break;
        }
        case 1:
          if (flags.includeNotes && event.pubkey === authorPubkey) {
            notes.push(parseNoteEvent(event));
          }
          break;
        case 30023:
          if (flags.includeArticles && event.pubkey === authorPubkey) {
            articles.push(parseArticleEvent(event));
          }
          break;
        case 34235:
        case 34236:
        case 1063:
          if (flags.includeVideos && event.pubkey === authorPubkey) {
            const parsed = parseVideoEvent(event);
            if (isValidMediaHighlight(parsed)) {
              videos.push(parsed);
            }
          }
          break;
        case 9735: {
          if (flags.includeZaps) {
            const zap = verifyZapReceipt(event, {
              authorPubkey,
              receiptSignerPubkey: filter?.zapReceiptSignerPubkey,
            });
            if (zap) {
              zaps.push(zap);
            }
          }
          break;
        }
        case 9802:
          if (flags.includeHighlights && event.pubkey === authorPubkey) {
            highlights.push(parseHighlightEvent(event));
          }
          break;
        case 31922:
        case 31923:
        case 31924:
          if (flags.includeEvents && event.pubkey === authorPubkey) {
            calendarEvents.push(parseCalendarEvent(event));
          }
          break;
        case 30311:
          if (flags.includeLiveStreams && event.pubkey === authorPubkey) {
            liveStreams.push(parseLiveStreamEvent(event));
          }
          break;
        case 30004:
          if (flags.includeReading && event.pubkey === authorPubkey) {
            curatedSets.push(parseCuratedSetEvent(event));
            curatedLists.push(parseCuratedListEvent(event));
          }
          break;
        case 30005:
          if (flags.includeWatching && event.pubkey === authorPubkey) {
            curatedSets.push(parseCuratedSetEvent(event));
            curatedLists.push(parseCuratedListEvent(event));
          }
          break;
        case 30007:
        case 31337:
          if (flags.includeAudio && event.pubkey === authorPubkey) {
            curatedSets.push(parseCuratedSetEvent(event));
          }
          break;
        case 10003:
        case 30001:
        case 30003:
          if (flags.includeBookmarks && event.pubkey === authorPubkey) {
            curatedSets.push(parseCuratedSetEvent(event));
            if (event.kind === 30001) {
              curatedLists.push(parseCuratedListEvent(event));
            }
          }
          break;
        case 30000:
          if (flags.includeNotes && event.pubkey === authorPubkey) {
            curatedLists.push(parseCuratedListEvent(event));
          }
          break;
        case 1068:
          if (flags.includePolls && event.pubkey === authorPubkey) {
            polls.push(parsePollEvent(event));
          }
          break;
        case 30617:
          if (flags.includeGit && event.pubkey === authorPubkey) {
            gitRepos.push(parseGitRepoEvent(event));
          }
          break;
        case 1617:
        case 1621:
          if (flags.includeGit && event.pubkey === authorPubkey) {
            gitPatches.push(parseGitPatchEvent(event));
          }
          break;
        case 6:
        case 16:
          if (flags.includeNotes && event.pubkey === authorPubkey) {
            reposts.push(parseRepostEvent(event));
          }
          break;
      }
    } catch {
      // Ignore individually malformed events to ensure resilience
      continue;
    }
  }

  // Sort chronologically (newest first)
  notes.sort((a, b) => b.createdAt - a.createdAt);
  articles.sort((a, b) => b.publishedAt - a.publishedAt);
  videos.sort((a, b) => b.createdAt - a.createdAt);
  zaps.sort((a, b) => b.createdAt - a.createdAt);
  highlights.sort((a, b) => b.createdAt - a.createdAt);
  calendarEvents.sort((a, b) => (b.startTimestamp ?? b.createdAt) - (a.startTimestamp ?? a.createdAt));
  liveStreams.sort((a, b) => (b.startsAt ?? b.createdAt) - (a.startsAt ?? a.createdAt));
  curatedSets.sort((a, b) => b.createdAt - a.createdAt);
  polls.sort((a, b) => b.createdAt - a.createdAt);
  gitRepos.sort((a, b) => b.createdAt - a.createdAt);
  gitPatches.sort((a, b) => b.createdAt - a.createdAt);

  const topSupporters = aggregateZapLeaderboard(zaps, 10, allProfiles);
  const totalSatsReceived = zaps.reduce((acc, z) => acc + z.amountSats, 0);

  return {
    pubkey: authorPubkey,
    npub,
    profile,
    notes,
    articles,
    videos,
    zaps,
    highlights,
    calendarEvents,
    liveStreams,
    curatedSets,
    polls,
    gitRepos,
    gitPatches,
    topSupporters,
    curatedLists,
    reposts,
    stats: {
      totalNotes: notes.length,
      totalArticles: articles.length,
      totalVideos: videos.length,
      totalZapsReceived: zaps.length,
      totalSatsReceived,
      totalHighlights: highlights.length,
      totalCalendarEvents: calendarEvents.length,
      totalLiveStreams: liveStreams.length,
      totalCuratedSets: curatedSets.length,
      totalPolls: polls.length,
      totalGitRepos: gitRepos.length,
    },
  };
}

