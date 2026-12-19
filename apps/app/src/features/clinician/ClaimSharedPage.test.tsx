/**
 * Regression tests for share-claim-without-confirmation (formerly claimWithoutConfirmation.poc.test.tsx): opening a
 * share link never claims it by itself. A verified clinician first sees which account it will open in and the end of
 * the link, and the permanent "first claim wins" request is sent only after pressing "Open the passport".
 */
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MeResponse } from '@moveguard/core';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { AuthProvider, createSnapshotStore, type AuthController } from '../../services/auth';
import { RepositoryProvider, type Repository } from '../../services/data';
import ClaimSharedPage from './ClaimSharedPage';

const TOKEN = 'Zp0Q4n1mXc7yT2bV9kLw3sR8eJ5uH6gA0dF1iK4oP7a'; // 43-char base64url, as minted by the API

function clinician(verified: boolean): AuthController {
  const me: MeResponse = {
    uid: 'clinician-1',
    email: 'physio@clinic.test',
    emailVerified: true,
    role: 'clinician',
    clinicianVerified: verified,
    profile: {
      displayName: 'Physio',
      activityContexts: [],
      experienceLevel: 'new',
      units: 'metric',
      reassessmentIntervalDays: 28,
      consents: { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-12-19T00:00:00.000Z' },
      onboardingCompletedAt: '2026-12-01T00:00:00.000Z',
    },
  };
  const store = createSnapshotStore({
    status: 'signed_in',
    me,
    user: { uid: me.uid, email: me.email, displayName: 'Physio', emailVerified: true, isLocal: false, role: 'clinician', clinicianVerified: verified },
    meError: null,
    initError: null,
    consent: null,
  });
  const noop = async () => undefined;
  return {
    mode: 'cloud',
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
    getIdToken: async () => 'id-token-of-clinician-1',
    sendVerificationEmail: noop,
  };
}

async function openLink(verified = true) {
  const claimShared = vi.fn(async (_token: string) => ({ grantId: 'grant-1' }));
  const repository = { mode: 'cloud', claimShared } as unknown as Repository;
  // The clinician followed a link (or was sent by another site) to https://<app>/shared#<token>.
  window.history.replaceState(null, '', `/shared#${TOKEN}`);
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/shared']}>
        <RepositoryProvider repository={repository}>
          <AuthProvider controller={clinician(verified)}>
            <Routes>
              <Route path="/shared" element={<ClaimSharedPage />} />
              <Route path="/clinician" element={<h1>Your shared athletes</h1>} />
              <Route path="/clinician/athletes/:grantId" element={<h1>Athlete report</h1>} />
            </Routes>
          </AuthProvider>
        </RepositoryProvider>
      </MemoryRouter>,
    );
  });
  return claimShared;
}

afterEach(() => cleanup());

describe('opening a shared passport link', () => {
  it('asks a verified clinician first and claims only after "Open the passport"', async () => {
    const claimShared = await openLink();
    expect(window.location.hash).toBe(''); // the token left the address bar straight away

    expect(screen.getByRole('heading', { name: 'Open this shared Risk Passport?' })).toBeTruthy();
    expect(screen.getByText('physio@clinic.test')).toBeTruthy();
    expect(screen.getByText(TOKEN.slice(-6))).toBeTruthy();
    expect(claimShared).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Open the passport' }));
    await screen.findByRole('heading', { name: 'Athlete report' });
    expect(claimShared).toHaveBeenCalledTimes(1);
    expect(claimShared).toHaveBeenCalledWith(TOKEN);
  });

  it('claims nothing when the clinician declines', async () => {
    const claimShared = await openLink();
    fireEvent.click(screen.getByRole('link', { name: 'Decline' }));
    await screen.findByRole('heading', { name: 'Your shared athletes' });
    await waitFor(() => expect(claimShared).not.toHaveBeenCalled());
  });

  it('never offers or sends a claim for an unverified clinician', async () => {
    const claimShared = await openLink(false);
    expect(screen.getByRole('heading', { name: 'Clinician access needs verification' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Open the passport' })).toBeNull();
    expect(claimShared).not.toHaveBeenCalled();
  });
});
