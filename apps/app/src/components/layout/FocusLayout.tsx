import { Suspense } from 'react';
import { Link, Outlet } from 'react-router';
import { Logo, SkipLink, ThemeToggle } from '@moveguard/ui';
import { OfflineNotice } from './OfflineNotice';
import { RouteBoundary } from './RouteBoundary';
import { RouteFallback } from './RouteFallback';
import { useRouteEffects } from './useRouteEffects';

export interface FocusLayoutProps {
  /** Where the header's exit link goes (omit for no exit link, e.g. onboarding where the page offers "Skip"). */
  exitTo?: string;
  exitLabel?: string;
}

/** Focus layout: minimal header (logo, optional exit), no navigation. */
export default function FocusLayout({ exitTo, exitLabel = 'Exit' }: FocusLayoutProps) {
  useRouteEffects();
  return (
    <div className="app-focus">
      <SkipLink href="#main">Skip to main content</SkipLink>
      <header className="app-focus__bar">
        <span className="app-brand">
          <Logo variant="lockup" size={26} />
        </span>
        <div className="app-focus__end">
          <ThemeToggle size="sm" />
          {exitTo && (
            <Link to={exitTo} className="app-focus__exit">
              {exitLabel}
            </Link>
          )}
        </div>
      </header>
      <OfflineNotice />
      <main id="main" tabIndex={-1} className="app-focus__main">
        <RouteBoundary>
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </RouteBoundary>
      </main>
    </div>
  );
}
