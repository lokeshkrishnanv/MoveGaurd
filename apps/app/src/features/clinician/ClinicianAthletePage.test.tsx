/**
 * A shared passport for its verified clinician, with a mocked repository: each shared assessment opens in detail,
 * movement trends are charted only from real values, a routine is assigned only after a confirmation and shown as
 * assigned only once the API returns it (an honest message while the server cannot build routines), and nothing is
 * requested or shown for anyone who is not a verified clinician in cloud mode.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { buildAssignedRoutine, listExercises, type ClinicianNote, type PassportReport, type RoutinePlan } from '@moveguard/core';
import { AuthProvider, type AuthController } from '../../services/auth';
import { ApiError, RepositoryProvider, type Repository } from '../../services/data';
import ClinicianAthletePage from './ClinicianAthletePage';
import { GRANT_ID, authFor, sharedReport } from './testFixtures';

const LIBRARY = listExercises();

function fakeRepo(report: PassportReport | Error = sharedReport(), mode: 'cloud' | 'local' = 'cloud') {
  return {
    mode,
    getClinicianReport: vi.fn(async (_grantId: string) => {
      if (report instanceof Error) throw report;
      return report;
    }),
    listClinicianNotes: vi.fn(async (_grantId: string): Promise<ClinicianNote[]> => []),
    listExercises: vi.fn(async () => LIBRARY),
    assignRoutine: vi.fn(async (_grantId: string, exerciseIds: string[], note?: string): Promise<RoutinePlan> => ({
      ...buildAssignedRoutine(exerciseIds, { note, now: () => new Date('2026-12-19T11:00:00.000Z'), id: 'assigned-1' }),
      assignedByLabel: 'Assigned by your physiotherapist',
    })),
    addClinicianNote: vi.fn(),
  };
}

type FakeRepo = ReturnType<typeof fakeRepo>;

async function renderPage(repo: FakeRepo, auth: AuthController = authFor('verified')) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[`/clinician/athletes/${GRANT_ID}`]}>
        <RepositoryProvider repository={repo as unknown as Repository}>
          <AuthProvider controller={auth}>
            <Routes>
              <Route path="/clinician/athletes/:grantId" element={<ClinicianAthletePage />} />
              <Route path="/clinician/athletes/:grantId/assessments/:assessmentId" element={<h1>Assessment detail page</h1>} />
            </Routes>
          </AuthProvider>
        </RepositoryProvider>
      </MemoryRouter>,
    );
  });
}

async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

afterEach(() => cleanup());

describe('the shared passport', () => {
  it('opens each shared assessment in detail from the report', async () => {
    const repo = fakeRepo();
    await renderPage(repo);
    const table = await screen.findByRole('region', { name: 'Assessments table' });
    const links = within(table).getAllByRole('link');
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      `/clinician/athletes/${GRANT_ID}/assessments/a2`,
      `/clinician/athletes/${GRANT_ID}/assessments/a1`,
      `/clinician/athletes/${GRANT_ID}/assessments/j1`,
    ]);
    expect(links[0]!.textContent).toMatch(/^Squat, .+, open details$/);
    await click(links[0]!);
    expect(screen.getByRole('heading', { name: 'Assessment detail page' })).toBeTruthy();
  });

  it('charts the squat score from two shared results and says when there is not enough data', async () => {
    await renderPage(fakeRepo());
    const trends = await screen.findByRole('region', { name: 'Movement trends' });
    expect(within(trends).getByRole('img', { name: /Squat movement screening score/ })).toBeTruthy();
    // One jump landing only: no chart, a plain explanation instead.
    expect(within(trends).getByText(/One scored jump landing assessment is shared\./)).toBeTruthy();
    expect(within(trends).queryByRole('img', { name: /Jump landing movement screening score/ })).toBeNull();
    // Measurement over time: the knee-in angle on both sides, from the two squats.
    expect(within(trends).getByRole('img', { name: /Squat: Knee-in angle/ })).toBeTruthy();
  });

  it('has nothing to chart for a share without assessments', async () => {
    await renderPage(fakeRepo(sharedReport({ assessments: [] })));
    const trends = await screen.findByRole('region', { name: 'Movement trends' });
    expect(within(trends).getByText(/No assessments are shared, so there is nothing to chart\./)).toBeTruthy();
    expect(within(trends).queryByRole('img')).toBeNull();
  });

  it('labels reviews for the clinician, not as "your" reviewer', async () => {
    const report = sharedReport({
      reviews: [
        {
          id: 'r1',
          assessmentId: 'a1',
          createdAt: '2026-12-19T10:00:00.000Z',
          decision: 'agree',
          rationale: 'Looks controlled.',
          reviewerLabel: 'Your physiotherapist',
        },
      ],
    });
    await renderPage(fakeRepo(report));
    const reviews = await screen.findByRole('region', { name: 'Clinician reviews' });
    expect(within(reviews).getByText(/^Physiotherapist, /)).toBeTruthy();
    expect(within(reviews).queryByText(/Your physiotherapist/)).toBeNull();
  });

  it('explains when the athlete revoked access, without a retry', async () => {
    await renderPage(fakeRepo(new ApiError(410, 'gone', 'This link has expired or was revoked.')));
    expect(await screen.findByText('The athlete revoked this link, or it expired. Their data is no longer available to you.')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
  });
});

describe('who can see it', () => {
  it.each([
    ['an unverified clinician', authFor('unverified'), 'cloud'],
    ['device-only mode', authFor('local'), 'local'],
  ] as const)('shows nothing and asks for nothing for %s', async (_name, auth, mode) => {
    const repo = fakeRepo(sharedReport(), mode);
    await renderPage(repo, auth);
    expect(screen.getByText('Clinician access requires manual verification. No athlete data is shown.')).toBeTruthy();
    expect(repo.getClinicianReport).not.toHaveBeenCalled();
    expect(repo.listExercises).not.toHaveBeenCalled();
    expect(screen.queryByRole('heading', { name: 'Assign a routine' })).toBeNull();
    expect(screen.queryByRole('heading', { name: 'Movement trends' })).toBeNull();
  });
});

describe('assigning a routine', () => {
  async function chooseTwo() {
    const section = await screen.findByRole('region', { name: 'Assign a routine' });
    const form = within(section).getByRole('form', { name: 'Assign a routine' });
    await click(within(form).getByRole('checkbox', { name: LIBRARY[1]!.name }));
    await click(within(form).getByRole('checkbox', { name: LIBRARY[0]!.name }));
    return { section, form };
  }

  it('asks for at least one exercise before anything else', async () => {
    const repo = fakeRepo();
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Assign a routine' });
    expect(within(section).getByText('These exercises have not yet been reviewed by a qualified physiotherapist.')).toBeTruthy();
    await click(within(section).getByRole('button', { name: 'Review and assign' }));
    expect(within(section).getByText('Choose at least one exercise.')).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(repo.assignRoutine).not.toHaveBeenCalled();
  });

  it('says it replaces the current routine, sends the chosen order and shows it only once the API returns it', async () => {
    const repo = fakeRepo();
    await renderPage(repo);
    const { section, form } = await chooseTwo();
    expect(within(form).getByText(/^2 of 8 chosen/)).toBeTruthy();
    // Chosen order, then moved: the first library exercise goes first.
    await click(within(form).getByRole('button', { name: `Move ${LIBRARY[0]!.name} earlier` }));
    fireEvent.change(within(form).getByLabelText(/Note for the athlete/), { target: { value: '  Every other day.  ' } });
    await click(within(form).getByRole('button', { name: 'Review and assign' }));

    const dialog = screen.getByRole('dialog', { name: 'Assign this routine?' });
    expect(within(dialog).getByText(/replaces the athlete's current routine straight away/)).toBeTruthy();
    expect(within(dialog).getAllByRole('listitem').map((li) => li.textContent)).toEqual([LIBRARY[0]!.name, LIBRARY[1]!.name]);
    expect(repo.assignRoutine).not.toHaveBeenCalled();

    await click(within(dialog).getByRole('button', { name: 'Assign routine' }));
    expect(repo.assignRoutine).toHaveBeenCalledWith(GRANT_ID, [LIBRARY[0]!.id, LIBRARY[1]!.id], '  Every other day.  ');
    expect(screen.queryByRole('dialog')).toBeNull();
    const done = within(section).getByRole('group', { name: 'Routine assigned' });
    expect(within(done).getByText(/It is now the athlete’s current routine: 2 exercises/)).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Routine assigned');
  });

  it('says honestly that the server cannot build routines yet, and shows nothing as assigned', async () => {
    const repo = fakeRepo();
    repo.assignRoutine.mockRejectedValueOnce(new ApiError(503, 'not_configured', 'Routine planning is not available on this server yet.'));
    await renderPage(repo);
    const { section, form } = await chooseTwo();
    await click(within(form).getByRole('button', { name: 'Review and assign' }));
    const dialog = screen.getByRole('dialog', { name: 'Assign this routine?' });
    await click(within(dialog).getByRole('button', { name: 'Assign routine' }));
    expect(
      await within(dialog).findByText("MoveGuard's server cannot build routines yet, so nothing was assigned. The athlete's current routine is unchanged."),
    ).toBeTruthy();
    expect(within(section).queryByRole('group', { name: 'Routine assigned' })).toBeNull();
    // The choice is kept, so it can be sent again later.
    expect(within(form).getByText(/^2 of 8 chosen/)).toBeTruthy();
  });

  it('explains when the library cannot be loaded and retries', async () => {
    const repo = fakeRepo();
    repo.listExercises.mockRejectedValueOnce(new ApiError(503, 'service_unavailable', 'The MoveGuard service is temporarily unavailable. Please try again shortly.'));
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Assign a routine' });
    expect(await within(section).findByRole('heading', { name: 'The exercise library could not load' })).toBeTruthy();
    await click(within(section).getByRole('button', { name: 'Try again' }));
    expect(await within(section).findByRole('form', { name: 'Assign a routine' })).toBeTruthy();
  });
});
