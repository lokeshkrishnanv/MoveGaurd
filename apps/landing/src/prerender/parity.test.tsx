/**
 * The static page must look exactly like React's first render, or the swap shows. Each piece is compared with the
 * component React renders: same elements, classes and styling attributes, text and links. When one of these fails
 * after a change to Nav, Footer, HeroContent, LegalPage, PrivacyPage, TermsPage or NotFoundPage, make the same change
 * in src/prerender (ShellChrome.tsx, ShellHero.tsx or ShellPages.tsx).
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cleanup, render } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { MemoryRouter } from 'react-router';
import { HeroContent } from '../hero/HeroContent';
import { metaForLabel } from '../hero/objectLabel';
import { DEFAULT_VARIATION } from '../hero/variations';
import NotFoundPage from '../pages/NotFoundPage';
import PrivacyPage from '../pages/PrivacyPage';
import TermsPage from '../pages/TermsPage';
import { Footer } from '../sections/Footer';
import { Nav } from '../sections/Nav';
import { themeSwitchMarkup } from './render';
import { ShellFooter, ShellHeader } from './ShellChrome';
import { ShellHero } from './ShellHero';
import { LEGAL_PAGES, NOT_FOUND_COPY, ShellLegal, ShellNotFound } from './ShellPages';

/** Attributes the stylesheets select on. */
const STYLED = ['class', 'style', 'aria-selected', 'aria-disabled', 'aria-pressed', 'aria-current', 'data-current', 'data-solid', 'data-menu', 'data-state', 'hidden'];

/** An attribute's value; inline styles as the CSSOM reads them (React writes them through it, markup does not). */
function attr(el: Element, name: string): string | null {
  return name === 'style' && el instanceof HTMLElement ? el.style.cssText : el.getAttribute(name);
}

/** One line per element, in document order: tag and styling attributes. */
function structure(root: Element): string[] {
  return [root, ...Array.from(root.querySelectorAll('*'))].map((el) =>
    [el.tagName.toLowerCase(), ...STYLED.filter((a) => el.hasAttribute(a)).map((a) => `${a}="${attr(el, a)}"`)].join(' '),
  );
}

/** React Router marks its links for route discovery; no stylesheet or script of the site reads the mark. */
function withoutRouterMarks<T extends Element>(el: T): T {
  el.querySelectorAll('[data-discover]').forEach((a) => a.removeAttribute('data-discover'));
  return el;
}
const text = (el: Element) => (el.textContent ?? '').replace(/\s+/g, ' ').trim();
/** Link names and targets (the app link's theme and attribution query is added on click). */
const links = (el: Element) => Array.from(el.querySelectorAll('a')).map((a) => `${text(a)} -> ${(a.getAttribute('href') ?? '').replace(/\?.*$/, '')}`);

/** The static markup as elements of the test document. */
function parsed(markup: string): Element {
  const host = document.createElement('div');
  host.innerHTML = markup;
  document.body.append(host);
  return host.firstElementChild!;
}

/** Markup split at each tag, so a failure points at the element that differs. */
const tags = (el: Element) => el.outerHTML.split(/(?=<)/);

function expectSame(shell: Element, real: Element) {
  expect(structure(shell)).toEqual(structure(real));
  expect(text(shell)).toBe(text(real));
  expect(links(shell)).toEqual(links(real));
}

beforeEach(() => document.documentElement.removeAttribute('data-theme'));
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
});

