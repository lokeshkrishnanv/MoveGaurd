/**
 * Site header: logo, section links with active-section indication, search, theme switch and "Open the app".
 * Floats as a light plate over the hero (always legible on both hero states) and becomes a solid bar with a
 * hairline after the hero. Below 1200 px the links move into an accessible menu.
 */
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useLocation } from 'react-router';
import { animate, stagger } from 'animejs';
import { CloseIcon, Kbd, Logo, MenuIcon, SearchIcon, ThemeToggle } from '@moveguard/ui';
import { AppLinkButton } from './AppLinkButton';
import { SectionLink } from './SectionLink';
import { NAV_ITEMS, PAGE_SECTIONS, focusableWithin } from './siteNav';
import { prefersReducedMotion, useActiveSection } from '../lib/scroll';

export interface NavProps {
  onOpenSearch: () => void;
}

const DESKTOP_QUERY = '(min-width: 1200px)';

function isMacLike(): boolean {
  return typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);
}

/** True once the hero has scrolled under the header (home route only; other routes are always solid). */
function useSolidHeader(isHome: boolean): boolean {
  const [solid, setSolid] = useState(!isHome);
  useEffect(() => {
    if (!isHome) {
      setSolid(true);
      return;
    }
    const hero = document.getElementById('home');
    if (!hero || typeof IntersectionObserver === 'undefined') {
      const onScroll = () => setSolid(window.scrollY > window.innerHeight * 0.8);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }
    const observer = new IntersectionObserver(([entry]) => setSolid(!entry?.isIntersecting), {
      rootMargin: '-72px 0px 0px 0px',
    });
    observer.observe(hero);
    return () => observer.disconnect();
  }, [isHome]);
  return solid;
}

export function Nav({ onOpenSearch }: NavProps) {
  const location = useLocation();
  const isHome = location.pathname === '/';
  const solid = useSolidHeader(isHome);
  const active = useActiveSection(PAGE_SECTIONS, isHome);
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const shortcut = isMacLike() ? ['⌘', 'K'] : ['Ctrl', 'K'];

  const close = useCallback((returnFocus: boolean) => {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }, []);

  // Close on navigation.
  useEffect(() => {
    setOpen(false);
  }, [location.pathname, location.hash, location.key]);

  // Close when the viewport grows into the desktop layout.
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia(DESKTOP_QUERY);
    const onChange = () => mq.matches && setOpen(false);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  // Open menu: lock scroll, move focus in, trap Tab, close on Escape.
  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    const root = document.documentElement;
    root.classList.add('lp-scroll-lock');
    const first = menu ? focusableWithin(menu)[0] : undefined;
    first?.focus();
    if (menu && !prefersReducedMotion()) {
      animate(menu, { opacity: [0, 1], y: [-8, 0], duration: 220, ease: 'out(3)' });
      animate(menu.querySelectorAll('.lp-menu__link'), { opacity: [0, 1], x: [-10, 0], duration: 260, delay: stagger(25, { start: 30 }), ease: 'out(3)' });
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        close(true);
        return;
      }
      if (e.key !== 'Tab' || !menu || !buttonRef.current) return;
      const items = [buttonRef.current, ...focusableWithin(menu)];
      const idx = items.indexOf(document.activeElement as HTMLElement);
      if (e.shiftKey && (idx <= 0)) {
        e.preventDefault();
        items[items.length - 1]!.focus();
      } else if (!e.shiftKey && (idx === items.length - 1 || idx === -1)) {
        e.preventDefault();
        items[0]!.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      root.classList.remove('lp-scroll-lock');
    };
  }, [open, close]);

  const links = (variant: 'bar' | 'menu') =>
    NAV_ITEMS.map((item) => {
      const current = isHome && active === item.id;
      return (
        <li key={item.id}>
          <SectionLink
            to={item.id}
            className={variant === 'bar' ? 'lp-nav__link' : 'lp-menu__link'}
            aria-current={current ? 'location' : undefined}
            onClick={variant === 'menu' ? () => setOpen(false) : undefined}
          >
            {item.label}
          </SectionLink>
        </li>
      );
    });

  return (
    <header className="lp-header" data-solid={solid || open ? 'true' : 'false'} data-menu={open ? 'open' : 'closed'}>
      <div className="lp-header__bar">
        <Link to="/" className="lp-header__brand" aria-label="MoveGuard home">
          <Logo variant="lockup" size={28} decorative />
        </Link>
        <nav className="lp-nav" aria-label="Primary">
          <ul className="lp-nav__list">{links('bar')}</ul>
        </nav>
        <div className="lp-header__actions">
          <button type="button" className="lp-search-trigger" onClick={onOpenSearch} aria-keyshortcuts={isMacLike() ? 'Meta+K' : 'Control+K'}>
            <SearchIcon size={18} />
            <span className="lp-search-trigger__label">Search</span>
            <Kbd keys={shortcut} className="lp-search-trigger__kbd" aria-hidden="true" />
          </button>
          <ThemeToggle size="sm" className="lp-header__theme" />
          <AppLinkButton size="sm" className="lp-header__cta">
            Open the app
          </AppLinkButton>
          <button
            ref={buttonRef}
            type="button"
            className="lp-menu-button"
            aria-expanded={open}
            aria-controls="lp-mobile-menu"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <CloseIcon size={20} /> : <MenuIcon size={20} />}
            <span className="mg-visually-hidden">{open ? 'Close menu' : 'Open menu'}</span>
          </button>
        </div>
      </div>
      <div id="lp-mobile-menu" ref={menuRef} className="lp-menu" hidden={!open}>
        <nav aria-label="Primary (menu)">
          <ul className="lp-menu__list">{links('menu')}</ul>
        </nav>
        <div className="lp-menu__tools">
          <button
            type="button"
            className="lp-menu__search"
            onClick={() => {
              setOpen(false);
              onOpenSearch();
            }}
          >
            <SearchIcon size={18} /> Search the site
          </button>
          <div className="lp-menu__theme">
            <span aria-hidden="true">Dark theme</span>
            <ThemeToggle size="sm" />
          </div>
          <AppLinkButton size="md" className="lp-menu__cta" onClick={() => setOpen(false)}>
            Open the app
          </AppLinkButton>
        </div>
      </div>
    </header>
  );
}
