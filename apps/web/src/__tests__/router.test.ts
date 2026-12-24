import { describe, it, expect } from 'vitest';
import {
  parseQueryString,
  buildUrl,
  matchRoute,
  parseLocation,
  decodePathSegment,
  sanitizeRedirectTarget,
  DASHBOARD_ROUTES,
  DASHBOARD_PATHS,
  getLegacyRedirectTarget,
} from '../lib/router';

describe('Client-Side Router Library & URL Matching', () => {
  describe('parseQueryString', () => {
    it('returns empty object for empty or missing query string', () => {
      expect(parseQueryString('')).toEqual({});
      expect(parseQueryString('?')).toEqual({});
    });

    it('parses single and multiple query parameters correctly', () => {
      expect(parseQueryString('?id=nl_123')).toEqual({ id: 'nl_123' });
      expect(parseQueryString('id=nl_123&tab=preview&redirect=%2Fstudio')).toEqual({
        id: 'nl_123',
        tab: 'preview',
        redirect: '/studio',
      });
    });
  });

  describe('buildUrl', () => {
    it('builds path without query or hash', () => {
      expect(buildUrl('/dashboard')).toBe('/dashboard');
      expect(buildUrl('newsletters')).toBe('/newsletters');
    });

    it('builds path with query dictionary and hash', () => {
      expect(
        buildUrl('/studio', { id: 'nl_abc', model: 'gemini-3.8-flash' }, 'preview')
      ).toBe('/studio?id=nl_abc&model=gemini-3.8-flash#preview');
    });

    it('filters out undefined, null, and empty query parameters', () => {
      expect(
        buildUrl('/studio', { id: 'nl_abc', empty: '', nulled: null, undef: undefined })
      ).toBe('/studio?id=nl_abc');
    });
  });

  describe('matchRoute', () => {
    it('matches root landing page', () => {
      const match = matchRoute('/');
      expect(match.routeName).toBe('landing');
      expect(match.activeDashboardTab).toBeNull();
    });

    it('matches login and register shortcuts', () => {
      expect(matchRoute('/login').routeName).toBe('login');
      expect(matchRoute('/register').routeName).toBe('register');
    });

    it('routes every DASHBOARD_ROUTES entry to its own name and path', () => {
      for (const route of DASHBOARD_ROUTES) {
        expect(matchRoute(DASHBOARD_PATHS[route.name])).toEqual({
          routeName: route.name,
          params: {},
          activeDashboardTab: route.name,
        });
      }
    });

    it('matches standard dashboard tabs', () => {
      expect(matchRoute('/dashboard')).toEqual({
        routeName: 'dashboard',
        params: {},
        activeDashboardTab: 'dashboard',
      });
      expect(matchRoute('/newsletters')).toEqual({
        routeName: 'newsletters',
        params: {},
        activeDashboardTab: 'newsletters',
      });
      expect(matchRoute('/studio')).toEqual({
        routeName: 'studio',
        params: {},
        activeDashboardTab: 'studio',
      });
      expect(matchRoute('/contacts')).toEqual({
        routeName: 'contacts',
        params: {},
        activeDashboardTab: 'contacts',
      });
      expect(matchRoute('/campaigns')).toEqual({
        routeName: 'campaigns',
        params: {},
        activeDashboardTab: 'campaigns',
      });
      expect(matchRoute('/billing')).toEqual({
        routeName: 'billing',
        params: {},
        activeDashboardTab: 'billing',
      });
      expect(matchRoute('/settings')).toEqual({
        routeName: 'settings',
        params: {},
        activeDashboardTab: 'settings',
      });
    });

    it('keeps seven sidebar pages, with webhooks reachable only from Settings', () => {
      expect(DASHBOARD_ROUTES).toHaveLength(7);
      expect(DASHBOARD_ROUTES.map((route) => route.path)).not.toContain('/webhooks');
    });

    it('orders the sidebar as Dashboard, Studio, Newsletters, Audience, Campaigns, Billing, Settings', () => {
      expect(DASHBOARD_ROUTES.map((route) => route.label)).toEqual([
        'Dashboard',
        'Studio',
        'Newsletters',
        'Audience',
        'Campaigns',
        'Billing',
        'Settings',
      ]);
    });

    it('serves retired /webhooks as the Settings webhooks tab and never redirects that target again', () => {
      expect(getLegacyRedirectTarget('/webhooks')).toBe('/settings/webhooks');
      expect(getLegacyRedirectTarget('/settings/webhooks')).toBeNull();
      expect(getLegacyRedirectTarget('/billing')).toBeNull();
      expect(matchRoute('/webhooks')).toEqual({
        routeName: 'settings',
        params: { section: 'webhooks' },
        activeDashboardTab: 'settings',
      });
    });

    it('matches parameterized routes like /studio/:id and /campaigns/:id', () => {
      const studioMatch = matchRoute('/studio/nl_edition_99');
      expect(studioMatch.routeName).toBe('studio');
      expect(studioMatch.params.id).toBe('nl_edition_99');
      expect(studioMatch.activeDashboardTab).toBe('studio');

      const campMatch = matchRoute('/campaigns/camp_draft_42');
      expect(campMatch.routeName).toBe('campaigns');
      expect(campMatch.params.id).toBe('camp_draft_42');
      expect(campMatch.activeDashboardTab).toBe('campaigns');
    });

    it('returns not_found for unknown paths', () => {
      expect(matchRoute('/unknown/route/path').routeName).toBe('not_found');
    });
  });

  describe('parseLocation', () => {
    it('parses relative path with query parameters and hash', () => {
      const state = parseLocation('/studio?id=nl_777#synthesis');
      expect(state.pathname).toBe('/studio');
      expect(state.routeName).toBe('studio');
      expect(state.activeDashboardTab).toBe('studio');
      expect(state.activeNewsletterId).toBe('nl_777');
      expect(state.hash).toBe('#synthesis');
      expect(state.isAuthModalOpen).toBe(false);
    });

    it('parses parameterized path /studio/:id', () => {
      const state = parseLocation('/studio/nl_path_123');
      expect(state.pathname).toBe('/studio/nl_path_123');
      expect(state.routeName).toBe('studio');
      expect(state.params.id).toBe('nl_path_123');
      expect(state.activeNewsletterId).toBe('nl_path_123');
      expect(state.activeDashboardTab).toBe('studio');
    });

    it('parses auth modal triggers from /login and /register', () => {
      const loginState = parseLocation('/login?tab=nsec&redirect=%2Fstudio%3Fid%3Dnl_1');
      expect(loginState.routeName).toBe('login');
      expect(loginState.isAuthModalOpen).toBe(true);
      expect(loginState.authModalTab).toBe('nsec');
      expect(loginState.redirectTarget).toBe('/studio?id=nl_1');

      const regState = parseLocation('/register');
      expect(regState.routeName).toBe('register');
      expect(regState.isAuthModalOpen).toBe(true);
      expect(regState.authModalTab).toBe('register');
    });

    it('parses ?auth= query parameter on any route', () => {
      const state = parseLocation('/#features?auth=bunker');
      expect(state.isAuthModalOpen).toBe(true);
      expect(state.authModalTab).toBe('bunker');
    });

    it('handles absolute URLs without crashing', () => {
      const state = parseLocation('https://app.nostrnewsletter.com/campaigns?id=camp_55');
      expect(state.pathname).toBe('/campaigns');
      expect(state.routeName).toBe('campaigns');
      expect(state.activeNewsletterId).toBe('camp_55');
      expect(state.activeDashboardTab).toBe('campaigns');
    });
  });
});

