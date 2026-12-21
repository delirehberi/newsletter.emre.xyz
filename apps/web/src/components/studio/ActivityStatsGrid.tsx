import type { NostrContentType } from '@nostr-newsletter/core';
import type { NostrActivityStats } from './useNostrActivity';

const CURATED_SET_TYPES: NostrContentType[] = ['bookmarks', 'reading', 'watching', 'audio'];

interface StatCellProps {
  value: number;
  label: string;
  active: boolean;
  valueClassName?: string;
}

function StatCell({ value, label, active, valueClassName = 'font-bold text-white' }: StatCellProps) {
  return (
    <div className={active ? '' : 'opacity-35'}>
      <div className={valueClassName}>{value}</div>
      <div className="text-slate-500 text-[10px]">{label}</div>
    </div>
  );
}

interface ActivityStatsGridProps {
  stats: NostrActivityStats;
  selectedContentTypes: NostrContentType[];
}

/** Counts of the fetched activity; cells for unselected content types are dimmed. */
export function ActivityStatsGrid({ stats, selectedContentTypes }: ActivityStatsGridProps) {
  const isSelected = (type: NostrContentType) => selectedContentTypes.includes(type);
  const anyCuratedSetSelected = selectedContentTypes.some((type) => CURATED_SET_TYPES.includes(type));

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-4 gap-1.5 rounded-xl border border-slate-800 bg-slate-950 p-2 text-center text-[11px]">
        <StatCell value={stats.totalNotes} label="Notes" active={isSelected('notes')} />
        <StatCell value={stats.totalArticles} label="Articles" active={isSelected('articles')} />
        <StatCell value={stats.totalHighlights ?? 0} label="Quotes" active={isSelected('highlights')} />
        <StatCell value={stats.totalCalendarEvents ?? 0} label="Events" active={isSelected('events')} />
        <StatCell value={stats.totalVideos} label="Videos" active={isSelected('videos')} />
        <StatCell value={stats.totalLiveStreams ?? 0} label="Streams" active={isSelected('livestreams')} />
        <StatCell value={stats.totalCuratedSets ?? 0} label="Sets/Lists" active={anyCuratedSetSelected} />
        <StatCell
          value={stats.totalZapsReceived}
          label="Zaps"
          active={isSelected('zaps')}
          valueClassName="font-bold text-amber-400"
        />
      </div>
      {stats.totalSatsReceived > 0 && isSelected('zaps') && (
        <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 px-3 py-1.5 text-center text-xs text-amber-300">
          ⚡ <strong>{stats.totalSatsReceived.toLocaleString()}</strong> Sats Received
        </div>
      )}
    </div>
  );
}