describe('static page and React render the same markup', () => {
  it('header: Nav at rest, on the home page and on other routes', () => {
    for (const path of ['/', '/privacy']) {
      const real = render(
        <MemoryRouter initialEntries={[path]}>
          <Nav onOpenSearch={() => undefined} />
        </MemoryRouter>,
      ).container.querySelector('header')!;
      // The closed menu is hidden: the static page leaves it out.
      real.querySelector('#lp-mobile-menu')!.remove();
      const shell = parsed(renderToStaticMarkup(<ShellHeader onHome={path === '/'} themeSwitches={themeSwitchMarkup()} />));
      // The static page carries one theme switch per theme; React renders the one of the current theme (light here).
      shell.querySelector('.lp-shell-theme--dark')!.remove();
      const light = shell.querySelector('.lp-shell-theme--light')!;
      light.replaceWith(...Array.from(light.childNodes));
      // Once mounted, anime.js writes the switch art's rest state inline (the values ThemeToggle.css draws from
      // data-state): compare the art as rendered, before any effect.
      for (const art of [shell, real].map((h) => h.querySelector('.mg-theme-toggle__track')!)) {
        art.removeAttribute('style');
        art.replaceChildren();
      }
      expectSame(shell, real);
      cleanup();
    }
  });

  it('hero: HeroContent State A on mount (default variation, the 3D model still loading)', () => {
    const real = render(
      <HeroContent
        layer="a"
        selected={DEFAULT_VARIATION}
        shown={DEFAULT_VARIATION}
        objectLabel={metaForLabel(DEFAULT_VARIATION)}
        analysisOn={false}
        objectAvailable
        objectLive={false}
      />,
    ).container.querySelector('.mg-hero__inner')!;
    // Left out of the static page: the loading label (it fades in 1.2 s after React mounts) and the screen-reader
    // descriptions of the 3D model and its controls.
    real.querySelectorAll('.mg-hero__loading, #mg-hero-push-hint, #mg-hero-loading, .mg-hero__caption > .mg-visually-hidden').forEach((el) => el.remove());

    const section = parsed(renderToStaticMarkup(<ShellHero />));
    expect([section.id, section.className, section.getAttribute('aria-labelledby'), section.getAttribute('data-variation')]).toEqual([
      'home',
      'mg-hero',
      'mg-hero-title',
      DEFAULT_VARIATION,
    ]);
    const shell = section.querySelector('.mg-hero__layer--a > .mg-hero__inner')!;
    // Static-only: the State B patch and twins, and the inert wrapper of the selector.
    shell.querySelectorAll('.lp-shell-patch, .lp-shell-twin').forEach((el) => el.remove());
    const wrapper = shell.querySelector('.mg-hero__variation > div[inert]:not([class])')!;
    wrapper.replaceWith(...Array.from(wrapper.childNodes));
    expectSame(shell, real);
  });

  it('hero State B twins: the State B layer’s figure label and variation block', () => {
    const real = render(
      <HeroContent
        layer="b"
        selected={DEFAULT_VARIATION}
        shown={DEFAULT_VARIATION}
        objectLabel={metaForLabel(DEFAULT_VARIATION)}
        analysisOn={false}
        objectAvailable
        objectLive={false}
      />,
    ).container;
    const shell = parsed(renderToStaticMarkup(<ShellHero />));
    for (const part of ['.mg-hero__figure', '.mg-hero__variation']) {
      const twin = shell.querySelector(`${part}.lp-shell-twin`)!.cloneNode(true) as Element;
      // The twin carries State B's classes itself (it sits in State A's grid).
      twin.classList.remove('mg-hero__layer', 'mg-hero__layer--b', 'lp-shell-b', 'lp-shell-twin');
      expectSame(twin, real.querySelector(part)!);
    }
  });

  it('privacy policy and terms: LegalPage, element for element', () => {
    for (const [Page, key] of [
      [PrivacyPage, 'privacy'],
      [TermsPage, 'terms'],
    ] as const) {
      const real = render(
        <MemoryRouter initialEntries={[`/${key}`]}>
          <Page />
        </MemoryRouter>,
      ).container.querySelector('article.lp-legal')!;
      const shell = parsed(renderToStaticMarkup(<ShellLegal page={LEGAL_PAGES[key]} />));
      expect(shell.querySelector('.lp-legal__print')!.hasAttribute('inert')).toBe(true);
      shell.querySelector('.lp-legal__print')!.removeAttribute('inert');
      expect(tags(shell)).toEqual(tags(withoutRouterMarks(real)));
      cleanup();
    }
  });

  it('not found: NotFoundPage, except the sentence that names the address', () => {
    const real = render(
      <MemoryRouter initialEntries={['/no/such/page']}>
        <NotFoundPage />
      </MemoryRouter>,
    ).container.querySelector('section.lp-notfound')!;
    const shell = parsed(renderToStaticMarkup(<ShellNotFound />));
    expect(text(real.querySelector('p.lp-body-l')!)).toContain('/no/such/page');
    expect(text(shell.querySelector('p.lp-body-l')!)).toBe(NOT_FOUND_COPY.body);
    // The same sentence apart from the address: "The address /path does …" and "This address does …".
    expect(text(real.querySelector('p.lp-body-l')!).replace(/^The address \/no\/such\/page /, 'This address ')).toBe(NOT_FOUND_COPY.body);
    for (const page of [real, shell]) page.querySelector('p.lp-body-l')!.replaceChildren();
    expectSame(shell, real);
  });

  it('footer: Footer, on the home page and on other routes', () => {
    for (const path of ['/', '/terms']) {
      const real = render(
        <MemoryRouter initialEntries={[path]}>
          <Footer />
        </MemoryRouter>,
      ).container.querySelector('footer')!;
      const shell = parsed(renderToStaticMarkup(<ShellFooter onHome={path === '/'} />));
      expectSame(shell, real);
      cleanup();
    }
  });
});
