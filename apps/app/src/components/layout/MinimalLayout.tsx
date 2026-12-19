import { Suspense } from 'react';
import { Link, Outlet } from 'react-router';
import { Logo, SkipLink, ThemeToggle } from '@moveguard/ui';
import { OfflineNotice } from './OfflineNotice';
import { RouteBoundary } from './RouteBoundary';
import { RouteFallback } from './RouteFallback';
import { useRouteEffects } from './useRouteEffects';

export interface MinimalLayoutProps {
  /** Print-friendly pages: the header is hidden when printing. */
  print?: boolean;
}

/** Minimal layout (404, print-friendly report): logo and theme switch only. */
export default function MinimalLayout({ print = false }: MinimalLayoutProps) {
  useRouteEffects();
  return (
    <div className={print ? 'app-minimal app-minimal--print' : 'app-minimal'}>
      <SkipLink href="#main" className="mg-no-print">
        Skip to main content
      </SkipLink>
      <header className="app-minimal__bar mg-no-print">
        <Link to="/" className="app-brand" aria-label="MoveGuard home">
          <Logo variant="lockup" size={26} decorative />
        </Link>
        <ThemeToggle size="sm" />
      </header>
      <OfflineNotice />
      <main id="main" tabIndex={-1} className="app-minimal__main">
        <RouteBoundary>
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </RouteBoundary>
      </main>
    </div>
  );
}
