import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect, vi } from 'vitest';
import { WEBHOOK_EVENT_NAMES } from '@nostr-newsletter/core';
import {
  EventCheckboxes,
  formatWebhookEventLabel,
  isWebhookActive,
  parseSubscribedEvents,
  toggleEventSelection,
} from '../components/views/WebhooksView';

describe('WebhooksView event catalog', () => {
  it('renders a selectable checkbox for every core webhook event', () => {
    const markup = renderToStaticMarkup(createElement(EventCheckboxes, { selected: [], onChange: () => {} }));

    expect(markup.match(/type="checkbox"/g)).toHaveLength(WEBHOOK_EVENT_NAMES.length);
    for (const eventName of WEBHOOK_EVENT_NAMES) {
      expect(markup).toContain(`<code class="font-mono text-[10px] text-slate-500">${eventName}</code>`);
    }
  });

  it('marks only the events already subscribed as checked', () => {
    const markup = renderToStaticMarkup(
      createElement(EventCheckboxes, { selected: ['credits.low'], onChange: () => {} })
    );

    expect(markup.match(/checked=""/g)).toHaveLength(1);
  });
});

describe('formatWebhookEventLabel', () => {
  it('turns a dotted event name into a sentence-case label', () => {
    expect(formatWebhookEventLabel('campaign.started')).toBe('Campaign started');
    expect(formatWebhookEventLabel('subscriber.unsubscribed')).toBe('Subscriber unsubscribed');
  });
});

describe('parseSubscribedEvents', () => {
  it('returns the string entries of the stored JSON array', () => {
    expect(parseSubscribedEvents('["email.sent","credits.low"]')).toEqual(['email.sent', 'credits.low']);
  });

  it('drops non-string entries and non-array payloads', () => {
    expect(parseSubscribedEvents('["email.sent", 3, null]')).toEqual(['email.sent']);
    expect(parseSubscribedEvents('{"events":true}')).toEqual([]);
  });

  it('returns an empty list and logs a warning when the payload is not JSON', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});

    expect(parseSubscribedEvents('not-json')).toEqual([]);
    expect(warn).toHaveBeenCalledOnce();

    warn.mockRestore();
  });
});

describe('isWebhookActive', () => {
  it('treats disabled webhooks as inactive, whatever the representation', () => {
    expect(isWebhookActive({ isActive: false })).toBe(false);
    expect(isWebhookActive({ isActive: 0 })).toBe(false);
    expect(isWebhookActive({ isActive: true })).toBe(true);
    expect(isWebhookActive({ isActive: 1 })).toBe(true);
  });
});

describe('toggleEventSelection', () => {
  it('adds a checked event once and removes an unchecked one', () => {
    expect(toggleEventSelection(['email.sent'], 'credits.low', true)).toEqual(['email.sent', 'credits.low']);
    expect(toggleEventSelection(['email.sent'], 'email.sent', true)).toEqual(['email.sent']);
    expect(toggleEventSelection(['email.sent', 'credits.low'], 'email.sent', false)).toEqual(['credits.low']);
  });
});
