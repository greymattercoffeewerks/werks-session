import { useLayoutEffect, useState } from 'react';

/**
 * A deliberately small history-based router. The site has a handful of routes, so a
 * dependency would cost more than it saves; this keeps deep links and the back button
 * working inside the signed-in app.
 */
export function navigate(path: string, options: { replace?: boolean } = {}): void {
  if (typeof window === 'undefined') return;
  const current = `${window.location.pathname}${window.location.search}`;
  if (current === path && !options.replace) return;
  if (options.replace) window.history.replaceState({}, '', path);
  else window.history.pushState({}, '', path);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

export function usePathname(): string {
  const [path, setPath] = useState(() => (typeof window === 'undefined' ? '/' : window.location.pathname));
  // Subscribe during commit, not in a passive effect: a click that lands in the gap
  // between paint and effect would otherwise move the URL without updating the page.
  useLayoutEffect(() => {
    const update = () => setPath(window.location.pathname);
    window.addEventListener('popstate', update);
    return () => window.removeEventListener('popstate', update);
  }, []);
  return path;
}
