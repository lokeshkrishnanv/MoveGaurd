import { useEffect } from 'react';
import { useLocation } from 'react-router';
import { titleForPath } from './nav';

/** Last path seen by any layout, so focus moves on in-app navigation but not on the first load. */
let lastPath: string | null = null;

/**
 * Per-route document title, and after in-app navigation: scroll to the top and move focus to the main region so
 * keyboard and screen-reader users start at the new page's content.
 */
export function useRouteEffects(): void {
  const { pathname } = useLocation();
  useEffect(() => {
    document.title = titleForPath(pathname);
    const navigated = lastPath !== null && lastPath !== pathname;
    lastPath = pathname;
    if (!navigated) return;
    window.scrollTo({ top: 0, left: 0 });
    const main = document.getElementById('main');
    if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  }, [pathname]);
}
