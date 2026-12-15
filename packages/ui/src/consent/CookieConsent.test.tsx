import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CookieConsent } from './CookieConsent';
import {
  CONSENT_CHANGE_EVENT,
  CONSENT_STORAGE_KEY,
  clearConsent,
  getConsent,
  hasAttributionConsent,
  openConsentPreferences,
  parseConsent,
  setConsent,
  type ConsentChangeDetail,
} from './consentStore';
import { useConsent } from './useConsent';

function stored(): Record<string, unknown> | null {
  const raw = localStorage.getItem(CONSENT_STORAGE_KEY);
  return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
}

function listen() {
  const events: ConsentChangeDetail[] = [];
  const handler = (event: CustomEvent<ConsentChangeDetail>) => events.push(event.detail);
  window.addEventListener(CONSENT_CHANGE_EVENT, handler);
  return { events, stop: () => window.removeEventListener(CONSENT_CHANGE_EVENT, handler) };
}

beforeEach(() => {
  localStorage.clear();
});

afterEach(() => {
  cleanup();
  localStorage.clear();
});

describe('consent store', () => {
  it('stores { version: 1, attribution, decidedAt } and fires consentchange', () => {
    const { events, stop } = listen();
    const record = setConsent({ attribution: true });
    stop();
    expect(stored()).toEqual({ version: 1, attribution: true, decidedAt: record.decidedAt });
    expect(Number.isNaN(Date.parse(record.decidedAt))).toBe(false);
    expect(events).toEqual([{ consent: record, attribution: true }]);
    expect(getConsent()).toEqual(record);
    expect(hasAttributionConsent()).toBe(true);
  });

  it('treats missing, malformed or outdated records as undecided', () => {
    expect(getConsent()).toBeNull();
    expect(parseConsent('not json')).toBeNull();
    expect(parseConsent(JSON.stringify({ version: 2, attribution: true, decidedAt: '2026-12-01T10:00:00.000Z' }))).toBeNull();
    expect(parseConsent(JSON.stringify({ version: 1, attribution: 'yes', decidedAt: '2026-12-01T10:00:00.000Z' }))).toBeNull();
    expect(parseConsent(JSON.stringify({ version: 1, attribution: false, decidedAt: 'soon' }))).toBeNull();
    localStorage.setItem(CONSENT_STORAGE_KEY, '{"version":0}');
    expect(getConsent()).toBeNull();
    expect(hasAttributionConsent()).toBe(false);
  });

  it('clearing the choice removes it and notifies listeners', () => {
    setConsent({ attribution: true });
    const { events, stop } = listen();
    clearConsent();
    stop();
    expect(localStorage.getItem(CONSENT_STORAGE_KEY)).toBeNull();
    expect(events).toEqual([{ consent: null, attribution: false }]);
  });

  it('useConsent follows changes from this page and from other tabs', () => {
    const { result } = renderHook(() => useConsent());
    expect(result.current.decided).toBe(false);
    expect(result.current.attribution).toBe(false);

    act(() => result.current.setConsent({ attribution: false }));
    expect(result.current.decided).toBe(true);
    expect(result.current.attribution).toBe(false);
    expect(result.current.decidedAt).toBe(stored()?.decidedAt);

    // Another tab allowed attribution.
    const other = JSON.stringify({ version: 1, attribution: true, decidedAt: '2026-12-15T09:00:00.000Z' });
    const { events, stop } = listen();
    act(() => {
      localStorage.setItem(CONSENT_STORAGE_KEY, other);
      window.dispatchEvent(new StorageEvent('storage', { key: CONSENT_STORAGE_KEY, newValue: other }));
    });
    stop();
    expect(result.current.attribution).toBe(true);
    expect(events[0]?.attribution).toBe(true); // re-broadcast for non-React listeners
  });
});

