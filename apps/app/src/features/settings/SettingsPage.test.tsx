/** Settings page behaviour with fake auth and repository doubles (cloud account deletion, experience level). */
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { MeResponse, UserProfile } from '@moveguard/core';
import { ToastProvider } from '@moveguard/ui';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { AuthError, AuthProvider, createSnapshotStore, type AuthController } from '../../services/auth';
import { RepositoryProvider, type Repository } from '../../services/data';
import { LOCAL_CAPABILITIES } from '../../services/data/local/LocalRepository';
import SettingsPage from './SettingsPage';

vi.mock('./AudioSettingsPanel', () => ({ default: () => null }));
vi.mock('../../services/audio', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../services/audio')>()),
  getVoicePack: async () => null,
}));
vi.mock('../../services/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../services/ai')>();
  return { ...actual, getAiService: () => ({ getStatus: async () => actual.UNREACHABLE_STATUS }) };
});

const PROFILE: UserProfile = {
  displayName: 'Sam',
  activityContexts: ['running'],
  experienceLevel: 'new',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-12-19T09:00:00.000Z' },
  onboardingCompletedAt: '2026-12-19T09:00:00.000Z',
};

function cloudAccount(reauthenticate: AuthController['reauthenticate'] = async () => undefined): AuthController {
  const me: MeResponse = { uid: 'u1', email: 'sam@example.test', emailVerified: true, role: 'athlete', clinicianVerified: false, profile: PROFILE };
  const store = createSnapshotStore({
    status: 'signed_in',
    me,
    user: { uid: 'u1', email: me.email, displayName: 'Sam', emailVerified: true, isLocal: false, role: 'athlete', clinicianVerified: false },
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
    reauthenticate,
    getIdToken: async () => 'token',
    sendVerificationEmail: noop,
  };
}

function renderCloudSettings(reauthenticate: AuthController['reauthenticate']) {
  const repository = {
    mode: 'cloud',
    getCapabilities: async () => LOCAL_CAPABILITIES,
    deleteAllData: vi.fn(async () => undefined),
  } as unknown as Repository;
  render(
    <MemoryRouter>
      <RepositoryProvider repository={repository}>
        <AuthProvider controller={cloudAccount(reauthenticate)}>
          <ToastProvider>
            <SettingsPage />
          </ToastProvider>
        </AuthProvider>
      </RepositoryProvider>
    </MemoryRouter>,
  );
  return repository;
}

async function confirmDeletion(password: string) {
  fireEvent.click(screen.getByRole('button', { name: 'Delete all my data' }));
  const dialog = await screen.findByRole('alertdialog', { name: 'Delete all your MoveGuard data?' });
  fireEvent.change(within(dialog).getByLabelText('Your password'), { target: { value: password } });
  fireEvent.change(within(dialog).getByLabelText(/to confirm/), { target: { value: 'DELETE' } });
  fireEvent.click(within(dialog).getByRole('button', { name: 'Delete everything' }));
  return dialog;
}

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
});
afterEach(() => cleanup());

describe('deleting a cloud account', () => {
  it('asks for the password instead of showing the generic failure when it is empty', async () => {
    const reauthenticate = vi.fn(async () => undefined);
    const repository = renderCloudSettings(reauthenticate);
    const dialog = await confirmDeletion('');
    expect(await within(dialog).findByRole('alert')).toHaveProperty('textContent', 'Enter your password to confirm.');
    expect(reauthenticate).not.toHaveBeenCalled();
    expect(repository.deleteAllData).not.toHaveBeenCalled();
  });

  it('shows the sign-in service message for a wrong password and deletes nothing', async () => {
    const reauthenticate = vi.fn(async () => {
      throw new AuthError('invalid_credentials', 'That password is not right. Try again.');
    });
    const repository = renderCloudSettings(reauthenticate);
    const dialog = await confirmDeletion('not-my-password');
    await waitFor(() => expect(within(dialog).getByRole('alert').textContent).toBe('That password is not right. Try again.'));
    expect(reauthenticate).toHaveBeenCalledWith('not-my-password');
    expect(repository.deleteAllData).not.toHaveBeenCalled();
  });
});

describe('changing the experience level', () => {
  function renderWithRoutine() {
    const current = { id: 'r1', source: 'planner', sourceAssessmentId: 'a1' };
    const repository = {
      mode: 'cloud',
      getCapabilities: async () => LOCAL_CAPABILITIES,
      saveProfile: vi.fn(async (p: UserProfile) => p),
      getCurrentRoutine: vi.fn(async () => current),
      planRoutine: vi.fn(async () => ({ ...current, id: 'r2' })),
    } as unknown as Repository;
    render(
      <MemoryRouter>
        <RepositoryProvider repository={repository}>
          <AuthProvider controller={cloudAccount()}>
            <ToastProvider>
              <SettingsPage />
            </ToastProvider>
          </AuthProvider>
        </RepositoryProvider>
      </MemoryRouter>,
    );
    return repository;
  }

  it('plans the current routine again and says so', async () => {
    const repository = renderWithRoutine();
    fireEvent.click(screen.getByRole('radio', { name: /Train regularly/ }));
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await screen.findByText('Your current routine was updated for your new experience level.');
    expect(repository.saveProfile).toHaveBeenCalledWith(expect.objectContaining({ experienceLevel: 'regular' }));
    expect(repository.planRoutine).toHaveBeenCalledWith('a1');
  });

  it('does not touch the routine when the level stays the same', async () => {
    const repository = renderWithRoutine();
    fireEvent.click(screen.getByRole('button', { name: 'Save profile' }));
    await screen.findByText('Profile saved');
    expect(repository.planRoutine).not.toHaveBeenCalled();
  });
});
