import type { NostrAuthorActivity } from '../nostr/ingestion';
import { getNostrClientEventUrl, getNostrClientProfileUrl, type NostrWebClientProvider } from '../nostr/nip19';
import type { NewsletterContent } from './schemas';

const HTTP_PROTOCOLS = new Set(['https:', 'http:']);
const UNSAFE_URL_CHARACTERS = /[\u0000-\u0020\u007f-\u009f<>"']/;

function isWebUrl(value: string): boolean {
  if (UNSAFE_URL_CHARACTERS.test(value)) return false;
  try {
    const url = new URL(value);
    return HTTP_PROTOCOLS.has(url.protocol) && !url.username && !url.password;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

/** Only normalized fields of the author's events can authorize external media URLs. */
function sourceUrls(activity: NostrAuthorActivity, provider: NostrWebClientProvider): Set<string> {
  const events = [...activity.notes, ...activity.articles, ...activity.videos, ...activity.highlights,
    ...activity.calendarEvents, ...activity.liveStreams, ...activity.curatedSets, ...activity.polls,
    ...activity.gitRepos, ...activity.gitPatches, ...activity.curatedLists, ...activity.reposts]
    .filter((event) => event.pubkey === activity.pubkey);
  const identifiers = events.flatMap((event) => [event.id,
    ...('noteId' in event ? [event.noteId] : []),
    ...('naddr' in event && event.naddr ? [event.naddr] : []),
    ...('sourceEventNote' in event && event.sourceEventNote ? [event.sourceEventNote] : []),
  ]);
  const urls = new Set(identifiers.map((id) => getNostrClientEventUrl(id, provider)));
  const media = events.flatMap((event) => [
      ...('imageUrls' in event ? event.imageUrls : []),
      ...('videoUrls' in event ? event.videoUrls : []),
      ...('image' in event ? [event.image] : []),
      ...('videoUrl' in event ? [event.videoUrl, event.thumbnailUrl] : []),
      ...('participants' in event ? [event.streamingUrl, event.recordingUrl] : []),
  ]);
  for (const url of media) {
    if (url && isWebUrl(url)) urls.add(url);
  }
  urls.add(getNostrClientProfileUrl(activity.npub, provider));
  for (const supporter of activity.topSupporters) {
    urls.add(getNostrClientProfileUrl(supporter.npub, provider));
  }
  return urls;
}

/** Apply after schema validation; exact matching rejects invented paths, queries, and lookalike hosts. */
export function filterSourceUrls(
  content: NewsletterContent,
  activity: NostrAuthorActivity,
  provider: NostrWebClientProvider = 'primal'
): NewsletterContent {
  const allowed = sourceUrls(activity, provider);
  const keep = (url: string | undefined): string | undefined =>
    url && isWebUrl(url) && allowed.has(url) ? url : undefined;
  const noteIds = new Set(activity.notes.filter((note) => note.pubkey === activity.pubkey)
    .flatMap((note) => [note.id, note.noteId]));
  return {
    ...content,
    featuredArticles: content.featuredArticles.map((item) => ({ ...item, url: keep(item.url), imageUrl: keep(item.imageUrl) })),
    quickTakes: content.quickTakes.map((item) => ({ ...item, url: keep(item.url),
      originalNoteId: item.originalNoteId && noteIds.has(item.originalNoteId) ? item.originalNoteId : undefined })),
    highlights: content.highlights.map((item) => ({ ...item, sourceUrl: keep(item.sourceUrl) })),
    readingList: content.readingList.map((item) => ({ ...item, url: keep(item.url) })),
    upcomingEvents: content.upcomingEvents.map((item) => ({ ...item, url: keep(item.url) })),
    liveStreams: content.liveStreams.map((item) => ({ ...item, url: keep(item.url) })),
    communityPolls: content.communityPolls.map((item) => ({ ...item, url: keep(item.url) })),
    codeReleases: content.codeReleases.map((item) => ({ ...item, url: keep(item.url) })),
    mediaHighlights: content.mediaHighlights.map((item) => ({ ...item, mediaUrl: keep(item.mediaUrl) || '',
      noteUrl: keep(item.noteUrl), url: keep(item.url), thumbnailUrl: keep(item.thumbnailUrl) })),
    // Templates build profile links from these identifiers, so bind them to the source leaderboard.
    topSupporters: content.topSupporters.flatMap((item) => {
      const source = activity.topSupporters.find((supporter) => supporter.pubkey === item.pubkey);
      return source ? [{ ...item, pubkey: source.pubkey, npub: source.npub }] : [];
    }),
  };
}
