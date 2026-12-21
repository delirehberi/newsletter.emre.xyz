import { Filter } from 'lucide-react';
import type { NostrContentType } from '@nostr-newsletter/core';
import { CONTENT_PRESETS, CONTENT_TYPE_CONFIG } from './studioConstants';
import { isPresetActive } from './contentSelection';

interface ContentTypeFiltersProps {
  selectedContentTypes: NostrContentType[];
  onSelectPreset: (types: NostrContentType[]) => void;
  onToggleType: (type: NostrContentType) => void;
}

function ContentPresetPills({ selectedContentTypes, onSelectPreset }: Omit<ContentTypeFiltersProps, 'onToggleType'>) {
  return (
    <div className="flex flex-wrap gap-1.5">
      {CONTENT_PRESETS.map((preset) => {
        const active = isPresetActive(selectedContentTypes, preset.types);
        return (
          <button
            key={preset.label}
            onClick={() => onSelectPreset(preset.types)}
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
  );
}

interface ContentTypeToggleCardProps {
  type: (typeof CONTENT_TYPE_CONFIG)[number];
  selected: boolean;
  onToggle: () => void;
}

function ContentTypeToggleCard({ type, selected, onToggle }: ContentTypeToggleCardProps) {
  const Icon = type.icon;
  return (
    <button
      type="button"
      onClick={onToggle}
      className={`flex items-start gap-2 p-1.5 rounded-xl text-left border transition-all ${
        selected
          ? 'border-purple-500/50 bg-purple-950/20 text-white shadow-sm shadow-purple-950/50'
          : 'border-slate-800/80 bg-slate-950/40 text-slate-500 hover:border-slate-700 hover:text-slate-400 opacity-60'
      }`}
    >
      <div
        className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
          selected ? 'bg-purple-600/30 text-purple-300' : 'bg-slate-800/50 text-slate-500'
        }`}
      >
        <Icon className="size-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <span className={`text-xs font-semibold ${selected ? 'text-white' : 'text-slate-400'}`}>{type.label}</span>
          <span
            className={`text-[9px] px-1 py-0.2 rounded font-mono ${
              selected ? 'bg-purple-500/20 text-purple-300' : 'bg-slate-800 text-slate-500'
            }`}
          >
            {type.kindLabel}
          </span>
        </div>
        <p className="text-[10px] text-slate-500 truncate">{type.description}</p>
      </div>
    </button>
  );
}

function ContentTypeToggleGrid({ selectedContentTypes, onToggleType }: Pick<ContentTypeFiltersProps, 'selectedContentTypes' | 'onToggleType'>) {
  return (
    <div className="grid grid-cols-2 gap-1.5 pt-1 max-h-56 overflow-y-auto pr-1">
      {CONTENT_TYPE_CONFIG.map((type) => (
        <ContentTypeToggleCard
          key={type.id}
          type={type}
          selected={selectedContentTypes.includes(type.id)}
          onToggle={() => onToggleType(type.id)}
        />
      ))}
    </div>
  );
}

/** Content-type filters: preset pills plus a toggle card per content type. */
export function ContentTypeFilters(props: ContentTypeFiltersProps) {
  const { selectedContentTypes } = props;
  return (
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
      <ContentPresetPills selectedContentTypes={selectedContentTypes} onSelectPreset={props.onSelectPreset} />
      <ContentTypeToggleGrid selectedContentTypes={selectedContentTypes} onToggleType={props.onToggleType} />
    </div>
  );
}
