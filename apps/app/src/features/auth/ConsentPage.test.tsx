/**
 * Re-acceptance after a material Privacy Policy change, in device-only mode (the deployed mode): a profile that
 * accepted the 2026-12-14 policy is sent to /consent from any app page, accepting records the current versions on
 * this device, and the person continues to the page they were opening. Settings stays open without accepting.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserProfile } from '@moveguard/core';
import { ToastProvider } from '@moveguard/ui';
import { AppRoutes } from '../../App';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { AuthProvider } from '../../services/auth';
import { createLocalAuthController } from '../../services/auth/localController';
import { RepositoryProvider } from '../../services/data';
import { LocalRepository } from '../../services/data/local/LocalRepository';

vi.mock('../settings/AudioSettingsPanel', () => ({ default: () => null }));

const OLD_PROFILE: UserProfile = {
  displayName: 'Sam',
  activityContexts: [],
  experienceLevel: 'new',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: TERMS_VERSION, privacyVersion: '2026-12-14', acceptedAt: '2026-12-15T10:00:00.000Z' },
  onboardingCompletedAt: '2026-12-15T10:00:00.000Z',
};

function Where() {
  return <output data-testid="where">{useLocation().pathname}</output>;
}

async function renderAt(path: string) {
  const repository = new LocalRepository();
  await repository.setSignedIn(true);
  await repository.saveProfile(OLD_PROFILE);
  render(
    <MemoryRouter initialEntries={[path]}>
      <RepositoryProvider repository={repository}>
        <AuthProvider controller={createLocalAuthController({ repository })}>
          <ToastProvider>
            <AppRoutes />
            <Where />
          </ToastProvider>
        </AuthProvider>
      </RepositoryProvider>
    </MemoryRouter>,
  );
  return repository;
}

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
  window.scrollTo = () => undefined;
});
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => cleanup());

describe('updated Privacy Policy (device-only mode)', () => {
  it('asks once, records the new versions on this device and continues to the page being opened', async () => {
    const repository = await renderAt('/progress');
    await screen.findByRole('heading', { name: 'Please review what changed.' }, { timeout: 10_000 });
    expect(screen.getByTestId('where').textContent).toBe('/consent');
    expect(screen.getByText(/Google Gemini/)).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Accept and continue' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/progress'), { timeout: 10_000 });

    const { profile } = await repository.peek();
    expect(profile?.consents).toMatchObject({ termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION });
    expect(Date.parse(profile!.consents.acceptedAt)).toBeGreaterThan(Date.parse('2026-12-18T00:00:00Z'));
  }, 20_000);

  it('keeps Settings open so the person can download or delete their data first', async () => {
    await renderAt('/consent');
    fireEvent.click(await screen.findByRole('link', { name: 'Review my data in Settings' }, { timeout: 10_000 }));
    await screen.findByRole('heading', { name: 'Settings', level: 1 }, { timeout: 10_000 });
    expect(screen.getByTestId('where').textContent).toBe('/settings');
    expect(screen.getByRole('button', { name: 'Delete all my data' })).toBeTruthy();
  }, 20_000);
});
