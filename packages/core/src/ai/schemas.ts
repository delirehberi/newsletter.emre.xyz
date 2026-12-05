/**
 * Structured Newsletter Schema Definitions
 * Validated with Zod and provided to Gemini for structured JSON generation.
 */

import { z } from 'zod';
import { GEMINI_MODELS, type GeminiModelName } from './models';
import { NOSTR_LINK_PROVIDERS, type NostrWebClientProvider } from '../nostr/nip19';
import { NOSTR_CONTENT_KINDS, type NostrContentType } from '../nostr/ingestion';

export const FeaturedArticleItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `art_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this article block'),
  title: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Featured Article'))
    .describe('Engaging headline for this article or major theme'),
  summary: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Comprehensive multi-paragraph summary written in editorial style'),
  keyTakeaways: z
    .union([z.array(z.string()), z.string().transform((s) => [s])])
    .nullish()
    .transform((v) => (Array.isArray(v) ? v.filter(Boolean) : []))
    .default([])
    .describe('2-4 actionable bullet points or insights'),
  readTimeMinutes: z.coerce
    .number()
    .int()
    .positive()
    .nullish()
    .transform((v) => (v && v > 0 ? v : 3))
    .default(3)
    .describe('Estimated reading time in minutes'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Original Nostr article link or reference URL'),
  imageUrl: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Banner or cover image URL if present'),
});

export const QuickTakeItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `qt_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this quick take'),
  category: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'General'))
    .describe('Category or tag (e.g. Bitcoin, Tech, Nostr, Culture, Opinion)'),
  summary: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Crisp 1-2 sentence takeaway of a short note or discussion'),
  originalNoteId: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Original Nostr note ID or nevent'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Direct link to source note on Nostr web client'),
  authorName: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Author or participant name'),
});

export const MediaHighlightItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `med_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this media item'),
  title: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Media Highlight'))
    .describe('Short descriptive title of the media piece'),
  description: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('1-2 sentence context of why this media is notable'),
  mediaUrl: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Direct URL to video, audio, or high-res image'),
  noteUrl: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Direct Nostr web client link to the note containing this media'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Alternative reference link to note or media'),
  thumbnailUrl: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Thumbnail preview image URL'),
  type: z
    .preprocess((val) => {
      if (val === 'audio' || val === 'image') return val;
      return 'video';
    }, z.enum(['video', 'audio', 'image']))
    .default('video')
    .describe('Media format type'),
  duration: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Duration string (e.g. "04:32")'),
});

export const SupporterShoutoutItemSchema = z.object({
  pubkey: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Hex pubkey of supporter'),
  npub: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Bech32 npub identifier'),
  name: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Supporter'))
    .describe('Supporter display name or npub shorthand'),
  nip05: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Supporter NIP-05 identifier'),
  totalSats: z.coerce
    .number()
    .int()
    .nonnegative()
    .nullish()
    .transform((v) => (v && v >= 0 ? v : 0))
    .default(0)
    .describe('Total satoshis zapped this week'),
  comment: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Personal zap note or comment'),
});

export const HighlightQuoteItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `hl_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this quote/highlight'),
  quote: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('The highlighted text passage or noteworthy quote'),
  sourceTitle: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Title of the source article or post'),
  sourceUrl: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Direct URL or Nostr link to source material'),
  author: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Original creator or speaker of the quoted snippet'),
  comment: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Curator editorial thought or reflection on this quote'),
});

export const CuratedReadingItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `read_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this curated reading item'),
  title: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Curated Article'))
    .describe('Article or link title'),
  summary: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Brief takeaway or curator recommendation notes'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Link to article or bookmark set item'),
  author: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Author or publication name'),
});

export const UpcomingEventItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `evt_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this calendar event'),
  title: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Upcoming Event'))
    .describe('Event title or meetup name'),
  date: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Formatted date and time string with timezone if applicable'),
  location: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Physical venue or virtual call link'),
  description: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Event summary or agenda'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Event naddr or external registration link'),
});