describe('Security: malformed paths and open redirects in the web router', () => {
  describe('decodePathSegment', () => {
    it('decodes valid percent-encoding and returns null for malformed encoding', () => {
      expect(decodePathSegment('nl%20one')).toBe('nl one');
      expect(decodePathSegment('%E0')).toBeNull();
    });
  });

  describe('matchRoute with malformed encoding', () => {
    it('routes malformed /studio and /campaigns ids to not_found instead of throwing', () => {
      expect(matchRoute('/studio/%E0')).toEqual({ routeName: 'not_found', params: {}, activeDashboardTab: null });
      expect(matchRoute('/campaigns/%E0')).toEqual({ routeName: 'not_found', params: {}, activeDashboardTab: null });
    });

    it('decodes well-formed ids on /studio/:id', () => {
      expect(matchRoute('/studio/nl%20one').params).toEqual({ id: 'nl one' });
    });
  });

  describe('sanitizeRedirectTarget', () => {
    it('keeps same-origin single-slash paths including query and hash', () => {
      expect(sanitizeRedirectTarget('/studio?id=nl_1')).toBe('/studio?id=nl_1');
      expect(sanitizeRedirectTarget('/dashboard#billing')).toBe('/dashboard#billing');
    });

    it('rejects cross-origin and protocol-relative targets, including backslash variants', () => {
      expect(sanitizeRedirectTarget('//evil.com')).toBeNull();
      expect(sanitizeRedirectTarget('/\\evil.com')).toBeNull();
      expect(sanitizeRedirectTarget('https://evil.com')).toBeNull();
      expect(sanitizeRedirectTarget('javascript:alert(1)')).toBeNull();
    });

    it('rejects missing and relative targets', () => {
      expect(sanitizeRedirectTarget(null)).toBeNull();
      expect(sanitizeRedirectTarget(undefined)).toBeNull();
      expect(sanitizeRedirectTarget('')).toBeNull();
      expect(sanitizeRedirectTarget('dashboard')).toBeNull();
    });

    it('rejects targets that the URL parser cannot resolve instead of throwing', () => {
      expect(sanitizeRedirectTarget('//[')).toBeNull();
      expect(sanitizeRedirectTarget('//%zz')).toBeNull();
      expect(sanitizeRedirectTarget('/\t/[')).toBeNull();
    });
  });

  it('parseLocation does not throw on an unparseable redirect target', () => {
    const state = parseLocation('/login?redirect=%2F%2F%5B');
    expect(state.redirectTarget).toBeNull();
    expect(state.routeName).toBe('login');
  });

  it('parseLocation drops an off-origin redirect target', () => {
    const state = parseLocation('/login?redirect=%2F%2Fevil.com');
    expect(state.redirectTarget).toBeNull();
    expect(state.routeName).toBe('login');
  });

  it('parseLocation does not throw on a malformed studio path', () => {
    const state = parseLocation('/studio/%E0');
    expect(state.routeName).toBe('not_found');
  });
});
