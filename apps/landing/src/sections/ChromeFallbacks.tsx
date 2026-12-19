/**
 * Isolation for site chrome: each piece renders inside its own error boundary, so one failing widget cannot blank
 * the page. The header and footer fall back to plain versions that keep the essential links.
 */
import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { ErrorBoundary, Logo } from '@moveguard/ui';
import { AppTextLink } from './AppLinkButton';
import { SCREENING_STATEMENT } from './content';

/** Renders `children`, or `fallback` (nothing by default) if they throw. */
export function Isolated({ children, fallback = null }: { children: ReactNode; fallback?: ReactNode }) {
  return <ErrorBoundary fallback={() => fallback}>{children}</ErrorBoundary>;
}

export function HeaderFallback() {
  return (
    <header className="lp-chrome-fallback">
      <div className="lp-container lp-chrome-fallback__inner">
        <Link to="/" aria-label="MoveGuard home" className="lp-chrome-fallback__brand">
          <Logo variant="lockup" size={28} decorative />
        </Link>
        <AppTextLink path="/">Get started</AppTextLink>
      </div>
    </header>
  );
}

export function FooterFallback() {
  return (
    <footer className="lp-chrome-fallback lp-chrome-fallback--footer">
      <div className="lp-container lp-chrome-fallback__inner">
        <p>{SCREENING_STATEMENT}</p>
        <nav aria-label="Footer: legal">
          <ul className="lp-chrome-fallback__links">
            <li>
              <Link to="/privacy">Privacy policy</Link>
            </li>
            <li>
              <Link to="/terms">Terms of service</Link>
            </li>
          </ul>
        </nav>
      </div>
    </footer>
  );
}
