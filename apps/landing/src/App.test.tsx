/**
 * Error isolation: a failing piece of site chrome falls back on its own (the page stays usable), and the root
 * boundary shows the crash page only when the shell itself fails.
 */
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';

const broken = vi.hoisted(() => ({ app: false, nav: false, footer: false, search: false, consent: false, contact: false, firstLoad: false }));

function boom(part: string): never {
  throw new Error(`${part} failed`);
}

vi.mock('./sections/Nav', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sections/Nav')>();
  return { ...actual, Nav: (props: Parameters<typeof actual.Nav>[0]) => (broken.nav ? boom('Nav') : <actual.Nav {...props} />) };
});
vi.mock('./sections/Footer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sections/Footer')>();
  return { ...actual, Footer: () => (broken.footer ? boom('Footer') : <actual.Footer />) };
});
vi.mock('./search/SearchDialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./search/SearchDialog')>();
  return {
    ...actual,
    SearchDialog: (props: Parameters<typeof actual.SearchDialog>[0]) => (broken.search ? boom('Search') : <actual.SearchDialog {...props} />),
  };
});
vi.mock('./sections/SiteChrome', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./sections/SiteChrome')>();
  return {
    ...actual,
    FloatingContact: () => (broken.contact ? boom('FloatingContact') : <actual.FloatingContact />),
    FirstLoadScreen: () => (broken.firstLoad ? boom('FirstLoadScreen') : <actual.FirstLoadScreen />),
  };
});
vi.mock('@moveguard/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@moveguard/ui')>();
  return {
    ...actual,
    CookieConsent: (props: Parameters<typeof actual.CookieConsent>[0]) => (broken.consent ? boom('CookieConsent') : <actual.CookieConsent {...props} />),
  };
});
vi.mock('./App', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./App')>();
  const RealApp = actual.default;
  return { ...actual, default: () => (broken.app ? boom('App') : <RealApp />) };
});

const { default: App } = await import('./App');
const { Root } = await import('./Root');

function renderApp(path = '/terms') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

describe('landing error isolation', () => {
  let consoleError: ReturnType<typeof vi.spyOn>;
  beforeAll(() => {
    // React reports every caught render error on the console; the assertions below check the outcome instead.
    consoleError = vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });
  afterAll(() => consoleError.mockRestore());
  afterEach(() => {
    cleanup();
    for (const key of Object.keys(broken) as (keyof typeof broken)[]) broken[key] = false;
  });

  it('renders the normal chrome when nothing fails', () => {
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeTruthy();
    expect(document.querySelector('.lp-chrome-fallback')).toBeNull();
  });

  it('keeps the page and a plain header when the navigation fails', () => {
    broken.nav = true;
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeTruthy();
    const header = document.querySelector('header.lp-chrome-fallback')!;
    expect(header).not.toBeNull();
    expect(header.querySelector('a[aria-label="MoveGuard home"]')).not.toBeNull();
    expect(screen.getByRole('link', { name: 'Get started' })).toBeTruthy();
    expect(screen.getByRole('contentinfo')).toBeTruthy();
  });

  it('keeps the page and the legal links when the footer fails', () => {
    broken.footer = true;
    renderApp();
    expect(screen.getByRole('heading', { level: 1, name: 'Terms of service' })).toBeTruthy();
    const footer = document.querySelector('footer.lp-chrome-fallback')!;
    expect(footer.textContent).toContain('Privacy policy');
    expect(footer.textContent).toContain('Terms of service');
  });

  it('drops failing widgets (search, cookie banner, contact, first-load screen) and keeps the page', () => {
    Object.assign(broken, { search: true, consent: true, contact: true, firstLoad: true });
    renderApp('/privacy');
    expect(screen.getByRole('heading', { level: 1, name: 'Privacy policy' })).toBeTruthy();
    expect(document.querySelector('header.lp-header')).not.toBeNull();
    expect(document.querySelector('footer.lp-footer')).not.toBeNull();
  });

  it('shows the crash page, without router hooks, when the shell itself fails', () => {
    broken.app = true;
    render(<Root />);
    expect(screen.getByRole('heading', { level: 1, name: 'This page could not be displayed.' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Reload the page' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Go to the home page' }).getAttribute('href')).toBe('/');
    expect(screen.getByRole('link', { name: 'Open the app' }).getAttribute('href')).toBe('http://localhost:5174');
  });
});
