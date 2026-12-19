/**
 * A shared assessment for its verified clinician, with a mocked repository: the result in detail, the replay and the
 * pain answer only when shared, the review (validated before sending, shown as saved only once the API answers),
 * plain-language errors, and nothing at all for anyone who is not a verified clinician in cloud mode.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { ClinicianAssessment, ClinicianReview } from '@moveguard/core';
import { AuthProvider, type AuthController } from '../../services/auth';
import { ApiError, RepositoryProvider, type Repository } from '../../services/data';
import ClinicianAssessmentPage from './ClinicianAssessmentPage';
import { GRANT_ID, authFor, review, sharedAssessment } from './testFixtures';

type ReviewInput = { decision: 'agree' | 'override'; overrideCategory?: 'low' | 'moderate' | 'elevated'; rationale: string };

function fakeRepo(assessment: ClinicianAssessment | Error = sharedAssessment(), mode: 'cloud' | 'local' = 'cloud') {
  return {
    mode,
    getClinicianAssessment: vi.fn(async (_grantId: string, _assessmentId: string) => {
      if (assessment instanceof Error) throw assessment;
      return assessment;
    }),
    reviewAssessment: vi.fn(
      async (_grantId: string, assessmentId: string, input: ReviewInput): Promise<ClinicianReview> =>
        review({ assessmentId, createdAt: '2026-12-19T11:00:00.000Z', ...input }),
    ),
  };
}

type FakeRepo = ReturnType<typeof fakeRepo>;

async function renderPage(repo: FakeRepo, auth: AuthController = authFor('verified')) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={[`/clinician/athletes/${GRANT_ID}/assessments/a1`]}>
        <RepositoryProvider repository={repo as unknown as Repository}>
          <AuthProvider controller={auth}>
            <Routes>
              <Route path="/clinician/athletes/:grantId/assessments/:assessmentId" element={<ClinicianAssessmentPage />} />
              <Route path="/clinician/athletes/:grantId" element={<h1>Athlete passport page</h1>} />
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

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

afterEach(() => cleanup());

describe('a shared assessment in detail', () => {
  it('shows the result, patterns, measurements and tracking for the shared assessment', async () => {
    const repo = fakeRepo();
    await renderPage(repo);
    expect(repo.getClinicianAssessment).toHaveBeenCalledWith(GRANT_ID, 'a1');
    expect(await screen.findByRole('heading', { level: 1, name: /^Squat, / })).toBeTruthy();
    expect(screen.getByText(/^Front view\. Recorded /)).toBeTruthy();

    const result = screen.getByRole('region', { name: 'Result' });
    expect(within(result).getByText(/It is not an injury probability and not a diagnosis\./)).toBeTruthy();
    expect(within(result).getByText('Development heuristic, not clinically validated.')).toBeTruthy();
    expect(within(result).getByText('Whole body tracked in 96% of the recording.')).toBeTruthy();

    const patterns = screen.getByRole('region', { name: 'Movement patterns' });
    expect(within(patterns).getByRole('heading', { name: 'Knee moving inward' })).toBeTruthy();
    expect(within(patterns).getByText(/^Left side\./)).toBeTruthy();

    const measures = screen.getByRole('region', { name: 'Measurements' });
    expect(within(measures).getAllByText('Stood out').length).toBeGreaterThan(0);
    expect(within(measures).getByText('Not measured: the body was not tracked clearly enough')).toBeTruthy();

    // What the athlete was told is shown as theirs.
    const told = screen.getByRole('region', { name: 'What the athlete was told' });
    expect(within(told).getByText(/scored 46 out of 100/)).toBeTruthy();
    // Nothing about the replay or pain beyond saying it was not shared.
    expect(screen.getByText('The athlete did not share the movement replay with this link.')).toBeTruthy();
    expect(screen.getByText('The athlete did not share their answer about pain with this link.')).toBeTruthy();
    expect(screen.queryByRole('slider', { name: 'Replay position' })).toBeNull();
  });

  it('shows the replay and the pain answer when the share includes them', async () => {
    const frame = Array.from({ length: 132 }, (_, i) => (i % 4 === 3 ? 0.9 : 0.5));
    const repo = fakeRepo(
      sharedAssessment({
        painReported: true,
        replay: { fps: 15, t: [0, 66.7, 133.3], landmarks: [frame, frame, frame], keyFrames: [], video: { width: 1280, height: 720, mirrored: true } },
      }),
    );
    await renderPage(repo);
    await screen.findByRole('heading', { level: 1, name: /^Squat, / });
    expect(screen.getByText(/^Yes\. Before this assessment, the athlete said they had pain/)).toBeTruthy();
    const replay = screen.getByRole('region', { name: 'Movement replay' });
    expect(within(replay).getByText(/tracked skeleton, never video/)).toBeTruthy();
    expect(within(replay).queryByText(/did not share the movement replay/)).toBeNull();
  });

  it('explains when access ended and offers no retry', async () => {
    const repo = fakeRepo(new ApiError(410, 'gone', 'This link has expired or was revoked.'));
    await renderPage(repo);
    expect(await screen.findByText(/revoked this link, or it expired/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Shared athletes' })).toBeTruthy();
  });

  it('offers a retry after a connection problem', async () => {
    const repo = fakeRepo(new ApiError(503, 'service_unavailable', 'The MoveGuard service is temporarily unavailable. Please try again shortly.'));
    await renderPage(repo);
    await click(await screen.findByRole('button', { name: 'Try again' }));
    expect(repo.getClinicianAssessment).toHaveBeenCalledTimes(2);
  });
});

describe('who can see it', () => {
  it.each([
    ['an unverified clinician', authFor('unverified'), 'cloud'],
    ['an athlete', authFor('athlete'), 'cloud'],
    ['device-only mode', authFor('local'), 'local'],
  ] as const)('shows nothing and asks for nothing for %s', async (_name, auth, mode) => {
    const repo = fakeRepo(sharedAssessment(), mode);
    await renderPage(repo, auth);
    expect(screen.getByText('Clinician access requires manual verification. No athlete data is shown.')).toBeTruthy();
    expect(repo.getClinicianAssessment).not.toHaveBeenCalled();
    expect(screen.queryByRole('region', { name: 'Your review' })).toBeNull();
  });
});

describe('reviewing the result', () => {
  it('checks the form before sending and needs a category for an override', async () => {
    const repo = fakeRepo();
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Your review' });
    await click(within(section).getByRole('button', { name: 'Save review' }));
    expect(within(section).getByText('Choose whether you agree with the result or change its category.')).toBeTruthy();
    expect(within(section).getByText('Write a short reason. The athlete sees it with the review.')).toBeTruthy();

    await click(within(section).getByRole('radio', { name: /Change the category/ }));
    const category = within(section).getByLabelText('New category') as HTMLSelectElement;
    // The current category (Moderate) is not offered as a change.
    expect(Array.from(category.options).map((o) => o.textContent)).toEqual(['Choose a category', 'Low', 'Elevated']);
    fireEvent.change(within(section).getByLabelText('Reason'), { target: { value: 'Knee drift was mild on the replay.' } });
    await click(within(section).getByRole('button', { name: 'Save review' }));
    expect(within(section).getByText('Choose the category you would give this result.')).toBeTruthy();
    expect(repo.reviewAssessment).not.toHaveBeenCalled();
  });

  it('saves an override only when the API confirms it, and shows it with the reviewer label', async () => {
    const repo = fakeRepo();
    const pending = deferred<ClinicianReview>();
    repo.reviewAssessment.mockReturnValueOnce(pending.promise);
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Your review' });
    await click(within(section).getByRole('radio', { name: /Change the category/ }));
    fireEvent.change(within(section).getByLabelText('New category'), { target: { value: 'low' } });
    fireEvent.change(within(section).getByLabelText('Reason'), { target: { value: '  Knee drift was mild on the replay.  ' } });
    await click(within(section).getByRole('button', { name: 'Save review' }));

    expect(repo.reviewAssessment).toHaveBeenCalledWith(GRANT_ID, 'a1', {
      decision: 'override',
      overrideCategory: 'low',
      rationale: 'Knee drift was mild on the replay.',
    });
    expect(within(section).getByRole('button', { name: 'Saving review' })).toBeTruthy();
    expect(within(section).queryByText('You changed the category to Low.')).toBeNull(); // not before the API answers

    await act(async () =>
      pending.resolve(review({ decision: 'override', overrideCategory: 'low', rationale: 'Knee drift was mild on the replay.', reviewerLabel: 'Your physiotherapist' })),
    );
    expect(within(section).getByRole('heading', { name: 'You changed the category to Low.' })).toBeTruthy();
    expect(within(section).getByText(/The athlete sees it labelled “Your physiotherapist”/)).toBeTruthy();
    expect(within(section).getByText('Knee drift was mild on the replay.')).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('You changed the category to Low.');
  });

  it('keeps the form and explains when saving fails', async () => {
    const repo = fakeRepo();
    repo.reviewAssessment.mockRejectedValueOnce(
      new ApiError(422, 'validation_error', 'Some fields are missing or invalid.', undefined, undefined, [{ path: 'rationale', issue: 'Must be plain text.' }]),
    );
    repo.reviewAssessment.mockRejectedValueOnce(new ApiError(410, 'gone', 'This link has expired or was revoked.'));
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Your review' });
    await click(within(section).getByRole('radio', { name: /Agree with the result/ }));
    fireEvent.change(within(section).getByLabelText('Reason'), { target: { value: 'Looks controlled.' } });
    await click(within(section).getByRole('button', { name: 'Save review' }));
    expect(within(section).getByRole('alert').textContent).toBe('The review was not saved. The server said: Must be plain text.');

    await click(within(section).getByRole('button', { name: 'Save review' }));
    expect(within(section).getByRole('alert').textContent).toMatch(/revoked this link, or it expired.*The review was not saved\./);
    expect(within(section).getByLabelText('Reason')).toBeTruthy(); // the form is still there
  });

  it('shows the clinician’s earlier review and lets them change it', async () => {
    const repo = fakeRepo(sharedAssessment({ review: review() }));
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Your review' });
    expect(within(section).getByRole('heading', { name: 'You agreed with this result.' })).toBeTruthy();
    expect(within(section).queryByRole('button', { name: 'Save review' })).toBeNull();

    await click(within(section).getByRole('button', { name: 'Change your review' }));
    expect((within(section).getByLabelText('Reason') as HTMLTextAreaElement).value).toBe('Knee control looked fine on the replay.');
    expect(within(section).getByRole('radio', { name: /Agree with the result/ }).getAttribute('aria-checked')).toBe('true');
    await click(within(section).getByRole('button', { name: 'Cancel' }));
    expect(within(section).getByRole('heading', { name: 'You agreed with this result.' })).toBeTruthy();
  });

  it('offers no review for a recording without a score', async () => {
    const base = sharedAssessment();
    const repo = fakeRepo(
      sharedAssessment({
        status: 'retake_required',
        risk: { ...base.risk, status: 'retake_required', score: undefined, category: undefined, tags: [], retakeReasons: ['view_mismatch'] },
      }),
    );
    await renderPage(repo);
    const section = await screen.findByRole('region', { name: 'Your review' });
    expect(within(section).getByText('This recording did not produce a score, so there is no result to review.')).toBeTruthy();
    expect(screen.getByText('The camera angle did not match this assessment.')).toBeTruthy();
  });
});
