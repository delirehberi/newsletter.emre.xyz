import { useState, type Dispatch, type SetStateAction } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchAuthorEventsInBrowser, type NostrContentType, type SignedNostrEvent } from '@nostr-newsletter/core';
import { DEFAULT_CONTENT_TYPES } from './studioConstants';
import { getFetchButtonLabel, toggleContentTypeSelection } from './contentSelection';

/** Relay permissions reported by a NIP-07 extension's `getRelays()` (NIP-07 spec). */
interface Nip07RelayPermissions {
  read: boolean;
  write: boolean;
}

/** Optional NIP-07 surface a browser signer extension may inject into `window.nostr`. */
interface Nip07Extension {
  getRelays?: () => Promise<Record<string, Nip07RelayPermissions>>;
}

declare global {
  interface Window {
    nostr?: Nip07Extension;
  }
}

type StudioClient = ReturnType<typeof useAuth>['client'];
type BrowserFetchResult = Awaited<ReturnType<typeof fetchAuthorEventsInBrowser>>;

const TIMEOUT_MS_BROWSER_FETCH = 8000;
const SECONDS_PER_DAY = 86400;
const MILLISECONDS_PER_SECOND = 1000;
const DEFAULT_SINCE_DAYS = 7;
const EMPTY_ACTIVITY_STATS: NostrActivityStats = {
  totalNotes: 0,
  totalArticles: 0,
  totalVideos: 0,
  totalZapsReceived: 0,
  totalSatsReceived: 0,
};

export interface NostrActivityStats {
  totalNotes: number;
  totalArticles: number;
  totalVideos: number;
  totalZapsReceived: number;
  totalSatsReceived: number;
  totalHighlights?: number;
  totalCalendarEvents?: number;
  totalLiveStreams?: number;
  totalCuratedSets?: number;
  totalPolls?: number;
  totalGitRepos?: number;
}

export interface StatusMessage {
  type: 'success' | 'error';
  text: string;
}

export interface NostrActivity {
  sinceDays: number;
  setSinceDays: (days: number) => void;
  selectedContentTypes: NostrContentType[];
  setSelectedContentTypes: (types: NostrContentType[]) => void;
  toggleContentType: (type: NostrContentType) => void;
  fetchButtonLabel: string;
  isFetchingActivity: boolean;
  activityStats: NostrActivityStats | null;
  fetchedEvents: SignedNostrEvent[];
  fetchProgress: { collected: number; relay: string } | null;
  fetchStatusMessage: StatusMessage | null;
  handleFetchActivity: () => Promise<void>;
  resetActivity: () => void;
}

/** Adds the relays from the saved profile JSON; malformed JSON is logged and ignored. */
function addProfileRelays(target: Set<string>, profileRelays: string | null | undefined): void {
  if (!profileRelays) return;
  try {
    const parsed: unknown = JSON.parse(profileRelays);
    if (!Array.isArray(parsed)) return;
    for (const relay of parsed) {
      if (typeof relay === 'string') target.add(relay);
    }
  } catch (err) {
    // Malformed profile relays: continue with extension and default relays.
    console.warn('[StudioView] Ignoring malformed profile relays:', err);
  }
}

/** Adds the NIP-07 extension's relays that allow reads or are not marked write-only. */
async function addExtensionRelays(target: Set<string>): Promise<void> {
  if (typeof window === 'undefined' || !window.nostr?.getRelays) return;
  try {
    const extRelays = await window.nostr.getRelays();
    if (!extRelays || typeof extRelays !== 'object') return;
    for (const [relayUrl, info] of Object.entries(extRelays)) {
      if (!info || info.write !== false) {
        target.add(relayUrl);
      }
    }
  } catch (err) {
    console.warn('[StudioView] Failed to read relays from extension:', err);
  }
}

/** The relays to query: the profile's relays first, then the extension's. */
async function collectUserRelays(profileRelays: string | null | undefined): Promise<string[]> {
  const userRelays = new Set<string>();
  addProfileRelays(userRelays, profileRelays);
  await addExtensionRelays(userRelays);
  return Array.from(userRelays);
}

interface RelayFetchRequest {
  pubkey: string;
  sinceDays: number;
  contentTypes: NostrContentType[];
  profileRelays: string | null | undefined;
  onProgress: (collected: number, relay: string) => void;
}

/** Reads the author's events straight from the relays in the browser. */
async function fetchRelayEvents(request: RelayFetchRequest): Promise<BrowserFetchResult> {
  const nowSec = Math.floor(Date.now() / MILLISECONDS_PER_SECOND);
  const since = request.sinceDays > 0 ? nowSec - request.sinceDays * SECONDS_PER_DAY : undefined;
  const relays = await collectUserRelays(request.profileRelays);
  return fetchAuthorEventsInBrowser(request.pubkey, {
    since,
    until: nowSec,
    contentTypes: request.contentTypes,
    relays,
    timeoutMs: TIMEOUT_MS_BROWSER_FETCH,
    onProgress: request.onProgress,
  });
}

export interface ActivitySummary {
  stats: NostrActivityStats;
  events: SignedNostrEvent[];
  totalEvents: number;
}

/** Hands the raw relay events to the worker, which dedupes, parses and aggregates them. */
async function summarizeActivity(
  client: StudioClient,
  pubkey: string,
  rawEvents: SignedNostrEvent[],
  contentTypes: NostrContentType[]
): Promise<ActivitySummary> {
  const res = await client.fetchNostrActivity({ pubkey, events: rawEvents, contentTypes });
  console.log('[StudioView] Worker processing response:', res);
  if (!res.success || !res.data) {
    throw new Error(res.error || 'Worker failed to process fetched events');
  }
  return {
    stats: res.data.stats ?? EMPTY_ACTIVITY_STATS,
    events: res.data.events ?? rawEvents,
    totalEvents: res.data.totalEvents,
  };
}

