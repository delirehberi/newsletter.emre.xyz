import { AlertCircle, Check, Filter, Loader2, RefreshCw } from 'lucide-react';
import type { NostrActivity } from './useNostrActivity';
import { CONTENT_PRESETS, CONTENT_TYPE_CONFIG } from './studioConstants';
import { isPresetActive } from './contentSelection';

const TIME_WINDOW_OPTIONS: { days: number; label: string }[] = [
  { days: 7, label: '7 Days' },
  { days: 14, label: '14 Days' },
  { days: 30, label: '30 Days' },
  { days: 0, label: 'All Time' },
];

interface IngestionPanelProps {
  activity: NostrActivity;
}

/** Step 1 of the Studio: choose the time window and content types, then fetch Nostr activity. */
export function IngestionPanel({ activity }: IngestionPanelProps) {
  const {
    sinceDays,
    setSinceDays,
    selectedContentTypes,
    setSelectedContentTypes,
    toggleContentType,
    fetchButtonLabel,
    isFetchingActivity,
    activityStats,
    fetchProgress,
    fetchStatusMessage,
    handleFetchActivity,
  } = activity;

  return (
    <div className="rounded-2xl border border-slate-800 bg-slate-900/60 p-5 space-y-4">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2">
          <span className="flex size-6 items-center justify-center rounded-full bg-purple-600 text-xs font-bold text-white">
            1
          </span>
          <h3 className="font-bold text-white text-sm">Ingest Nostr Activity</h3>
        </div>
        <span className="text-[11px] text-slate-500">NIP-65 Relays</span>
      </div>

      {/* Time Window Selector */}
      <div>
        <label className="block text-[11px] font-semibold text-slate-400 mb-1.5 uppercase tracking-wider">
          Time Window
        </label>
        <div className="grid grid-cols-4 gap-1.5">
          {TIME_WINDOW_OPTIONS.map((opt) => (
            <button
              key={opt.days}
              onClick={() => setSinceDays(opt.days)}
              className={`rounded-xl py-1.5 text-xs font-semibold transition-all ${
                sinceDays === opt.days
                  ? 'border border-purple-500 bg-purple-500/20 text-purple-300'
                  : 'border border-slate-800 bg-slate-950 text-slate-400 hover:text-white'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      {/* Content Filters */}
      <div className="space-y-2 pt-1 border-t border-slate-800/60">
        <div className="flex items-center justify-between">
          <label className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-400 uppercase tracking-wider">
            <Filter className="size-3 text-purple-400" />
            Content Types
          </label>
          <span className="text-[10px] text-slate-400 font-mono">
            {selectedContentTypes.length}/{CONTENT_TYPE_CONFIG.length} active
          </span>
        </div>

        {/* Quick Preset Pills */}
        <div className="flex flex-wrap gap-1.5">
          {CONTENT_PRESETS.map((preset) => {
            const active = isPresetActive(selectedContentTypes, preset.types);
            return (
              <button
                key={preset.label}
                onClick={() => setSelectedContentTypes(preset.types)}
                className={`rounded-lg px-2 py-1 text-[11px] font-medium transition-all ${
                  active
                    ? 'border border-purple-500/80 bg-purple-500/20 text-purple-200'
                    : 'border border-slate-800 bg-slate-950/60 text-slate-400 hover:text-slate-200 hover:border-slate-700'
                }`}
              >
                {preset.label}
              </button>
            );
          })}
        </div>

        {/* Toggle Cards Grid */}
        <div className="grid grid-cols-2 gap-1.5 pt-1 max-h-56 overflow-y-auto pr-1">
          {CONTENT_TYPE_CONFIG.map((ct) => {
            const Icon = ct.icon;
            const isSelected = selectedContentTypes.includes(ct.id);
            return (
              <button
                key={ct.id}
                type="button"
                onClick={() => toggleContentType(ct.id)}
                className={`flex items-start gap-2 p-1.5 rounded-xl text-left border transition-all ${
                  isSelected
                    ? 'border-purple-500/50 bg-purple-950/20 text-white shadow-sm shadow-purple-950/50'
                    : 'border-slate-800/80 bg-slate-950/40 text-slate-500 hover:border-slate-700 hover:text-slate-400 opacity-60'
                }`}
              >
                <div
                  className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
                    isSelected
                      ? 'bg-purple-600/30 text-purple-300'
                      : 'bg-slate-800/50 text-slate-500'
                  }`}
                >
                  <Icon className="size-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center justify-between gap-1">
                    <span className={`text-xs font-semibold ${isSelected ? 'text-white' : 'text-slate-400'}`}>
                      {ct.label}
                    </span>
                    <span
                      className={`text-[9px] px-1 py-0.2 rounded font-mono ${
                        isSelected
                          ? 'bg-purple-500/20 text-purple-300'
                          : 'bg-slate-800 text-slate-500'
                      }`}
                    >
                      {ct.kindLabel}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 truncate">{ct.description}</p>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      <button
        onClick={handleFetchActivity}
        disabled={isFetchingActivity}
        className="w-full flex items-center justify-center gap-2 rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 transition-colors disabled:opacity-50"
      >
        {isFetchingActivity ? (
          <Loader2 className="size-3.5 animate-spin" />
        ) : (
          <RefreshCw className="size-3.5" />
        )}
        <span>
          {isFetchingActivity
            ? fetchProgress
              ? `${fetchProgress.collected} events — ${fetchProgress.relay.replace('wss://', '').split('/')[0]}`
              : 'Connecting to relays...'
            : fetchButtonLabel}
        </span>
      </button>

      {fetchStatusMessage && (
        <div
          className={`flex items-start gap-2 rounded-xl p-3 text-xs ${
            fetchStatusMessage.type === 'success'
              ? 'border border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
              : 'border border-rose-500/30 bg-rose-500/10 text-rose-300'
          }`}
        >
          {fetchStatusMessage.type === 'success' ? (
            <Check className="size-4 shrink-0 mt-0.5" />
          ) : (
            <AlertCircle className="size-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{fetchStatusMessage.text}</span>
        </div>
      )}

      {activityStats && (
        <div className="space-y-2">
          <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-2 text-center text-[11px]">
            <div className={selectedContentTypes.includes('notes') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalNotes}</div>
              <div className="text-slate-500 text-[10px]">Notes</div>
            </div>
            <div className={selectedContentTypes.includes('articles') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalArticles}</div>
              <div className="text-slate-500 text-[10px]">Articles</div>
            </div>
            <div className={selectedContentTypes.includes('highlights') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalHighlights ?? 0}</div>
              <div className="text-slate-500 text-[10px]">Quotes</div>
            </div>
            <div className={selectedContentTypes.includes('events') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalCalendarEvents ?? 0}</div>
              <div className="text-slate-500 text-[10px]">Events</div>
            </div>
            <div className={selectedContentTypes.includes('videos') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalVideos}</div>
              <div className="text-slate-500 text-[10px]">Videos</div>
            </div>
            <div className={selectedContentTypes.includes('livestreams') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalLiveStreams ?? 0}</div>
              <div className="text-slate-500 text-[10px]">Streams</div>
            </div>
            <div className={selectedContentTypes.includes('bookmarks') || selectedContentTypes.includes('reading') || selectedContentTypes.includes('watching') || selectedContentTypes.includes('audio') ? '' : 'opacity-35'}>
              <div className="font-bold text-white">{activityStats.totalCuratedSets ?? 0}</div>
              <div className="text-slate-500 text-[10px]">Sets/Lists</div>
            </div>
            <div className={selectedContentTypes.includes('zaps') ? '' : 'opacity-35'}>
              <div className="font-bold text-amber-400">{activityStats.totalZapsReceived}</div>
              <div className="text-slate-500 text-[10px]">Zaps</div>
            </div>
          </div>
          {activityStats.totalSatsReceived > 0 && selectedContentTypes.includes('zaps') && (
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-center text-xs text-amber-300">
              ⚡ <strong>{activityStats.totalSatsReceived.toLocaleString()}</strong> Sats Received
            </div>
          )}
        </div>
      )}
    </div>
  );
}