export const LiveStreamItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `stream_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this stream item'),
  title: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Live Stream Broadcast'))
    .describe('Broadcast title or Space topic'),
  status: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'live'))
    .describe('Stream status (live, ended, planned)'),
  summary: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Key discussion points or guest summary'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Stream broadcast or recording replay link'),
});

export const CommunityPollItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `poll_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this poll item'),
  question: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Community Question'))
    .describe('Poll question or prompt'),
  options: z
    .array(z.string())
    .nullish()
    .transform((v) => (Array.isArray(v) ? v.filter(Boolean) : []))
    .default([])
    .describe('Available voting choices or options'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Direct link to vote on Nostr client'),
});

export const CodeReleaseItemSchema = z.object({
  id: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : `code_${Math.random().toString(36).slice(2, 9)}`))
    .describe('Unique identifier for this repository release'),
  repoName: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Open Source Project'))
    .describe('Repository or project name'),
  description: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe('Project summary, release notes, or patch highlights'),
  url: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Repository web URL or clone link'),
});

export const NewsletterContentSchema = z.object({
  issueTitle: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : 'Nostr Weekly Digest'))
    .describe('Compelling, catchy subject line / title for this newsletter issue'),
  issueSubtitle: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : undefined))
    .describe('Secondary headline / preview text (preheader)'),
  editorialIntro: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .describe(
      'A warm, cohesive, multi-paragraph opening editorial written in the author’s voice summarizing the weekly vibe, reflections, and key focus.'
    ),
  featuredArticles: z
    .array(FeaturedArticleItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Deep-dive articles or synthesized major threads from the week'),
  quickTakes: z
    .array(QuickTakeItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Bullet-style quick insights and notable discussions from short notes'),
  highlights: z
    .array(HighlightQuoteItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Notable quoted passages, excerpts, or NIP-84 highlights with context'),
  readingList: z
    .array(CuratedReadingItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Curated bookmarks, reading list recommendations, or watch list items'),
  upcomingEvents: z
    .array(UpcomingEventItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Upcoming scheduled calendar events, meetups, or workshops'),
  liveStreams: z
    .array(LiveStreamItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Live stream broadcasts, recorded spaces, or podcast replay links'),
  communityPolls: z
    .array(CommunityPollItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Interactive community polls or feedback questions'),
  codeReleases: z
    .array(CodeReleaseItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Open source code releases, git repo announcements, and patches'),
  mediaHighlights: z
    .array(MediaHighlightItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Video, podcast, or visual highlights from the author’s week'),
  topSupporters: z
    .array(SupporterShoutoutItemSchema)
    .nullish()
    .transform((v) => (Array.isArray(v) ? v : []))
    .default([])
    .describe('Leaderboard of top zap supporters with personalized gratitude'),
  closingThought: z
    .string()
    .nullish()
    .transform((v) => (v?.trim() ? v.trim() : ''))
    .default('')
    .describe('Concluding reflection, call-to-action, or question for readers'),
});

export type FeaturedArticleItem = z.infer<typeof FeaturedArticleItemSchema>;
export type QuickTakeItem = z.infer<typeof QuickTakeItemSchema>;
export type MediaHighlightItem = z.infer<typeof MediaHighlightItemSchema>;
export type SupporterShoutoutItem = z.infer<typeof SupporterShoutoutItemSchema>;
export type HighlightQuoteItem = z.infer<typeof HighlightQuoteItemSchema>;
export type CuratedReadingItem = z.infer<typeof CuratedReadingItemSchema>;
export type UpcomingEventItem = z.infer<typeof UpcomingEventItemSchema>;
export type LiveStreamItem = z.infer<typeof LiveStreamItemSchema>;
export type CommunityPollItem = z.infer<typeof CommunityPollItemSchema>;
export type CodeReleaseItem = z.infer<typeof CodeReleaseItemSchema>;
export type NewsletterContent = z.infer<typeof NewsletterContentSchema>;

/* -------------------------------------------------------------------------- */
/*                     POST /api/newsletters/synthesize input                  */
/* -------------------------------------------------------------------------- */

/** Maximum number of client-supplied Nostr events accepted by one synthesis request. */
export const MAX_SYNTHESIS_EVENTS = 1_000;
/** Maximum free-form instruction length forwarded to the model prompt. */
export const MAX_CUSTOM_INSTRUCTIONS_CHARS = 2_000;
/** Upper bound for an edition number. */
export const MAX_EDITION_NUMBER = 100_000;
/** Maximum tags per event; real-world events stay far below this. */
export const MAX_EVENT_TAGS = 2_000;
/** Highest kind number defined by NIP-01. */
const MAX_NOSTR_KIND = 65_535;
/** BCP-47 style language code (e.g. `en`, `pt-BR`); it is interpolated into the prompt, so it stays strict. */
const LANGUAGE_CODE_PATTERN = /^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8}){0,2}$/;
const HEX_64_PATTERN = /^[0-9a-f]{64}$/;
const HEX_128_PATTERN = /^[0-9a-f]{128}$/;

const GEMINI_MODEL_IDS = Object.keys(GEMINI_MODELS) as [GeminiModelName, ...GeminiModelName[]];
const LINK_PROVIDER_IDS = NOSTR_LINK_PROVIDERS.map((p) => p.id) as [
  NostrWebClientProvider,
  ...NostrWebClientProvider[],
];
const CONTENT_TYPE_IDS = Object.keys(NOSTR_CONTENT_KINDS) as [NostrContentType, ...NostrContentType[]];

/** Structural shape of a signed NIP-01 event. Signature validity is checked separately. */
export const SignedNostrEventSchema = z
  .object({
    id: z.string().regex(HEX_64_PATTERN),
    pubkey: z.string().regex(HEX_64_PATTERN),
    sig: z.string().regex(HEX_128_PATTERN),
    kind: z.number().int().min(0).max(MAX_NOSTR_KIND),
    created_at: z.number().int().nonnegative(),
    content: z.string(),
    tags: z.array(z.array(z.string())).max(MAX_EVENT_TAGS),
  })
  .strip();

const unixSeconds = z.number().int().nonnegative();

export const SynthesizeRequestSchema = z
  .object({
    modelTier: z.enum(GEMINI_MODEL_IDS).default('gemini-3.8-flash'),
    targetLanguage: z.string().max(35).regex(LANGUAGE_CODE_PATTERN).default('en'),
    linkProvider: z.enum(LINK_PROVIDER_IDS).default('primal'),
    // Template slugs live in @nostr-newsletter/templates, which core cannot import; the worker checks membership.
    templateSlug: z.string().min(1).max(64).default('atelier-magazine'),
    rawEvents: z.array(SignedNostrEventSchema).max(MAX_SYNTHESIS_EVENTS).default([]),
    contentTypes: z.array(z.enum(CONTENT_TYPE_IDS)).max(CONTENT_TYPE_IDS.length).optional(),
    includeNotes: z.boolean().optional(),
    includeArticles: z.boolean().optional(),
    includeVideos: z.boolean().optional(),
    includeZaps: z.boolean().optional(),
    includeHighlights: z.boolean().optional(),
    includeReading: z.boolean().optional(),
    includeWatching: z.boolean().optional(),
    includeBookmarks: z.boolean().optional(),
    includeEvents: z.boolean().optional(),
    includeLiveStreams: z.boolean().optional(),
    includeAudio: z.boolean().optional(),
    includePolls: z.boolean().optional(),
    includeGit: z.boolean().optional(),
    customInstructions: z.string().max(MAX_CUSTOM_INSTRUCTIONS_CHARS).optional(),
    editionNumber: z.number().int().min(1).max(MAX_EDITION_NUMBER).optional(),
    sourceDateRangeStart: unixSeconds.optional(),
    sourceDateRangeEnd: unixSeconds.optional(),
  })
  // Unknown keys are rejected, which also refuses the removed client-built `authorActivity` payload.
  .strict()
  .refine(
    (body) =>
      body.sourceDateRangeStart === undefined ||
      body.sourceDateRangeEnd === undefined ||
      body.sourceDateRangeStart <= body.sourceDateRangeEnd,
    { message: 'sourceDateRangeStart must not be after sourceDateRangeEnd', path: ['sourceDateRangeStart'] }
  );

export type SignedNostrEvent = z.infer<typeof SignedNostrEventSchema>;
export type SynthesizeRequest = z.infer<typeof SynthesizeRequestSchema>;
