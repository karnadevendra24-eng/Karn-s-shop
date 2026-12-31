import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';

interface RouterContextValue {
  pathname: string;
  search: string;
  navigate: (to: string, options?: { replace?: boolean }) => void;
}

const RouterContext = createContext<RouterContextValue>({
  pathname: '/',
  search: '',
  navigate: () => {},
});

function readInitialLocation(): { pathname: string; search: string } {
  const params = new URLSearchParams(window.location.search);
  const routeParam = params.get('route');
  if (routeParam && routeParam.startsWith('/') && !routeParam.startsWith('//')) {
    const url = new URL(routeParam, window.location.origin);
    if (url.origin === window.location.origin) {
      window.history.replaceState({}, '', url.pathname + url.search);
      return { pathname: url.pathname, search: url.search };
    }
  }

  const hash = window.location.hash || '';
  if (hash.startsWith('#/') && !hash.startsWith('#//')) {
    const url = new URL(hash.slice(1), window.location.origin);
    if (url.origin === window.location.origin) {
      window.history.replaceState({}, '', url.pathname + url.search);
      return { pathname: url.pathname, search: url.search };
    }
  }

  return {
    pathname: window.location.pathname || '/',
    search: window.location.search || '',
  };
}

export function RouterProvider({ children }: { children: React.ReactNode }) {
  const [loc, setLoc] = useState(readInitialLocation);

  useEffect(() => {
    const onPop = () => {
      setLoc({
        pathname: window.location.pathname || '/',
        search: window.location.search || '',
      });
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

  const navigate = useCallback((to: string, options?: { replace?: boolean }) => {
    const url = new URL(to, window.location.origin);
    if (options?.replace) {
      window.history.replaceState({}, '', url.pathname + url.search);
    } else {
      window.history.pushState({}, '', url.pathname + url.search);
    }
    setLoc({ pathname: url.pathname, search: url.search });
    window.scrollTo({ top: 0, behavior: 'auto' });
  }, []);

  return (
    <RouterContext.Provider value={{ pathname: loc.pathname, search: loc.search, navigate }}>
      {children}
    </RouterContext.Provider>
  );
}

export function useRouter() {
  return useContext(RouterContext);
}

export function matchRoute(pattern: string, pathname: string): Record<string, string> | null {
  const normalizedPath = pathname.length > 1 ? pathname.replace(/\/+$/, '') : pathname;
  const normalizedPattern = pattern.length > 1 ? pattern.replace(/\/+$/, '') : pattern;

  const pSegs = normalizedPattern.split('/').filter(Boolean);
  const aSegs = normalizedPath.split('/').filter(Boolean);
  if (pSegs.length !== aSegs.length) return null;

  const params: Record<string, string> = {};
  for (let i = 0; i < pSegs.length; i++) {
    if (pSegs[i].startsWith(':')) {
      params[pSegs[i].slice(1)] = decodeURIComponent(aSegs[i]);
    } else if (pSegs[i] !== aSegs[i]) {
      return null;
    }
  }
  return params;
}

export function Link({
  to,
  className = '',
  children,
  onClick,
  ariaLabel,
}: {
  to: string;
  className?: string;
  children: React.ReactNode;
  onClick?: () => void;
  ariaLabel?: string;
}) {
  const { navigate } = useRouter();
  return (
    <a
      href={to}
      aria-label={ariaLabel}
      className={className}
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
        e.preventDefault();
        onClick?.();
        navigate(to);
      }}
    >
      {children}
    </a>
  );
}
