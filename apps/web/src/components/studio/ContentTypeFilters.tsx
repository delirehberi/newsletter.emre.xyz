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
                ? 'border border-brand/80 bg-brand/20 text-brand-faint'
                : 'border border-line bg-app/60 text-fg-muted hover:text-fg-soft hover:border-line-strong'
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
          ? 'border-brand/50 bg-brand-deep/20 text-white shadow-sm shadow-brand-deep/50'
          : 'border-line/80 bg-app/40 text-fg-subtle hover:border-line-strong hover:text-fg-muted opacity-60'
      }`}
    >
      <div
        className={`p-1.5 rounded-lg shrink-0 mt-0.5 ${
          selected ? 'bg-brand-strong/30 text-brand-soft' : 'bg-raised/50 text-fg-subtle'
        }`}
      >
        <Icon className="size-3.5" />
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex items-center justify-between gap-1">
          <span className={`text-xs font-semibold ${selected ? 'text-white' : 'text-fg-muted'}`}>{type.label}</span>
          <span
            className={`text-[9px] px-1 py-0.2 rounded font-mono ${
              selected ? 'bg-brand/20 text-brand-soft' : 'bg-raised text-fg-subtle'
            }`}
          >
            {type.kindLabel}
          </span>
        </div>
        <p className="text-[10px] text-fg-subtle truncate">{type.description}</p>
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
    <div className="space-y-2 pt-1 border-t border-line/60">
      <div className="flex items-center justify-between">
        <label className="flex items-center gap-1.5 text-[11px] font-semibold text-fg-muted uppercase tracking-wider">
          <Filter className="size-3 text-brand-text" />
          Content Types
        </label>
        <span className="text-[10px] text-fg-muted font-mono">
          {selectedContentTypes.length}/{CONTENT_TYPE_CONFIG.length} active
        </span>
      </div>
      <ContentPresetPills selectedContentTypes={selectedContentTypes} onSelectPreset={props.onSelectPreset} />
      <ContentTypeToggleGrid selectedContentTypes={selectedContentTypes} onToggleType={props.onToggleType} />
    </div>
  );
}
