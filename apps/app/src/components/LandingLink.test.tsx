/** p13-persist-cross-site: links from the app to the landing site carry the current theme. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { setTheme } from '@moveguard/ui';
import { LANDING_URL, landingLink } from '../config';
import { LandingLink } from './LandingLink';

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
});
afterEach(() => cleanup());

describe('links to the landing site', () => {
  it('add only the theme', () => {
    expect(landingLink('/privacy', 'dark')).toBe(new URL('/privacy?theme=dark', LANDING_URL).toString());
    expect(landingLink('/', 'light')).toBe(new URL('/?theme=light', LANDING_URL).toString());
    expect(landingLink('/terms', null)).toBe(new URL('/terms', LANDING_URL).toString());
  });

  it('follow theme changes while rendered, so a new tab gets the current theme', () => {
    act(() => setTheme('light', { animate: false, persist: false }));
    render(
      <LandingLink path="/privacy" newTab>
        Privacy policy
      </LandingLink>,
    );
    const link = screen.getByRole('link', { name: 'Privacy policy' });
    expect(link.getAttribute('href')).toBe(landingLink('/privacy', 'light'));
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toBe('noopener noreferrer');

    act(() => setTheme('dark', { animate: false, persist: false }));
    expect(link.getAttribute('href')).toBe(landingLink('/privacy', 'dark'));
  });
});
