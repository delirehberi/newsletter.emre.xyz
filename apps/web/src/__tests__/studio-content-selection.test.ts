import { describe, it, expect } from 'vitest';
import type { NostrContentType } from '@nostr-newsletter/core';
import { CONTENT_TYPE_CONFIG, DEFAULT_CONTENT_TYPES } from '../components/studio/studioConstants';
import { getFetchButtonLabel, isPresetActive, toggleContentTypeSelection } from '../components/studio/contentSelection';
import { parseStructuredContent } from '../components/studio/structuredContent';

const DEVELOPER_PRESET_TYPES: NostrContentType[] = ['git', 'articles', 'notes'];

describe('Studio content selection', () => {
  it('labels the fetch button with the preset whose types exactly match the selection', () => {
    expect(getFetchButtonLabel(DEVELOPER_PRESET_TYPES)).toBe('Fetch Developer & FOSS');
  });

  it('matches a preset regardless of the order the selected types were toggled in', () => {
    expect(getFetchButtonLabel(['notes', 'git', 'articles'])).toBe('Fetch Developer & FOSS');
  });

  it('labels a full selection as all activity', () => {
    expect(getFetchButtonLabel(DEFAULT_CONTENT_TYPES)).toBe('Fetch All Nostr Activity');
    expect(DEFAULT_CONTENT_TYPES).toHaveLength(CONTENT_TYPE_CONFIG.length);
  });

  it('falls back to a count when the selection matches no preset', () => {
    expect(getFetchButtonLabel(['notes', 'zaps'])).toBe('Fetch 2 Content Types');
  });

  it('treats a preset as inactive when it is a strict subset or superset of the selection', () => {
    expect(isPresetActive(['git', 'articles'], DEVELOPER_PRESET_TYPES)).toBe(false);
    expect(isPresetActive([...DEVELOPER_PRESET_TYPES, 'polls'], DEVELOPER_PRESET_TYPES)).toBe(false);
  });
});

describe('parseStructuredContent', () => {
  it('returns null for empty stored content so callers fall back to the saved HTML', () => {
    expect(parseStructuredContent(null)).toBeNull();
    expect(parseStructuredContent(undefined)).toBeNull();
    expect(parseStructuredContent('')).toBeNull();
  });

  it('returns null for malformed stored JSON instead of throwing', () => {
    expect(parseStructuredContent('{"issueTitle": ')).toBeNull();
  });

  it('parses valid stored structured content', () => {
    const parsed = parseStructuredContent('{"issueTitle":"Weekly #1","closingThought":"Thanks"}');
    expect(parsed).toEqual({ issueTitle: 'Weekly #1', closingThought: 'Thanks' });
  });
});

describe('Studio content type toggling', () => {
  it('adds a content type that is not selected yet', () => {
    expect(toggleContentTypeSelection(['notes'], 'articles')).toEqual(['notes', 'articles']);
  });

  it('removes a content type while others remain selected', () => {
    expect(toggleContentTypeSelection(['notes', 'articles'], 'notes')).toEqual(['articles']);
  });

  it('keeps the last remaining content type selected', () => {
    expect(toggleContentTypeSelection(['notes'], 'notes')).toEqual(['notes']);
  });
});
