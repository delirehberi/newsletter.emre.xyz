import { describe, it, expect } from 'vitest';
import {
  parseQueryString,
  buildUrl,
  matchRoute,
  parseLocation,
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
      expect(matchRoute('/webhooks')).toEqual({
        routeName: 'webhooks',
        params: {},
        activeDashboardTab: 'webhooks',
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
