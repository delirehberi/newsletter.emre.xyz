import type { DashboardTab } from '../components/layout/AppShell';

export type RouteName =
  | 'landing'
  | 'login'
  | 'register'
  | 'dashboard'
  | 'newsletters'
  | 'studio'
  | 'contacts'
  | 'campaigns'
  | 'webhooks'
  | 'billing'
  | 'settings'
  | 'not_found';

export type AuthTabType = 'nip07' | 'nsec' | 'register' | 'bunker';

export interface RouteState {
  fullPath: string;
  pathname: string;
  routeName: RouteName;
  params: Record<string, string>;
  query: Record<string, string>;
  hash: string;
  activeDashboardTab: DashboardTab | null;
  activeNewsletterId: string | null;
  authModalTab: AuthTabType | null;
  isAuthModalOpen: boolean;
  redirectTarget: string | null;
}

export interface NavigationOptions {
  replace?: boolean;
  state?: unknown;
  preserveQuery?: boolean;
}

const DASHBOARD_TABS: ReadonlySet<DashboardTab> = new Set([
  'dashboard',
  'newsletters',
  'studio',
  'contacts',
  'campaigns',
  'webhooks',
  'billing',
  'settings',
]);

/**
 * Parses query string into a key-value record safely.
 */
export function parseQueryString(queryString: string): Record<string, string> {
  const query: Record<string, string> = {};
  if (!queryString) return query;

  const cleanQuery = queryString.startsWith('?') ? queryString.slice(1) : queryString;
  if (!cleanQuery) return query;

  const searchParams = new URLSearchParams(cleanQuery);
  searchParams.forEach((value, key) => {
    query[key] = value;
  });

  return query;
}

/**
 * Builds a valid URL from path, query dictionary, and optional hash.
 */
export function buildUrl(
  path: string,
  query?: Record<string, string | number | boolean | null | undefined>,
  hash?: string
): string {
  const cleanPath = path.startsWith('/') ? path : `/${path}`;
  const searchParams = new URLSearchParams();

  if (query) {
    Object.entries(query).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== '') {
        searchParams.set(key, String(value));
      }
    });
  }

  const queryStr = searchParams.toString();
  const cleanHash = hash ? (hash.startsWith('#') ? hash : `#${hash}`) : '';

  return `${cleanPath}${queryStr ? `?${queryStr}` : ''}${cleanHash}`;
}

/**
 * Decodes one percent-encoded path segment. Returns null for malformed
 * encoding (e.g. `%E0`) so callers can route the URL to not_found.
 */
export function decodePathSegment(segment: string): string | null {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null;
  }
}

const REDIRECT_BASE_URL = 'http://localhost';

/**
 * Returns a same-origin path for a `?redirect=` value, or null when it is
 * absent or would leave the origin. Browsers resolve `//host` and `/\host`
 * as cross-origin, so the candidate is resolved and its origin compared.
 */
export function sanitizeRedirectTarget(candidate: string | null | undefined): string | null {
  if (!candidate || !candidate.startsWith('/')) return null;

  // Values such as `//[` parse as an invalid authority and make the URL
  // constructor throw; parseLocation runs on every navigation, so reject them.
  let resolved: URL;
  try {
    resolved = new URL(candidate, REDIRECT_BASE_URL);
  } catch {
    return null;
  }
  if (resolved.origin !== REDIRECT_BASE_URL) return null;

  return `${resolved.pathname}${resolved.search}${resolved.hash}`;
}

/**
 * Matches a pathname string against application route patterns.
 */
