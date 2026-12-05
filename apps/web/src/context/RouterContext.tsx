import {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
  type ReactNode,
  type MouseEvent,
  type AnchorHTMLAttributes,
} from 'react';
import {
  parseLocation,
  buildUrl,
  type RouteState,
  type NavigationOptions,
} from '../lib/router';

export interface RouterContextType extends RouteState {
  navigate: (to: string, options?: NavigationOptions) => void;
  back: () => void;
  forward: () => void;
  setQueryParams: (query: Record<string, string | number | boolean | null | undefined>, replace?: boolean) => void;
}

const RouterContext = createContext<RouterContextType | undefined>(undefined);

function getCurrentLocation(): string {
  if (typeof window === 'undefined') {
    return '/';
  }
  return `${window.location.pathname}${window.location.search}${window.location.hash}`;
}

export function RouterProvider({ children }: { children: ReactNode }) {
  const [currentUrl, setCurrentUrl] = useState<string>(getCurrentLocation);

  const routeState = useMemo(() => parseLocation(currentUrl), [currentUrl]);

  // Listen for browser back / forward button clicks (popstate)
  useEffect(() => {
    if (typeof window === 'undefined') return;

    const handlePopState = () => {
      setCurrentUrl(getCurrentLocation());
    };

    window.addEventListener('popstate', handlePopState);
    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = useCallback((to: string, options: NavigationOptions = {}) => {
    if (typeof window === 'undefined') return;

    let targetUrl = to;
    if (options.preserveQuery && window.location.search && !to.includes('?')) {
      targetUrl = `${to}${window.location.search}`;
    }

    if (options.replace) {
      window.history.replaceState(options.state || null, '', targetUrl);
    } else {
      window.history.pushState(options.state || null, '', targetUrl);
    }

    setCurrentUrl(targetUrl);
  }, []);

  const back = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.back();
    }
  }, []);

  const forward = useCallback(() => {
    if (typeof window !== 'undefined') {
      window.history.forward();
    }
  }, []);

  const setQueryParams = useCallback(
    (newQuery: Record<string, string | number | boolean | null | undefined>, replace = false) => {
      if (typeof window === 'undefined') return;

      const mergedQuery = { ...routeState.query, ...newQuery };
      // Filter out null/undefined/empty
      const cleanedQuery: Record<string, string | number | boolean> = {};
      Object.entries(mergedQuery).forEach(([k, v]) => {
        if (v !== undefined && v !== null && v !== '') {
          cleanedQuery[k] = v;
        }
      });

      const nextUrl = buildUrl(routeState.pathname, cleanedQuery, routeState.hash);
      navigate(nextUrl, { replace });
    },
    [routeState.pathname, routeState.query, routeState.hash, navigate]
  );

  const contextValue = useMemo<RouterContextType>(
    () => ({
      ...routeState,
      navigate,
      back,
      forward,
      setQueryParams,
    }),
    [routeState, navigate, back, forward, setQueryParams]
  );

  return (
    <RouterContext.Provider value={contextValue}>
      {children}
    </RouterContext.Provider>
  );
}

const DEFAULT_ROUTER_STATE: RouterContextType = {
  fullPath: '/',
  pathname: '/',
  routeName: 'landing',
  params: {},
  query: {},
  hash: '',
  activeDashboardTab: null,
  activeNewsletterId: null,
  authModalTab: null,
  isAuthModalOpen: false,
  redirectTarget: null,
  navigate: () => {},
  back: () => {},
  forward: () => {},
  setQueryParams: () => {},
};

export function useRouter(): RouterContextType {
  const context = useContext(RouterContext);
  if (!context) {
    return DEFAULT_ROUTER_STATE;
  }
  return context;
}

export function useNavigate(): (to: string, options?: NavigationOptions) => void {
  const { navigate } = useRouter();
  return navigate;
}

export interface LinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  to: string;
  replace?: boolean;
  children: ReactNode;
  preserveQuery?: boolean;
}

/**
 * Link component supporting native keyboard navigation, middle/Cmd-click new tab,
 * and client-side history navigation for normal clicks.
 */
export function Link({
  to,
  replace = false,
  preserveQuery = false,
  onClick,
  children,
  ...props
}: LinkProps) {
  const { navigate } = useRouter();

  const handleClick = (e: MouseEvent<HTMLAnchorElement>) => {
    if (onClick) {
      onClick(e);
    }

    // Allow user to open in new tab with Cmd/Ctrl/Shift/Alt or middle click
    if (
      e.defaultPrevented ||
      e.button !== 0 ||
      e.metaKey ||
      e.altKey ||
      e.ctrlKey ||
      e.shiftKey
    ) {
      return;
    }

    // Ignore external links
    if (to.startsWith('http://') || to.startsWith('https://') || to.startsWith('mailto:') || to.startsWith('nostr:')) {
      return;
    }

    e.preventDefault();
    navigate(to, { replace, preserveQuery });
  };

  return (
    <a href={to} onClick={handleClick} {...props}>
      {children}
    </a>
  );
}
