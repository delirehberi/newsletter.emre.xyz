import { describe, it, expect, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SettingsView } from '../components/views/SettingsView';
import {
  DEFAULT_SETTINGS_SECTION,
  SETTINGS_SECTIONS,
  matchRoute,
  parseLocation,
  resolveSettingsSection,
} from '../lib/router';

vi.mock('../context/AuthContext', () => ({
  useAuth: () => ({
    client: {},
    pubkey: 'a'.repeat(64),
    npub: 'npub1testcreator',
    profile: null,
    authMethod: 'nip07',
    logout: vi.fn(),
  }),
}));

const EMAIL_PANEL_HEADING = 'Email Delivery Drivers';
const ACCOUNT_PANEL_HEADING = 'Security Vault';
const WEBHOOKS_PANEL_HEADING = 'Outgoing Webhooks';
const WALLET_PANEL_HEADING = 'Nostr Wallet Connect';
const AI_PANEL_HEADING = 'AI Provider (Bring Your Own Key)';

describe('settings section routing', () => {
  it('routes every section to its own URL with the section as a param', () => {
    for (const section of SETTINGS_SECTIONS) {
      expect(matchRoute(`/settings/${section}`)).toEqual({
        routeName: 'settings',
        params: { section },
        activeDashboardTab: 'settings',
      });
    }
  });

  it('keeps the section on refresh by deriving it from the URL path', () => {
    const state = parseLocation('/settings/webhooks?ref=nav');

    expect(state.routeName).toBe('settings');
    expect(state.params.section).toBe('webhooks');
    expect(state.activeDashboardTab).toBe('settings');
  });

  it('routes unknown or malformed sections to not_found', () => {
    expect(matchRoute('/settings/unknown')).toEqual({
      routeName: 'not_found',
      params: {},
      activeDashboardTab: null,
    });
    expect(matchRoute('/settings/%E0')).toEqual({
      routeName: 'not_found',
      params: {},
      activeDashboardTab: null,
    });
  });

  it('falls back to the email section when no section is given or the value is invalid', () => {
    expect(DEFAULT_SETTINGS_SECTION).toBe('email');
    expect(resolveSettingsSection(undefined)).toBe('email');
    expect(resolveSettingsSection('bogus')).toBe('email');
    expect(resolveSettingsSection('account')).toBe('account');
  });
});

describe('SettingsView tabs', () => {
  it('defaults to the email delivery panel when no section is given', () => {
    const html = renderToStaticMarkup(<SettingsView />);

    expect(html).toContain(EMAIL_PANEL_HEADING);
    expect(html).not.toContain(ACCOUNT_PANEL_HEADING);
  });

  it('renders only the panel of the requested section', () => {
    const html = renderToStaticMarkup(<SettingsView section="account" />);

    expect(html).toContain(ACCOUNT_PANEL_HEADING);
    expect(html).not.toContain(EMAIL_PANEL_HEADING);
  });

  it('mounts the BYOK AI provider card at the ai section only', () => {
    const html = renderToStaticMarkup(<SettingsView section="ai" />);

    expect(html).toContain(AI_PANEL_HEADING);
    expect(html).not.toContain(EMAIL_PANEL_HEADING);
  });

  it('renders the webhooks and wallet tabs with their own settings panels', () => {
    const webhooksHtml = renderToStaticMarkup(<SettingsView section="webhooks" />);
    expect(webhooksHtml).toContain(WEBHOOKS_PANEL_HEADING);
    expect(webhooksHtml).not.toContain(EMAIL_PANEL_HEADING);

    const walletHtml = renderToStaticMarkup(<SettingsView section="wallet" />);
    expect(walletHtml).toContain(WALLET_PANEL_HEADING);
    expect(walletHtml).not.toContain(EMAIL_PANEL_HEADING);
  });

  it('links every tab to its own URL and marks only the active tab as the current page', () => {
    const html = renderToStaticMarkup(<SettingsView section="ai" />);

    for (const section of SETTINGS_SECTIONS) {
      expect(html).toContain(`href="/settings/${section}"`);
    }
    expect(html.match(/aria-current="page"/g)).toHaveLength(1);
    expect(html).toMatch(/href="\/settings\/ai"[^>]*aria-current="page"|aria-current="page"[^>]*href="\/settings\/ai"/);
  });
});
