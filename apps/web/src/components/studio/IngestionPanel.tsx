import { Loader2, RefreshCw } from 'lucide-react';
import { ActivityStatsGrid } from './ActivityStatsGrid';
import { ContentTypeFilters } from './ContentTypeFilters';
import { StatusNotice } from './StatusNotice';
import type { NostrActivity } from './useNostrActivity';

const TIME_WINDOW_OPTIONS: { days: number; label: string }[] = [
  { days: 7, label: '7 Days' },
  { days: 14, label: '14 Days' },
  { days: 30, label: '30 Days' },
  { days: 0, label: 'All Time' },
];

interface TimeWindowSelectorProps {
  sinceDays: number;
  onSelect: (days: number) => void;
}

function TimeWindowSelector({ sinceDays, onSelect }: TimeWindowSelectorProps) {
  return (
    <div>
      <label className="block text-[11px] font-semibold text-slate-400 mb-1.5 uppercase tracking-wider">
        Time Window
      </label>
      <div className="grid grid-cols-4 gap-1.5">
        {TIME_WINDOW_OPTIONS.map((opt) => (
          <button
            key={opt.days}
            onClick={() => onSelect(opt.days)}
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
  );
}

function FetchActivityButton({ activity }: { activity: NostrActivity }) {
  const { isFetchingActivity, fetchProgress, fetchButtonLabel, handleFetchActivity } = activity;
  return (
    <button
      onClick={handleFetchActivity}
      disabled={isFetchingActivity}
      className="w-full flex items-center justify-center gap-2 rounded-xl bg-purple-600 py-2.5 text-xs font-semibold text-white hover:bg-purple-500 transition-colors disabled:opacity-50"
    >
      {isFetchingActivity ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
      <span>
        {isFetchingActivity
          ? fetchProgress
            ? `${fetchProgress.collected} events — ${fetchProgress.relay.replace('wss://', '').split('/')[0]}`
            : 'Connecting to relays...'
          : fetchButtonLabel}
      </span>
    </button>
  );
}

interface IngestionPanelProps {
  activity: NostrActivity;
}

/** Step 1 of the Studio: choose the time window and content types, then fetch Nostr activity. */
export function IngestionPanel({ activity }: IngestionPanelProps) {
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

      <TimeWindowSelector sinceDays={activity.sinceDays} onSelect={activity.setSinceDays} />

      <ContentTypeFilters
        selectedContentTypes={activity.selectedContentTypes}
        onSelectPreset={activity.setSelectedContentTypes}
        onToggleType={activity.toggleContentType}
      />

      <FetchActivityButton activity={activity} />

      {activity.fetchStatusMessage && <StatusNotice message={activity.fetchStatusMessage} />}

      {activity.activityStats && (
        <ActivityStatsGrid stats={activity.activityStats} selectedContentTypes={activity.selectedContentTypes} />
      )}
    </div>
  );
}
