import { Suspense, useState } from 'react';
import { Link, Outlet, useLocation } from 'react-router';
import { Dialog, Logo, MenuIcon, OfflineIndicator, SkipLink, ThemeToggle } from '@moveguard/ui';
import { isVerifiedClinician, useAuth } from '../../services/auth';
import { ModeBadge } from './ModeBadge';
import { NavList } from './NavList';
import { bottomNav, clinicianNav, isActiveSection, moreNav, sideNav } from './nav';
import { RouteBoundary } from './RouteBoundary';
import { RouteFallback } from './RouteFallback';
import { useRouteEffects } from './useRouteEffects';

const LOCAL_OFFLINE_MESSAGE = 'You are offline. Everything in MoveGuard keeps working on this device.';

/**
 * Main app shell: side navigation on wide screens; compact top bar and bottom navigation on small screens.
 * Cloud-only destinations appear only for people who can use them.
 */
export default function AppShell() {
  const { pathname } = useLocation();
  const auth = useAuth();
  const [moreOpen, setMoreOpen] = useState(false);
  useRouteEffects();

  const clinician = isVerifiedClinician({ mode: auth.mode, me: auth.me, user: auth.user });
  const isLocal = auth.mode === 'local';
  const more = moreNav({ clinician });
  const moreActive = more.some((item) => isActiveSection(pathname, item.to));
  const clinicianItems = clinicianNav({ clinician });

  return (
    <div className="app-shell">
      <SkipLink href="#main">Skip to main content</SkipLink>

      <aside className="app-sidebar">
        <Link to="/dashboard" className="app-brand" aria-label="MoveGuard dashboard">
          <Logo variant="lockup" size={30} decorative />
        </Link>
        <nav className="app-sidenav" aria-label="Main">
          <NavList items={sideNav()} pathname={pathname} variant="side" />
          {clinicianItems.length > 0 && (
            <>
              <p className="app-sidenav__heading mg-eyebrow">Clinician</p>
              <NavList items={clinicianItems} pathname={pathname} variant="side" />
            </>
          )}
        </nav>
        <div className="app-sidebar__foot">
          {isLocal && <ModeBadge />}
          <div className="app-theme-row">
            <span className="mg-body-s mg-muted" aria-hidden="true">
              Theme
            </span>
            <ThemeToggle size="sm" />
          </div>
        </div>
      </aside>

      <header className="app-topbar">
        <Link to="/dashboard" className="app-brand" aria-label="MoveGuard dashboard">
          <Logo variant="lockup" size={26} decorative className="app-brand__lockup" />
          <Logo variant="mark" size={28} decorative className="app-brand__mark" />
        </Link>
        <div className="app-topbar__end">
          {isLocal && <ModeBadge compact />}
          <ThemeToggle size="sm" />
        </div>
      </header>

      <div className="app-body">
        <OfflineIndicator position="top" offlineMessage={isLocal ? LOCAL_OFFLINE_MESSAGE : undefined} />
        <main id="main" tabIndex={-1} className="app-main">
          <RouteBoundary>
            <Suspense fallback={<RouteFallback />}>
              <Outlet />
            </Suspense>
          </RouteBoundary>
        </main>
      </div>

      <nav className="app-tabbar" aria-label="Main">
        <NavList items={bottomNav()} pathname={pathname} variant="tab">
          <li>
            <button
              type="button"
              className={moreActive ? 'app-tab app-tab--active' : 'app-tab'}
              aria-haspopup="dialog"
              aria-expanded={moreOpen}
              onClick={() => setMoreOpen(true)}
            >
              <MenuIcon size={22} />
              <span>More</span>
            </button>
          </li>
        </NavList>
      </nav>

      <Dialog open={moreOpen} onClose={() => setMoreOpen(false)} title="More" size="sm" className="app-more-sheet">
        <nav aria-label="More">
          <NavList items={more} pathname={pathname} variant="sheet" onNavigate={() => setMoreOpen(false)} />
        </nav>
      </Dialog>
    </div>
  );
}
