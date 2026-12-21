import type { NostrContentType } from '@nostr-newsletter/core';
import { CONTENT_PRESETS, CONTENT_TYPE_CONFIG } from './studioConstants';

const ALL_CONTENT_PRESET_LABEL = 'All Content';

/** True when `presetTypes` is exactly the current selection (same members, same size). */
export function isPresetActive(selectedTypes: NostrContentType[], presetTypes: NostrContentType[]): boolean {
  if (presetTypes.length !== selectedTypes.length) return false;
  return presetTypes.every((type) => selectedTypes.includes(type));
}

/** Label for the "Fetch" button, naming the matching preset when one is active. */
export function getFetchButtonLabel(selectedTypes: NostrContentType[]): string {
  for (const preset of CONTENT_PRESETS) {
    if (preset.label !== ALL_CONTENT_PRESET_LABEL && isPresetActive(selectedTypes, preset.types)) {
      return `Fetch ${preset.label}`;
    }
  }
  if (selectedTypes.length === CONTENT_TYPE_CONFIG.length) {
    return 'Fetch All Nostr Activity';
  }
  return `Fetch ${selectedTypes.length} Content Types`;
}

/** Toggles one content type, keeping at least one selected. */
export function toggleContentTypeSelection(selectedTypes: NostrContentType[], type: NostrContentType): NostrContentType[] {
  if (!selectedTypes.includes(type)) return [...selectedTypes, type];
  if (selectedTypes.length === 1) return selectedTypes;
  return selectedTypes.filter((selected) => selected !== type);
}