describe('<CookieConsent>', () => {
  it('shows a non-modal banner with two equal choices until the visitor decides', async () => {
    const user = userEvent.setup();
    const { events, stop } = listen();
    render(
      <>
        <main id="main">Page</main>
        <CookieConsent privacyHref="/privacy" />
      </>,
    );
    const banner = screen.getByRole('region', { name: 'Privacy choices' });
    expect(banner.textContent).toContain('MoveGuard uses no advertising or analytics cookies.');
    expect(screen.getByRole('link', { name: 'Privacy policy' }).getAttribute('href')).toBe('/privacy');
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.querySelector('[inert]')).toBeNull(); // nothing on the page is blocked

    const essential = screen.getByRole('button', { name: 'Essential only' });
    expect(essential.className).toBe(screen.getByRole('button', { name: 'Allow attribution' }).className);
    await user.click(essential);
    stop();

    expect(stored()).toMatchObject({ version: 1, attribution: false });
    expect(events).toHaveLength(1);
    expect(events[0].attribution).toBe(false);
    expect(screen.queryByRole('region', { name: 'Privacy choices' })).toBeNull();
    // Focus does not fall back to <body> when the banner disappears.
    expect(document.activeElement).toBe(document.getElementById('main'));
  });

  it('"Allow attribution" records consent for attribution', async () => {
    const user = userEvent.setup();
    render(<CookieConsent />);
    await user.click(screen.getByRole('button', { name: 'Allow attribution' }));
    expect(stored()).toMatchObject({ version: 1, attribution: true });
    expect(screen.queryByRole('region', { name: 'Privacy choices' })).toBeNull();
  });

  it('stays hidden when a valid choice exists', () => {
    setConsent({ attribution: false });
    render(<CookieConsent />);
    expect(screen.queryByRole('region', { name: 'Privacy choices' })).toBeNull();
  });

  it('Preferences opens a dialog with an always-on Essential category and an Attribution switch', async () => {
    const user = userEvent.setup();
    render(<CookieConsent />);
    await user.click(screen.getByRole('button', { name: 'Preferences' }));
    const dialog = screen.getByRole('dialog', { name: 'Cookie preferences' });
    expect(dialog.getAttribute('aria-modal')).toBe('true');

    const essential = screen.getByRole('switch', { name: 'Essential' }) as HTMLButtonElement;
    expect(essential.getAttribute('aria-checked')).toBe('true');
    expect(essential.disabled).toBe(true);

    const attribution = screen.getByRole('switch', { name: 'Attribution' });
    expect(attribution.getAttribute('aria-checked')).toBe('false');
    expect(document.activeElement).toBe(attribution);
    await user.keyboard(' ');
    expect(attribution.getAttribute('aria-checked')).toBe('true');

    await user.click(screen.getByRole('button', { name: 'Save preferences' }));
    expect(stored()).toMatchObject({ attribution: true });
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(screen.queryByRole('region', { name: 'Privacy choices' })).toBeNull();
  });

  it('openConsentPreferences() reopens the dialog later; Cancel keeps the stored choice', async () => {
    const user = userEvent.setup();
    setConsent({ attribution: true });
    const before = stored();
    render(
      <>
        <button type="button" onClick={openConsentPreferences}>
          Cookie preferences
        </button>
        <CookieConsent />
      </>,
    );
    const footerLink = screen.getByRole('button', { name: 'Cookie preferences' });
    await user.click(footerLink);
    const attribution = screen.getByRole('switch', { name: 'Attribution' });
    expect(attribution.getAttribute('aria-checked')).toBe('true'); // reflects the stored choice
    await user.click(attribution);
    await user.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(stored()).toEqual(before);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.activeElement).toBe(footerLink);

    // Withdrawing consent through the dialog.
    act(() => openConsentPreferences());
    await user.click(screen.getByRole('switch', { name: 'Attribution' }));
    const { events, stop } = listen();
    await user.click(screen.getByRole('button', { name: 'Save preferences' }));
    stop();
    expect(stored()).toMatchObject({ attribution: false });
    expect(events.at(-1)?.attribution).toBe(false);
  });

  it('Escape closes the preferences dialog without saving', async () => {
    const user = userEvent.setup();
    const onChange = vi.fn();
    window.addEventListener(CONSENT_CHANGE_EVENT, onChange);
    render(<CookieConsent />);
    await user.click(screen.getByRole('button', { name: 'Preferences' }));
    await user.keyboard('{Escape}');
    window.removeEventListener(CONSENT_CHANGE_EVENT, onChange);
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
    expect(screen.getByRole('region', { name: 'Privacy choices' })).toBeTruthy();
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Preferences' }));
  });
});
