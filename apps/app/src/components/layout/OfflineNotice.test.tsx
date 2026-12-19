/** p16-offline: the offline pill says what really works without a connection, in every layout that shows it. */
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { AuthProvider, createSnapshotStore, type AuthController } from '../../services/auth';
import AuthLayout from './AuthLayout';
import FocusLayout from './FocusLayout';
import MinimalLayout from './MinimalLayout';
import { LOCAL_OFFLINE_MESSAGE } from './OfflineNotice';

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
afterEach(() => {
  cleanup();
  setOnline(true);
});

describe('offline notice', () => {
  it.each([
    ['focus', <FocusLayout key="f" />],
    ['minimal', <MinimalLayout key="m" />],
    ['auth', <AuthLayout key="a" />],
  ])('appears in the %s layout with an honest message', (_name, layout) => {
    setOnline(false);
    render(
      <MemoryRouter>
        <AuthProvider controller={controller('local')}>{layout}</AuthProvider>
      </MemoryRouter>,
    );
    expect(screen.getByText(LOCAL_OFFLINE_MESSAGE)).toBeTruthy();
  });

  it('never claims everything keeps working', () => {
    expect(LOCAL_OFFLINE_MESSAGE).not.toMatch(/everything/i);
    expect(LOCAL_OFFLINE_MESSAGE).toMatch(/AI coach need a connection/);
  });
});
