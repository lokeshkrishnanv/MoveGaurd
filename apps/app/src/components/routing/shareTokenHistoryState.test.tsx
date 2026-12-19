/**
 * Regression test for share-token-persisted-in-history-state (formerly shareTokenHistoryState.poc.test.tsx).
 *
 * A signed-out clinician opens /shared#<token> in cloud mode. Start-up (main.tsx: captureShareLink) moves the token into
 * memory and clears the fragment before the router runs, so the guard's redirect to /sign-in remembers only "/shared":
 * the token never appears in history.state, the address bar or web storage. After signing in, the person comes back
 * to /shared, sees the confirmation and the link is claimed only when they press "Open the passport".
 *
 * Real code: AppRoutes (Guard, decideProtected, decideAuthRoute, SignInPage, ClaimSharedPage) in a BrowserRouter on
 * jsdom's History API, the real createCloudAuthController with a fake Firebase kit, and a fake repository.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { BrowserRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@moveguard/core';
import { ToastProvider } from '@moveguard/ui';
import { AppRoutes } from '../../App';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { captureShareLink } from '../../features/clinician/claimToken';
import { AuthProvider } from '../../services/auth';
import { createCloudAuthController } from '../../services/auth/cloudController';
import type { FirebaseKit } from '../../services/auth/firebase';
import { RepositoryProvider, type Repository } from '../../services/data';

const TOKEN = 'q3J8xZ_k-2mW9vB4nR7tY1uP6sD0fG5hL8cX3aE2iO4';

type FakeUser = { uid: string; email: string; emailVerified: boolean; displayName: null };

/** Firebase Auth stand-in: any password works; the uid is the local part of the email. */
function fakeFirebase(): FirebaseKit {
  let listener: ((u: FakeUser | null) => void) | null = null;
  const auth = { currentUser: null as FakeUser | null, authStateReady: async () => undefined };
  const sdk = {
    onIdTokenChanged: (_a: unknown, cb: (u: FakeUser | null) => void) => {
      listener = cb;
      cb(auth.currentUser);
      return () => undefined;
    },
    signInWithEmailAndPassword: async (_a: unknown, email: string) => {
      auth.currentUser = { uid: email.split('@')[0]!, email, emailVerified: true, displayName: null };
      listener?.(auth.currentUser);
      return { user: auth.currentUser };
    },
    signOut: async () => {
      auth.currentUser = null;
      listener?.(null);
    },
    getIdTokenResult: async () => ({ claims: { role: 'clinician', clinicianVerified: true } }),
    getIdToken: async (u: FakeUser) => `idtoken-${u.uid}`,
  };
  return { auth, sdk } as unknown as FirebaseKit;
}

const clinicianMe = (uid: string): MeResponse => ({
  uid,
  email: `${uid}@clinic.test`,
  emailVerified: true,
  role: 'clinician',
  clinicianVerified: true,
  profile: {
    displayName: uid,
    activityContexts: [],
    experienceLevel: 'new',
    units: 'metric',
    reassessmentIntervalDays: 28,
    consents: { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-12-19T00:00:00.000Z' },
    onboardingCompletedAt: '2026-12-01T00:00:00.000Z',
  },
});

/** Everything the browser keeps about this tab that a later user of the profile could read. */
const browserTraces = () => JSON.stringify({ href: window.location.href, state: window.history.state, session: { ...sessionStorage }, local: { ...localStorage } });

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
  window.scrollTo = () => undefined;
});
afterEach(() => cleanup());

describe('shared passport link opened while signed out (cloud mode)', () => {
  it('keeps the token out of history.state and the address bar, and claims only after confirmation', async () => {
    const firebase = fakeFirebase();
    const claims: { token: string; claimedBy: string | null }[] = [];
    const repository = {
      mode: 'cloud',
      clearCache: () => undefined,
      getMe: async () => {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return clinicianMe((firebase.auth.currentUser as unknown as FakeUser).uid);
      },
      claimShared: vi.fn(async (token: string) => {
        claims.push({ token, claimedBy: (firebase.auth.currentUser as unknown as FakeUser | null)?.uid ?? null });
        return new Promise<{ grantId: string }>(() => undefined); // stay on "Opening the shared passport"
      }),
    } as unknown as Repository;
    const controller = createCloudAuthController({ repository, loadFirebase: async () => firebase });

    window.history.replaceState(null, '', `/shared#${TOKEN}`);
    expect(captureShareLink(window)).toBe(true); // main.tsx, before the router starts
    render(
      <BrowserRouter>
        <RepositoryProvider repository={repository}>
          <AuthProvider controller={controller}>
            <ToastProvider>
              <AppRoutes />
            </ToastProvider>
          </AuthProvider>
        </RepositoryProvider>
      </BrowserRouter>,
    );

    // 1. Signed out: the guard sends the visitor to sign in and remembers only the path.
    await waitFor(() => expect(window.location.pathname).toBe('/sign-in'), { timeout: 10_000 });
    expect(browserTraces()).not.toContain(TOKEN);
    expect((window.history.state as { usr?: { from?: unknown } }).usr?.from).toEqual({ pathname: '/shared', search: '' });

    // 2. Signing in returns to /shared, where the token waits in memory, and nothing is claimed yet.
    fireEvent.change(await screen.findByLabelText('Email', undefined, { timeout: 10_000 }), { target: { value: 'clinician-a@clinic.test' } });
    fireEvent.change(screen.getByLabelText('Password'), { target: { value: 'correct horse battery staple' } });
    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('heading', { name: 'Open this shared Risk Passport?' }, { timeout: 10_000 });
    expect(window.location.pathname).toBe('/shared');
    expect(screen.getByText('clinician-a@clinic.test')).toBeTruthy();
    expect(claims).toHaveLength(0);
    expect(browserTraces()).not.toContain(TOKEN);

    // 3. Only the explicit press claims it.
    fireEvent.click(screen.getByRole('button', { name: 'Open the passport' }));
    await waitFor(() => expect(claims).toEqual([{ token: TOKEN, claimedBy: 'clinician-a' }]));
    expect(await screen.findByText('Opening the shared passport')).toBeTruthy();
    expect(browserTraces()).not.toContain(TOKEN);
  }, 30_000);
});
