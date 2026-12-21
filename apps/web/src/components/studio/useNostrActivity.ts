import { useState } from 'react';
import { useAuth } from '../../context/AuthContext';
import { fetchAuthorEventsInBrowser, type NostrContentType, type SignedNostrEvent } from '@nostr-newsletter/core';
import { DEFAULT_CONTENT_TYPES } from './studioConstants';
import { getFetchButtonLabel } from './contentSelection';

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

const TIMEOUT_MS_BROWSER_FETCH = 8000;
const SECONDS_PER_DAY = 86400;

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

/**
 * Owns the Nostr ingestion state: time window, content-type selection, the
 * relay fetch in the browser and the worker-side aggregation of its results.
 */
export function useNostrActivity(): NostrActivity {
  const { client, pubkey, profile } = useAuth();

  const [sinceDays, setSinceDays] = useState<number>(7);
  const [selectedContentTypes, setSelectedContentTypes] = useState<NostrContentType[]>(DEFAULT_CONTENT_TYPES);
  const [isFetchingActivity, setIsFetchingActivity] = useState<boolean>(false);
  const [activityStats, setActivityStats] = useState<NostrActivityStats | null>(null);
  const [fetchedEvents, setFetchedEvents] = useState<SignedNostrEvent[]>([]);
  const [fetchProgress, setFetchProgress] = useState<{ collected: number; relay: string } | null>(null);
  const [fetchStatusMessage, setFetchStatusMessage] = useState<StatusMessage | null>(null);

  const toggleContentType = (type: NostrContentType) => {
    setSelectedContentTypes((prev) => {
      if (prev.includes(type)) {
        if (prev.length === 1) return prev; // Keep at least one selected
        return prev.filter((t) => t !== type);
      } else {
        return [...prev, type];
      }
    });
  };

  // Fetch Nostr Activity — browser connects to relays directly via WebSocket,
  // then hands the raw events to the worker for processing and stats aggregation.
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
      const nowSec = Math.floor(Date.now() / 1000);
      const since = sinceDays > 0 ? nowSec - sinceDays * SECONDS_PER_DAY : undefined;

      // Step 1: Gather user's own relays from profile or NIP-07 extension
      const userRelays = new Set<string>();
      if (profile?.relays) {
        try {
          const parsed = typeof profile.relays === 'string' ? JSON.parse(profile.relays) : profile.relays;
          if (Array.isArray(parsed)) {
            parsed.forEach((r) => typeof r === 'string' && userRelays.add(r));
          }
        } catch (err) {
          // Malformed profile relays: continue with extension and default relays.
          console.warn('[StudioView] Ignoring malformed profile relays:', err);
        }
      }

      if (typeof window !== 'undefined' && window.nostr?.getRelays) {
        try {
          const extRelays = await window.nostr.getRelays();
          if (extRelays && typeof extRelays === 'object') {
            for (const [rUrl, info] of Object.entries(extRelays)) {
              if (!info || info.write !== false) {
                userRelays.add(rUrl);
              }
            }
          }
        } catch (err) {
          console.warn('[StudioView] Failed to read relays from extension:', err);
        }
      }

      // Step 2: fetch events directly from Nostr relays in the browser
      const { events: rawEvents, relaysQueried } = await fetchAuthorEventsInBrowser(pubkey, {
        since,
        until: nowSec,
        contentTypes: selectedContentTypes,
        relays: Array.from(userRelays),
        timeoutMs: TIMEOUT_MS_BROWSER_FETCH,
        onProgress: (collected, relay) => {
          setFetchProgress({ collected, relay });
        },
      });

      console.log('[StudioView] Browser relay fetch complete:', rawEvents.length, 'events from', relaysQueried.length, 'relays');

      if (rawEvents.length === 0) {
        const relayNames = relaysQueried.map((r) => r.replace('wss://', '').split('/')[0]).join(', ');
        setFetchStatusMessage({
          type: 'error',
          text: `No events found on the connected relays (${relayNames}) for this pubkey. Try a longer time window.`,
        });
        return;
      }

      // Step 2: ship the raw events to the worker — it handles dedup, parsing, and stats
      const res = await client.fetchNostrActivity({
        pubkey,
        events: rawEvents,
        contentTypes: selectedContentTypes,
      });

      console.log('[StudioView] Worker processing response:', res);

      if (res.success && res.data) {
        const stats = res.data.stats ?? {
          totalNotes: 0,
          totalArticles: 0,
          totalVideos: 0,
          totalZapsReceived: 0,
          totalSatsReceived: 0,
        };
        setActivityStats(stats);
        setFetchedEvents(res.data.events ?? rawEvents);
        setFetchStatusMessage({
          type: 'success',
          text: `Fetched ${res.data.totalEvents} Nostr events from ${relaysQueried.length} relay${relaysQueried.length !== 1 ? 's' : ''}.`,
        });
      } else {
        throw new Error(res.error || 'Worker failed to process fetched events');
      }
    } catch (err) {
      console.error('[StudioView] handleFetchActivity error:', err);
      setFetchStatusMessage({ type: 'error', text: (err as Error).message });
    } finally {
      setIsFetchingActivity(false);
      setFetchProgress(null);
    }
  };

  const resetActivity = () => {
    setActivityStats(null);
    setFetchedEvents([]);
    setFetchProgress(null);
    setFetchStatusMessage(null);
  };

  return {
    sinceDays,
    setSinceDays,
    selectedContentTypes,
    setSelectedContentTypes,
    toggleContentType,
    fetchButtonLabel: getFetchButtonLabel(selectedContentTypes),
    isFetchingActivity,
    activityStats,
    fetchedEvents,
    fetchProgress,
    fetchStatusMessage,
    handleFetchActivity,
    resetActivity,
  };
}
