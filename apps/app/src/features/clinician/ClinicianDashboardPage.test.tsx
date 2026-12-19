/**
 * The clinician's list of shared athletes: only a verified clinician in cloud mode sees it, and nobody else causes a
 * request (device-only mode has no clinician area at all).
 */
import { act, cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClinicianAthlete } from '@moveguard/core';
import { AuthProvider, type AuthController } from '../../services/auth';
import { RepositoryProvider, type Repository } from '../../services/data';
import ClinicianDashboardPage from './ClinicianDashboardPage';
import { GRANT_ID, authFor } from './testFixtures';

const ATHLETE: ClinicianAthlete = {
  grantId: GRANT_ID,
  athleteLabel: 'Sam Runner',
  sharedAt: '2026-12-10T10:00:00.000Z',
  expiresAt: '2026-12-24T10:00:00.000Z',
  status: 'active',
  latest: null,
  assessmentCount: 2,
};

function fakeRepo(mode: 'cloud' | 'local' = 'cloud') {
  return { mode, listClinicianAthletes: vi.fn(async () => [ATHLETE]) };
}

async function renderPage(repo: ReturnType<typeof fakeRepo>, auth: AuthController) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/clinician']}>
        <RepositoryProvider repository={repo as unknown as Repository}>
          <AuthProvider controller={auth}>
            <ClinicianDashboardPage />
          </AuthProvider>
        </RepositoryProvider>
      </MemoryRouter>,
    );
  });
}

afterEach(() => cleanup());

describe('shared athletes', () => {
  it('lists the athletes who shared with a verified clinician', async () => {
    const repo = fakeRepo();
    await renderPage(repo, authFor('verified'));
    const link = await screen.findByRole('link', { name: 'Sam Runner' });
    expect(link.getAttribute('href')).toBe(`/clinician/athletes/${GRANT_ID}`);
    expect(repo.listClinicianAthletes).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['an unverified clinician', authFor('unverified'), 'cloud'],
    ['an athlete', authFor('athlete'), 'cloud'],
    ['device-only mode', authFor('local'), 'local'],
  ] as const)('shows no athlete data and asks for none for %s', async (_name, auth, mode) => {
    const repo = fakeRepo(mode);
    await renderPage(repo, auth);
    expect(screen.getByText('Clinician access requires manual verification. No athlete data is shown.')).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
    expect(repo.listClinicianAthletes).not.toHaveBeenCalled();
  });
});
