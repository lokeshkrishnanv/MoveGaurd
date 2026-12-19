/**
 * Structure, links and accessibility of the build-time static page (the same HTML render.test.tsx renders in Node),
 * checked in a DOM.
 */
import { afterEach, describe, expect, it } from 'vitest';
import { appLink, formatLegalDate, LEGAL_UPDATED } from '../config';
import { HERO_COPY } from '../hero/copy';
import { PRIVACY_SECTIONS, TERMS_SECTIONS } from '../pages/legalContent';
import { NAV_ITEMS } from '../sections/siteNav';
import type { ShellRoute } from './inject';
import { renderShell } from './render';
import { NOT_FOUND_COPY } from './ShellPages';

const ROUTES: readonly ShellRoute[] = ['home', 'privacy', 'terms', 'notFound'];

/** #root with the static page of `route`, as the browser parses the built file. */
function staticRoot(route: ShellRoute): HTMLElement {
  document.body.innerHTML = `<div id="root">${renderShell(route)}</div>`;
  return document.getElementById('root')!;
}

function linkNamed(root: ParentNode, name: string): HTMLAnchorElement {
  const links = Array.from(root.querySelectorAll<HTMLAnchorElement>('a[href]')).filter((a) => a.textContent?.trim() === name);
  expect(links, name).toHaveLength(1);
  return links[0]!;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('build-time static page: content and links', () => {
  it('home: hero copy and calls to action', () => {
    const root = staticRoot('home');
    expect(root.querySelector('h1')?.textContent).toBe(HERO_COPY.title);
    expect(root.querySelector('.mg-hero__eyebrow')?.textContent).toBe(HERO_COPY.eyebrow);
    expect(root.querySelector('.mg-hero__lead-text')?.textContent).toBe(HERO_COPY.lead);
    expect(linkNamed(root, HERO_COPY.primaryCta).getAttribute('href')).toBe(appLink('/'));
    expect(linkNamed(root, HERO_COPY.secondaryCta).getAttribute('href')).toBe(`#${HERO_COPY.explainerId}`);
  });

  it('links every navigation item to its section: an anchor on the home page, the home page elsewhere', () => {
    for (const route of ROUTES) {
      const root = staticRoot(route);
      const nav = Array.from(root.querySelectorAll('nav[aria-label="Primary"] a')).map((a) => [a.textContent, a.getAttribute('href')]);
      expect(nav, route).toEqual(NAV_ITEMS.map((item) => [item.label, route === 'home' ? `#${item.id}` : `/#${item.id}`]));
      expect(root.querySelector('a.lp-header__brand')?.getAttribute('href')).toBe('/');
      const legal = Array.from(root.querySelectorAll('nav[aria-label="Footer: legal"] a')).map((a) => a.getAttribute('href'));
      expect(legal).toEqual(['/privacy', '/terms']);
    }
  });

  it('privacy and terms: the whole document, with its date, contents and section anchors', () => {
    for (const [route, sections, updated, title] of [
      ['privacy', PRIVACY_SECTIONS, LEGAL_UPDATED.privacy, 'Privacy policy'],
      ['terms', TERMS_SECTIONS, LEGAL_UPDATED.terms, 'Terms of service'],
    ] as const) {
      const root = staticRoot(route);
      expect(root.querySelector('h1')?.textContent).toBe(title);
      expect(root.querySelector('.lp-legal__updated time')?.getAttribute('datetime')).toBe(updated);
      expect(root.querySelector('.lp-legal__updated time')?.textContent).toBe(formatLegalDate(updated));
      const body = root.querySelector('.lp-legal__body')!.textContent!;
      for (const section of sections) {
        expect(document.getElementById(section.id), section.id).not.toBeNull();
        expect(root.querySelector(`.lp-legal__toc a[href="#${section.id}"]`)?.textContent).toBe(section.title);
        for (const block of section.blocks) for (const text of block.kind === 'p' ? [block.text] : block.items) expect(body).toContain(text);
      }
    }
  });

  it('not found: the heading, a calm explanation and the way back', () => {
    const root = staticRoot('notFound');
    expect(root.querySelector('h1')?.textContent).toBe(NOT_FOUND_COPY.title);
    expect(root.querySelector('.lp-notfound p.lp-body-l')?.textContent).toBe(NOT_FOUND_COPY.body);
    expect(linkNamed(root.querySelector('.lp-notfound')!, 'Go to the home page').getAttribute('href')).toBe('/');
    expect(linkNamed(root.querySelector('.lp-notfound')!, 'Open the app').getAttribute('href')).toBe(appLink('/'));
    expect(linkNamed(root.querySelector('.lp-notfound')!, 'Read the FAQ').getAttribute('href')).toBe('/#faq');
  });
});

describe('build-time static page: accessibility', () => {
  it('has one h1, a skip link to main and the landmarks of App.tsx, in its order', () => {
    for (const route of ROUTES) {
      const root = staticRoot(route);
      expect(root.querySelectorAll('h1'), route).toHaveLength(1);
      expect(Array.from(root.children).map((el) => el.tagName.toLowerCase() + (el.id ? `#${el.id}` : ''))).toEqual(['a', 'header', 'main#main', 'footer']);
      expect(root.firstElementChild?.getAttribute('href')).toBe('#main');
      expect(root.firstElementChild?.className).toBe('mg-skip-link');
      expect(document.getElementById('main')?.getAttribute('tabindex')).toBe('-1');
      expect(root.querySelector('header nav[aria-label="Primary"]')).not.toBeNull();
    }
  });

  it('keeps controls that need JavaScript inert until React takes over; every link stays usable', () => {
    for (const route of ROUTES) {
      const root = staticRoot(route);
      for (const button of Array.from(root.querySelectorAll('button'))) expect(button.closest('[inert]'), button.outerHTML.slice(0, 80)).not.toBeNull();
      for (const link of Array.from(root.querySelectorAll('a[href]'))) {
        expect(link.closest('[inert]'), link.outerHTML.slice(0, 80)).toBeNull();
        expect(link.closest('[aria-hidden="true"]'), link.outerHTML.slice(0, 80)).toBeNull();
      }
    }
  });

  it('home: the State B pieces are visual only, and no page repeats an id', () => {
    const root = staticRoot('home');
    const stateB = Array.from(root.querySelectorAll('.lp-shell-patch, .lp-shell-twin'));
    expect(stateB).toHaveLength(3);
    for (const el of stateB) expect(el.getAttribute('aria-hidden')).toBe('true');
    for (const route of ROUTES) {
      const ids = Array.from(staticRoot(route).querySelectorAll('[id]')).map((el) => el.id);
      expect(new Set(ids).size, route).toBe(ids.length);
    }
  });

  it('carries the theme switch once per theme, both inert', () => {
    const root = staticRoot('home');
    const light = root.querySelector('.lp-shell-theme--light .mg-theme-toggle')!;
    const dark = root.querySelector('.lp-shell-theme--dark .mg-theme-toggle')!;
    expect([light.getAttribute('data-state'), light.getAttribute('aria-checked')]).toEqual(['light', 'false']);
    expect([dark.getAttribute('data-state'), dark.getAttribute('aria-checked')]).toEqual(['dark', 'true']);
    expect(light.hasAttribute('inert') && dark.hasAttribute('inert')).toBe(true);
  });
});
