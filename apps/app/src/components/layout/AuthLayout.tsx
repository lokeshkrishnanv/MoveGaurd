import { Suspense } from 'react';
import { Outlet } from 'react-router';
import { Logo, SkipLink, ThemeToggle } from '@moveguard/ui';
import { LANDING_URL } from '../../config';
import { RouteBoundary } from './RouteBoundary';
import { RouteFallback } from './RouteFallback';
import { useRouteEffects } from './useRouteEffects';

/** Layout of the account pages (cloud) and the device-profile screen (local): one calm column. */
export default function AuthLayout() {
  useRouteEffects();
  return (
    <div className="app-auth">
      <SkipLink href="#main">Skip to main content</SkipLink>
      <header className="app-auth__bar">
        <a href={LANDING_URL} className="app-brand" aria-label="MoveGuard website">
          <Logo variant="lockup" size={28} decorative />
        </a>
        <ThemeToggle size="sm" />
      </header>
      <main id="main" tabIndex={-1} className="app-auth__main">
        <RouteBoundary>
          <Suspense fallback={<RouteFallback />}>
            <Outlet />
          </Suspense>
        </RouteBoundary>
      </main>
    </div>
  );
}