function noEventsMessage(relaysQueried: string[]): string {
  const relayNames = relaysQueried.map((r) => r.replace('wss://', '').split('/')[0]).join(', ');
  return `No events found on the connected relays (${relayNames}) for this pubkey. Try a longer time window.`;
}

function fetchedEventsMessage(totalEvents: number, relayCount: number): string {
  return `Fetched ${totalEvents} Nostr events from ${relayCount} relay${relayCount !== 1 ? 's' : ''}.`;
}

interface ActivitySelection {
  sinceDays: number;
  setSinceDays: Dispatch<SetStateAction<number>>;
  selectedContentTypes: NostrContentType[];
  setSelectedContentTypes: Dispatch<SetStateAction<NostrContentType[]>>;
  toggleContentType: (type: NostrContentType) => void;
  fetchButtonLabel: string;
}

/** Time window and content-type selection that drive the relay fetch. */
function useActivitySelection(): ActivitySelection {
  const [sinceDays, setSinceDays] = useState<number>(DEFAULT_SINCE_DAYS);
  const [selectedContentTypes, setSelectedContentTypes] = useState<NostrContentType[]>(DEFAULT_CONTENT_TYPES);

  const toggleContentType = (type: NostrContentType) => {
    setSelectedContentTypes((prev) => toggleContentTypeSelection(prev, type));
  };

  return {
    sinceDays,
    setSinceDays,
    selectedContentTypes,
    setSelectedContentTypes,
    toggleContentType,
    fetchButtonLabel: getFetchButtonLabel(selectedContentTypes),
  };
}

interface ActivityResults {
  activityStats: NostrActivityStats | null;
  setActivityStats: Dispatch<SetStateAction<NostrActivityStats | null>>;
  fetchedEvents: SignedNostrEvent[];
  setFetchedEvents: Dispatch<SetStateAction<SignedNostrEvent[]>>;
  fetchProgress: { collected: number; relay: string } | null;
  setFetchProgress: Dispatch<SetStateAction<{ collected: number; relay: string } | null>>;
  fetchStatusMessage: StatusMessage | null;
  setFetchStatusMessage: Dispatch<SetStateAction<StatusMessage | null>>;
  resetActivity: () => void;
}

/** Stats, events, progress and status produced by the latest fetch. */
function useActivityResults(): ActivityResults {
  const [activityStats, setActivityStats] = useState<NostrActivityStats | null>(null);
  const [fetchedEvents, setFetchedEvents] = useState<SignedNostrEvent[]>([]);
  const [fetchProgress, setFetchProgress] = useState<{ collected: number; relay: string } | null>(null);
  const [fetchStatusMessage, setFetchStatusMessage] = useState<StatusMessage | null>(null);

  const resetActivity = () => {
    setActivityStats(null);
    setFetchedEvents([]);
    setFetchProgress(null);
    setFetchStatusMessage(null);
  };

  return {
    activityStats,
    setActivityStats,
    fetchedEvents,
    setFetchedEvents,
    fetchProgress,
    setFetchProgress,
    fetchStatusMessage,
    setFetchStatusMessage,
    resetActivity,
  };
}

/** Runs the fetch: the browser reads the relays, then the worker summarizes the events. */
function useActivityFetch(selection: ActivitySelection, results: ActivityResults) {
  const { client, pubkey, profile } = useAuth();
  const [isFetchingActivity, setIsFetchingActivity] = useState<boolean>(false);
  const { sinceDays, selectedContentTypes } = selection;
  const { setActivityStats, setFetchedEvents, setFetchProgress, setFetchStatusMessage } = results;

  const handleFetchActivity = async () => {
    if (!pubkey) {
      setFetchStatusMessage({ type: 'error', text: 'No pubkey available. Please log in.' });
      return;
    }
    setIsFetchingActivity(true);
    setFetchProgress(null);
    setFetchStatusMessage(null);
    console.log('[StudioView] handleFetchActivity (browser-fetch) called — pubkey:', pubkey, 'sinceDays:', sinceDays);

    try {
      const { events: rawEvents, relaysQueried } = await fetchRelayEvents({
        pubkey,
        sinceDays,
        contentTypes: selectedContentTypes,
        profileRelays: profile?.relays,
        onProgress: (collected, relay) => setFetchProgress({ collected, relay }),
      });
      console.log('[StudioView] Browser relay fetch complete:', rawEvents.length, 'events from', relaysQueried.length, 'relays');

      if (rawEvents.length === 0) {
        setFetchStatusMessage({ type: 'error', text: noEventsMessage(relaysQueried) });
        return;
      }

      const summary = await summarizeActivity(client, pubkey, rawEvents, selectedContentTypes);
      setActivityStats(summary.stats);
      setFetchedEvents(summary.events);
      setFetchStatusMessage({ type: 'success', text: fetchedEventsMessage(summary.totalEvents, relaysQueried.length) });
    } catch (err) {
      console.error('[StudioView] handleFetchActivity error:', err);
      setFetchStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsFetchingActivity(false);
      setFetchProgress(null);
    }
  };

  return { isFetchingActivity, handleFetchActivity };
}

/**
 * Owns the Nostr ingestion state: time window, content-type selection, the
 * relay fetch in the browser and the worker-side aggregation of its results.
 */
export function useNostrActivity(): NostrActivity {
  const selection = useActivitySelection();
  const results = useActivityResults();
  const { isFetchingActivity, handleFetchActivity } = useActivityFetch(selection, results);

  return {
    ...selection,
    ...results,
    isFetchingActivity,
    handleFetchActivity,
  };
}
