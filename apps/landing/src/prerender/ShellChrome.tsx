/**
 * Site chrome of the build-time static page: the header (sections/Nav.tsx at rest) and the footer
 * (sections/Footer.tsx), with the same markup, classes and copy, so React's first render replaces them without a
 * visible change. Links work without JavaScript; controls that need it (search, theme switch, menu, cookie
 * preferences) are shown but `inert` until React takes over. Server-safe: no browser APIs, no router.
 */
import { Button, Kbd, Logo, MenuIcon, SearchIcon } from '@moveguard/ui';
import { appLink, SUPPORT_EMAIL } from '../config';
import { SCREENING_STATEMENT } from '../sections/content';
import { NAV_ITEMS } from '../sections/siteNav';

/** Where a home-page section link points (sections/SectionLink.tsx): an anchor on the home page, "/#id" elsewhere. */
export function sectionHref(id: string, onHome: boolean): string {
  return onHome ? `#${id}` : `/#${id}`;
}

/** Copy that sits inline in Nav.tsx and Footer.tsx (kept equal by parity.test.tsx). */
export const CHROME_COPY = {
  homeLabel: 'MoveGuard home',
  cta: 'Get started',
  search: 'Search',
  searchKeys: ['Ctrl', 'K'],
  openMenu: 'Open menu',
  footerAbout:
    'Camera-based movement screening for jumping, squatting and running, with plain-language explanations and corrective routines.',
  copyright: '© 2026 MoveGuard',
} as const;

export interface ShellHeaderProps {
  onHome: boolean;
  /**
   * The theme switch, rendered once per theme (render.tsx): the static page cannot know the visitor's theme, so CSS
   * shows the one that matches `data-theme`, which theme-init.js sets before the first paint.
   */
  themeSwitches: { light: string; dark: string };
}

/** The header as Nav renders it at rest: transparent over the hero on the home page, solid on other routes. */
export function ShellHeader({ onHome, themeSwitches }: ShellHeaderProps) {
  return (
    <header className="lp-header" data-solid={onHome ? 'false' : 'true'} data-menu="closed">
      <div className="lp-header__bar">
        <a href="/" className="lp-header__brand" aria-label={CHROME_COPY.homeLabel}>
          <Logo variant="lockup" size={28} decorative />
        </a>
        <nav className="lp-nav" aria-label="Primary">
          <ul className="lp-nav__list">
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <a href={sectionHref(item.id, onHome)} className="lp-nav__link">
                  {item.label}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <div className="lp-header__actions">
          <button type="button" className="lp-search-trigger" inert>
            <SearchIcon size={18} />
            <span className="lp-search-trigger__label">{CHROME_COPY.search}</span>
            <Kbd keys={[...CHROME_COPY.searchKeys]} className="lp-search-trigger__kbd" aria-hidden="true" />
          </button>
          <span className="lp-shell-theme lp-shell-theme--light" dangerouslySetInnerHTML={{ __html: themeSwitches.light }} />
          <span className="lp-shell-theme lp-shell-theme--dark" dangerouslySetInnerHTML={{ __html: themeSwitches.dark }} />
          <Button href={appLink('/')} size="sm" className="lp-header__cta">
            {CHROME_COPY.cta}
          </Button>
          <button type="button" className="lp-menu-button" inert>
            <MenuIcon size={20} />
            <span className="mg-visually-hidden">{CHROME_COPY.openMenu}</span>
          </button>
        </div>
      </div>
    </header>
  );
}

/** The footer as Footer renders it. */
export function ShellFooter({ onHome }: { onHome: boolean }) {
  return (
    <footer className="lp-footer">
      <div className="lp-container lp-footer__grid">
        <div className="lp-footer__brand">
          <a href="/" aria-label={CHROME_COPY.homeLabel} className="lp-footer__logo">
            <Logo variant="lockup" size={30} decorative />
          </a>
          <p>{CHROME_COPY.footerAbout}</p>
        </div>
        <nav className="lp-footer__col" aria-label="Footer: site">
          <h2 className="lp-footer__title">Site</h2>
          <ul>
            {NAV_ITEMS.map((item) => (
              <li key={item.id}>
                <a href={sectionHref(item.id, onHome)}>{item.label}</a>
              </li>
            ))}
          </ul>
        </nav>
        <nav className="lp-footer__col" aria-label="Footer: product">
          <h2 className="lp-footer__title">Product</h2>
          <ul>
            <li>
              <a href={appLink('/')}>Open the app</a>
            </li>
            <li>
              <a href={appLink('/assess')}>Assessments</a>
            </li>
          </ul>
        </nav>
        <nav className="lp-footer__col" aria-label="Footer: legal">
          <h2 className="lp-footer__title">Legal</h2>
          <ul>
            <li>
              <a href="/privacy">Privacy policy</a>
            </li>
            <li>
              <a href="/terms">Terms of service</a>
            </li>
            <li>
              <button type="button" className="lp-footer__button" inert>
                Cookie preferences
              </button>
            </li>
          </ul>
        </nav>
        {SUPPORT_EMAIL && (
          <div className="lp-footer__col">
            <h2 className="lp-footer__title">Contact</h2>
            <p>
              <a href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>
            </p>
          </div>
        )}
      </div>
      <div className="lp-container lp-footer__base">
        <p>{SCREENING_STATEMENT}</p>
        <p>{CHROME_COPY.copyright}</p>
      </div>
    </footer>
  );
}