export function matchRoute(pathname: string): {
  routeName: RouteName;
  params: Record<string, string>;
  activeDashboardTab: DashboardTab | null;
} {
  // Normalize pathname: ensure leading slash, trim trailing slash unless root
  let normalized = pathname.trim();
  if (!normalized.startsWith('/')) {
    normalized = `/${normalized}`;
  }
  if (normalized.length > 1 && normalized.endsWith('/')) {
    normalized = normalized.slice(0, -1);
  }

  // Root
  if (normalized === '' || normalized === '/') {
    return { routeName: 'landing', params: {}, activeDashboardTab: null };
  }

  // Auth Shortcuts
  if (normalized === '/login') {
    return { routeName: 'login', params: {}, activeDashboardTab: null };
  }
  if (normalized === '/register') {
    return { routeName: 'register', params: {}, activeDashboardTab: null };
  }

  // Parameterized Studio Route (/studio/:id)
  const studioMatch = normalized.match(/^\/studio\/([^/]+)$/);
  if (studioMatch && studioMatch[1]) {
    const studioId = decodePathSegment(studioMatch[1]);
    if (studioId === null) {
      return { routeName: 'not_found', params: {}, activeDashboardTab: null };
    }
    return {
      routeName: 'studio',
      params: { id: studioId },
      activeDashboardTab: 'studio',
    };
  }

  // Parameterized Campaigns Route (/campaigns/:id)
  const campaignMatch = normalized.match(/^\/campaigns\/([^/]+)$/);
  if (campaignMatch && campaignMatch[1]) {
    const campaignId = decodePathSegment(campaignMatch[1]);
    if (campaignId === null) {
      return { routeName: 'not_found', params: {}, activeDashboardTab: null };
    }
    return {
      routeName: 'campaigns',
      params: { id: campaignId },
      activeDashboardTab: 'campaigns',
    };
  }

  // Direct tab routes (/dashboard, /newsletters, /studio, /contacts, /campaigns, /webhooks, /billing, /settings)
  const singleSegment = normalized.slice(1);
  if (DASHBOARD_TABS.has(singleSegment as DashboardTab)) {
    const tab = singleSegment as DashboardTab;
    return {
      routeName: tab,
      params: {},
      activeDashboardTab: tab,
    };
  }

  return { routeName: 'not_found', params: {}, activeDashboardTab: null };
}

/**
 * Parses full path (pathname + search + hash) into a comprehensive RouteState.
 */
export function parseLocation(urlOrPath: string): RouteState {
  let pathname = '/';
  let search = '';
  let hash = '';

  try {
    // Check if it is a full URL or relative path
    if (urlOrPath.startsWith('http://') || urlOrPath.startsWith('https://')) {
      const parsedUrl = new URL(urlOrPath);
      pathname = parsedUrl.pathname;
      search = parsedUrl.search;
      hash = parsedUrl.hash;
    } else {
      const dummyBase = 'http://localhost';
      const parsed = new URL(urlOrPath.startsWith('/') ? urlOrPath : `/${urlOrPath}`, dummyBase);
      pathname = parsed.pathname;
      search = parsed.search;
      hash = parsed.hash;

      // Handle query params placed after hash (e.g. /#features?auth=bunker)
      if (!search && hash.includes('?')) {
        const hashQIndex = hash.indexOf('?');
        search = hash.slice(hashQIndex);
        hash = hash.slice(0, hashQIndex);
      }
    }
  } catch {
    pathname = '/';
  }

  const query = parseQueryString(search);
  const { routeName, params, activeDashboardTab } = matchRoute(pathname);

  // Derive activeNewsletterId from params.id, query.id, or query.newsletterId
  const activeNewsletterId = params.id || query.id || query.newsletterId || null;

  // Determine auth modal state & initial tab
  let authModalTab: AuthTabType | null = null;
  let isAuthModalOpen = false;

  if (routeName === 'login') {
    authModalTab = (query.tab as AuthTabType) || 'nip07';
    isAuthModalOpen = true;
  } else if (routeName === 'register') {
    authModalTab = 'register';
    isAuthModalOpen = true;
  } else if (query.auth && ['nip07', 'nsec', 'register', 'bunker'].includes(query.auth)) {
    authModalTab = query.auth as AuthTabType;
    isAuthModalOpen = true;
  }

  const redirectTarget = sanitizeRedirectTarget(query.redirect);
  const fullPath = `${pathname}${search}${hash}`;

  return {
    fullPath,
    pathname,
    routeName,
    params,
    query,
    hash,
    activeDashboardTab,
    activeNewsletterId,
    authModalTab,
    isAuthModalOpen,
    redirectTarget,
  };
}
