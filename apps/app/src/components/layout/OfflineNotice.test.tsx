/**
 * p16-offline: the offline pill says what really works without a connection, in every layout that shows it: every
 * page once the service worker has stored the app on this device, only the pages already opened before that.
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AuthProvider, createSnapshotStore, type AuthController } from '../../services/auth';
import AuthLayout from './AuthLayout';
import FocusLayout from './FocusLayout';
import MinimalLayout from './MinimalLayout';
import { LOCAL_OFFLINE_MESSAGE, LOCAL_OFFLINE_READY_MESSAGE, OfflineNotice } from './OfflineNotice';

function controller(mode: 'local' | 'cloud'): AuthController {
  const store = createSnapshotStore({ status: 'signed_in', me: null, user: null, meError: null, initError: null, consent: null });
  const noop = async () => undefined;
  return {
    mode,
    getSnapshot: store.get,
    subscribe: store.subscribe,
    start: () => () => undefined,
    refreshMe: noop,
    applyProfile: () => undefined,
    signIn: noop,
    signUp: noop,
    startLocalProfile: noop,
    signOut: noop,
    sendPasswordReset: noop,
    reauthenticate: noop,
    getIdToken: async () => null,
    sendVerificationEmail: noop,
  };
}

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  act(() => {
    window.dispatchEvent(new Event(online ? 'online' : 'offline'));
  });
}

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
});
/** A page controlled by the MoveGuard service worker (the app is stored on this device). */
function controlledByServiceWorker() {
  Object.defineProperty(navigator, 'serviceWorker', {
    configurable: true,
    value: Object.assign(new EventTarget(), { controller: new EventTarget() }),
  });
}

afterEach(() => {
  cleanup();
  setOnline(true);
  delete (navigator as { serviceWorker?: unknown }).serviceWorker;
});

function renderOffline(element: ReactElement, mode: 'local' | 'cloud' = 'local') {
  setOnline(false);
  render(
    <MemoryRouter>
      <AuthProvider controller={controller(mode)}>{element}</AuthProvider>
    </MemoryRouter>,
  );
}

describe('offline notice', () => {
  it.each([
    ['focus', <FocusLayout key="f" />],
    ['minimal', <MinimalLayout key="m" />],
    ['auth', <AuthLayout key="a" />],
  ])('appears in the %s layout with an honest message', (_name, layout) => {
    renderOffline(layout);
    expect(screen.getByText(LOCAL_OFFLINE_MESSAGE)).toBeTruthy();
  });

  it('says every page works once the app is stored on this device', () => {
    controlledByServiceWorker();
    renderOffline(<OfflineNotice />);
    expect(screen.getByText(LOCAL_OFFLINE_READY_MESSAGE)).toBeTruthy();
    expect(screen.queryByText(LOCAL_OFFLINE_MESSAGE)).toBeNull();
  });

  it('keeps the general message in cloud mode, whose pages need the server', () => {
    controlledByServiceWorker();
    renderOffline(<OfflineNotice />, 'cloud');
    expect(screen.getByText(/Some features are unavailable until your connection returns/)).toBeTruthy();
  });

  it('never claims everything keeps working, and names what needs a connection', () => {
    for (const message of [LOCAL_OFFLINE_MESSAGE, LOCAL_OFFLINE_READY_MESSAGE]) {
      expect(message).not.toMatch(/everything/i);
      expect(message).toMatch(/AI coach and Listen need a connection\.$/);
      expect(message).not.toMatch(/\u2014/); // no em dashes in UI copy
    }
    expect(LOCAL_OFFLINE_MESSAGE).toMatch(/pages you have already opened still work\. Other pages/);
    expect(LOCAL_OFFLINE_READY_MESSAGE).toMatch(/assessments once you have started one on this device while online/);
  });
});
