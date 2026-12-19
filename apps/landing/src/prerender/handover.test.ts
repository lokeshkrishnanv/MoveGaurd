import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  beginShellHandover,
  claimStaticHero,
  completeShellHandover,
  contentHasPainted,
  resetShellHandover,
  STATIC_SEEN_ATTR,
  staticPageSeen,
} from './handover';
import { SHELL_ROOT_ATTR } from './inject';

const STATIC_PAGE = `
  <a href="#main" class="mg-skip-link">Skip to content</a>
  <header><nav><a href="#features" class="lp-nav__link">Features</a><a href="#faq" class="lp-nav__link">FAQ</a></nav></header>
  <main id="main" tabindex="-1"><a href="https://app.example/" class="mg-button">Explore MoveGuard</a></main>
  <footer><a href="#features">Features</a><a href="#faq">FAQ</a></footer>`;

/** #root as the build writes it. */
function staticRoot(withPage = true, route = 'home'): HTMLElement {
  document.body.innerHTML = withPage ? `<div id="root" ${SHELL_ROOT_ATTR}="${route}">${STATIC_PAGE}</div>` : '<div id="root"></div>';
  return document.getElementById('root')!;
}

/** What createRoot's first commit does: new elements in place of the static ones. */
function reactCommit(root: HTMLElement) {
  root.innerHTML = STATIC_PAGE.replace('class="lp-nav__link"', 'class="lp-nav__link" data-react');
}

/** Paint Timing as the browser reports it. */
function painted(fcp: boolean) {
  vi.stubGlobal('PerformanceObserver', { supportedEntryTypes: ['paint', 'largest-contentful-paint'] });
  vi.spyOn(performance, 'getEntriesByType').mockImplementation((type: string) =>
    type === 'paint' && fcp ? ([{ name: 'first-contentful-paint', startTime: 900 }] as unknown as PerformanceEntryList) : [],
  );
}

afterEach(() => {
  resetShellHandover();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  document.documentElement.removeAttribute(STATIC_SEEN_ATTR);
  document.body.innerHTML = '';
});

describe('was the static page seen?', () => {
  const perf = (names: string[]) => ({ getEntriesByType: () => names.map((name) => ({ name })) as unknown as PerformanceEntryList });

  it('yes once the page has had its first contentful paint', () => {
    vi.stubGlobal('PerformanceObserver', { supportedEntryTypes: ['paint'] });
    expect(contentHasPainted(perf(['first-paint', 'first-contentful-paint']))).toBe(true);
    expect(contentHasPainted(perf(['first-paint']))).toBe(false);
    expect(contentHasPainted(perf([]))).toBe(false);
  });

  it('counts as seen when the browser cannot tell (never cover content that may be on screen)', () => {
    vi.stubGlobal('PerformanceObserver', undefined);
    expect(contentHasPainted(perf([]))).toBe(true);
    vi.stubGlobal('PerformanceObserver', { supportedEntryTypes: ['mark', 'measure'] });
    expect(contentHasPainted(perf([]))).toBe(true);
  });
});

describe('React taking over the static page', () => {
  it('keeps keyboard focus on the same link, marks the page as seen and clears the static marker', () => {
    painted(true);
    const root = staticRoot();
    root.querySelectorAll<HTMLElement>('.lp-nav__link')[0]!.focus();
    beginShellHandover(root);
    // Focus moves on while the app script is still starting.
    root.querySelectorAll<HTMLElement>('.lp-nav__link')[1]!.focus();
    reactCommit(root);
    expect(document.activeElement).toBe(document.body);

    completeShellHandover();
    expect(root.hasAttribute(SHELL_ROOT_ATTR)).toBe(false);
    expect(document.documentElement.hasAttribute(STATIC_SEEN_ATTR)).toBe(true);
    const focused = document.activeElement as HTMLElement;
    expect(focused.textContent).toBe('FAQ');
    expect(focused.hasAttribute('data-react')).toBe(false); // a new element, not the static one
    expect(root.contains(focused)).toBe(true);

    completeShellHandover(); // idempotent (StrictMode runs layout effects twice in development)
    expect(document.activeElement).toBe(focused);
  });

  it('keeps focus on the same one of a link that the header and the footer both carry', () => {
    painted(true);
    const root = staticRoot();
    const footerFaq = root.querySelector<HTMLElement>('footer a[href="#faq"]')!;
    footerFaq.focus();
    beginShellHandover(root);
    reactCommit(root);
    completeShellHandover();
    expect(document.activeElement).toBe(root.querySelector('footer a[href="#faq"]'));
    expect(document.activeElement).not.toBe(footerFaq);
  });

  it('finds main again by its id after the skip link was used', () => {
    painted(true);
    const root = staticRoot();
    document.getElementById('main')!.focus();
    beginShellHandover(root);
    reactCommit(root);
    completeShellHandover();
    expect(document.activeElement).toBe(document.getElementById('main'));
  });

  it('does not take focus away from an element React focused itself', () => {
    painted(true);
    const root = staticRoot();
    root.querySelector<HTMLElement>('.lp-nav__link')!.focus();
    beginShellHandover(root);
    reactCommit(root);
    root.querySelector<HTMLElement>('.mg-button')!.focus();
    completeShellHandover();
    expect(document.activeElement?.textContent).toBe('Explore MoveGuard');
  });

  it('lets the hero skip its entrance once, only when the visitor already saw the static hero', () => {
    painted(true);
    beginShellHandover(staticRoot());
    expect(staticPageSeen()).toBe(true);
    expect(claimStaticHero()).toBe(true);
    expect(claimStaticHero()).toBe(false); // a later visit to the home page plays it
    expect(staticPageSeen()).toBe(true);
  });

  it('keeps the entrance of a hero that no static hero preceded (another static page, or a later visit)', () => {
    painted(true);
    beginShellHandover(staticRoot(true, 'privacy'));
    expect(staticPageSeen()).toBe(true);
    expect(claimStaticHero()).toBe(false);

    beginShellHandover(staticRoot());
    completeShellHandover();
    expect(claimStaticHero()).toBe(false); // the hero mounts after the first commit, after navigating home
  });

  it('when React won the race to the first paint: the first-load screen and the entrance play as before', () => {
    painted(false);
    const root = staticRoot();
    beginShellHandover(root);
    expect(staticPageSeen()).toBe(false);
    expect(claimStaticHero()).toBe(false);
    reactCommit(root);
    completeShellHandover();
    expect(document.documentElement.hasAttribute(STATIC_SEEN_ATTR)).toBe(false);
    expect(root.hasAttribute(SHELL_ROOT_ATTR)).toBe(false);
  });

  it('decides once whether the page was seen, at the first question', () => {
    painted(false);
    beginShellHandover(staticRoot());
    expect(staticPageSeen()).toBe(false);
    painted(true);
    expect(staticPageSeen()).toBe(false);
  });

  it('does nothing without a static page (development server)', () => {
    painted(true);
    const root = staticRoot(false);
    beginShellHandover(root);
    expect(staticPageSeen()).toBe(false);
    expect(claimStaticHero()).toBe(false);
    completeShellHandover();
    expect(document.documentElement.hasAttribute(STATIC_SEEN_ATTR)).toBe(false);
  });

  it('does nothing when no hand-over was started (tests rendering Root directly)', () => {
    expect(() => completeShellHandover()).not.toThrow();
    expect(staticPageSeen()).toBe(false);
  });
});
