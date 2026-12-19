/**
 * Risk Passport sharing on the passport page, with a mocked repository and auth controller: the confirmation lists
 * exactly what is shared before anything is sent, the one-time link is shown once (copied, never stored), links are
 * listed page by page and revoked one by one or all at once only when the API confirms it, each error is explained in
 * plain words, and device-only mode shows nothing about sharing.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AssessmentType, MeResponse, PassportCreate, PassportGrant, PassportReport } from '@moveguard/core';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { AuthError, AuthProvider, createSnapshotStore, type AuthController } from '../../services/auth';
import { ApiError, OfflineError, RepositoryProvider, type CreatedPassportGrant, type Page, type Repository } from '../../services/data';
import { summary } from '../dashboard/testFixtures';
import PassportPage from './PassportPage';

const TOKEN = 'Zp0Q4n1mXc7yT2bV9kLw3sR8eJ5uH6gA0dF1iK4oP7a'; // 43-char base64url, as minted by the API
const LINK = `http://localhost:5174/shared#${TOKEN}`;
const TYPES: AssessmentType[] = ['squat', 'jump_landing', 'running', 'single_leg_squat'];
const SUMMARIES = Array.from({ length: 12 }, (_, i) =>
  summary({ id: `s${i}`, type: TYPES[i % TYPES.length], createdAt: new Date(Date.UTC(2026, 11, 18 - i, 9)).toISOString() }),
);

const REPORT: PassportReport = {
  generatedAt: '2026-12-19T10:00:00.000Z',
  subject: {},
  assessments: [],
  progress: { byType: [] },
  routines: { completedSessions: 0 },
  reviews: [],
  notice: 'Screening summary. Not a diagnosis.',
};

function grant(id: string, overrides: Partial<PassportGrant> = {}): PassportGrant {
  return {
    id: id.padEnd(64, '0'),
    createdAt: '2026-12-10T10:00:00.000Z',
    expiresAt: '2026-12-24T10:00:00.000Z',
    status: 'active',
    scope: 'selected',
    assessmentIds: ['s1', 's2'],
    include: { displayName: false, activityContexts: false, experienceLevel: false },
    claimed: false,
    ...overrides,
  };
}

const WAITING = grant('a1', { label: 'Dr Lee, knee' });
const OPENED = grant('a2', {
  label: 'Clinic',
  claimed: true,
  claimedAt: '2026-12-11T15:30:00.000Z',
  lastViewedAt: '2026-12-12T08:00:00.000Z',
  include: { displayName: true, activityContexts: false, experienceLevel: false, replay: true, painReported: false },
});
const REVOKED = grant('a3', { label: 'Old physio', status: 'revoked', claimed: true });
const EXPIRED = grant('a4', { label: 'Coach', status: 'expired' });

const me: MeResponse = {
  uid: 'athlete-1',
  email: 'priya@example.test',
  emailVerified: true,
  role: 'athlete',
  clinicianVerified: false,
  profile: {
    displayName: 'Priya',
    activityContexts: ['running'],
    experienceLevel: 'regular',
    units: 'metric',
    reassessmentIntervalDays: 28,
    consents: { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-12-01T00:00:00.000Z' },
    onboardingCompletedAt: '2026-12-01T00:00:00.000Z',
  },
};

function controller(mode: 'cloud' | 'local') {
  const store = createSnapshotStore({
    status: 'signed_in',
    me,
    user: { uid: me.uid, email: me.email, displayName: 'Priya', emailVerified: true, isLocal: mode === 'local', role: 'athlete', clinicianVerified: false },
    meError: null,
    initError: null,
    consent: null,
  });
  const noop = async () => undefined;
  const ctrl = {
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
    reauthenticate: vi.fn(async (_password: string) => undefined),
    getIdToken: vi.fn(async (_force?: boolean) => 'id-token'),
    sendVerificationEmail: vi.fn(async () => undefined),
  } satisfies AuthController;
  return ctrl;
}

function created(overrides: Partial<PassportGrant> = {}): CreatedPassportGrant {
  return { ...grant('new', { createdAt: '2026-12-19T10:00:00.000Z', expiresAt: '2027-01-18T10:00:00.000Z', ...overrides }), token: TOKEN };
}

/**
 * Mocked repository that behaves like the API: it keeps the owner's links (newest first), so the page's background
 * reloads see what was created or revoked. `pages` scripts the first listings (pagination).
 */
function fakeRepo(mode: 'cloud' | 'local', initial: PassportGrant[] = [WAITING, OPENED, REVOKED, EXPIRED], pages: Page<PassportGrant>[] = []) {
  let stored = [...initial];
  const scripted = [...pages];
  const repo = {
    mode,
    listAssessments: vi.fn(async () => ({ items: SUMMARIES, nextCursor: null })),
    buildOwnReport: vi.fn(async () => REPORT),
    listPassports: vi.fn(async (_opts?: { limit?: number; cursor?: string }): Promise<Page<PassportGrant>> =>
      scripted.shift() ?? { items: stored, nextCursor: null },
    ),
    createPassport: vi.fn(async (input: PassportCreate): Promise<CreatedPassportGrant> => {
      const made = created({ label: input.label, include: input.include, assessmentIds: input.assessmentIds });
      const { token: _token, ...kept } = made;
      stored = [kept, ...stored];
      return made;
    }),
    revokePassport: vi.fn(async (id: string): Promise<PassportGrant> => {
      const updated: PassportGrant = { ...stored.find((g) => g.id === id)!, status: 'revoked' };
      stored = stored.map((g) => (g.id === id ? updated : g));
      return updated;
    }),
    revokeAllPassports: vi.fn(async () => {
      const revoked = stored.filter((g) => g.status === 'active').length;
      stored = stored.map((g) => (g.status === 'active' ? { ...g, status: 'revoked' as const } : g));
      return { revoked };
    }),
  };
  return repo;
}

type FakeRepo = ReturnType<typeof fakeRepo>;

async function renderPage(repo: FakeRepo, auth = controller(repo.mode)) {
  await act(async () => {
    render(
      <MemoryRouter initialEntries={['/passport']}>
        <RepositoryProvider repository={repo as unknown as Repository}>
          <AuthProvider controller={auth}>
            <PassportPage />
          </AuthProvider>
        </RepositoryProvider>
      </MemoryRouter>,
    );
  });
  return auth;
}

/** Cloud page with the links listed and the share form ready. */
async function openCloudPage(repo = fakeRepo('cloud'), auth = controller('cloud')) {
  await renderPage(repo, auth);
  await screen.findByRole('heading', { name: 'Share with a clinician' });
  await screen.findByText('Dr Lee, knee');
  const form = screen.getByRole('form', { name: 'Create a share link' });
  const picker = within(form).getByRole('group', { name: 'Assessments to share' });
  return { repo, auth, form, picker };
}

async function click(element: HTMLElement) {
  await act(async () => {
    fireEvent.click(element);
  });
}

/** Chooses the first `count` assessments, ticks Name, picks 30 days and a label, and opens the confirmation. */
async function reviewShare(form: HTMLElement, picker: HTMLElement, count = 2) {
  const boxes = within(picker).getAllByRole('checkbox');
  for (const box of boxes.slice(0, count)) await click(box);
  await click(within(form).getByRole('checkbox', { name: 'Name' }));
  fireEvent.change(within(form).getByLabelText('Link works for'), { target: { value: '30' } });
  fireEvent.change(within(form).getByRole('textbox', { name: /^Label/ }), { target: { value: '  Physio, March  ' } });
  await click(within(form).getByRole('button', { name: 'Review and create link' }));
  return screen.getByRole('dialog', { name: 'Create a share link' });
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

const writeText = vi.fn(async (_text: string) => undefined);

beforeEach(() => {
  sessionStorage.clear();
  localStorage.clear();
  writeText.mockClear();
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true, writable: true });
});

afterEach(() => {
  cleanup();
  Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true, writable: true });
});

describe('device-only mode', () => {
  it('shows nothing about sharing: no section, no teaser, no disabled buttons, no API call', async () => {
    const repo = fakeRepo('local');
    await renderPage(repo);
    await screen.findByRole('heading', { name: 'Choose what to include' });
    expect(screen.queryByRole('heading', { name: 'Share with a clinician' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Review and create link' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Revoke all links' })).toBeNull();
    expect(document.body.textContent).not.toMatch(/share link/i);
    expect(repo.listPassports).not.toHaveBeenCalled();
  });
});

describe('creating a share link', () => {
  it('lists exactly what is shared, sends nothing before "Create link", then shows the link once', async () => {
    const { repo, form, picker } = await openCloudPage();
    const dialog = await reviewShare(form, picker);

    // The confirmation: the two chosen assessments, the one ticked identifying detail, the expiry and the label.
    expect(within(dialog).getByText('Assessments (2)')).toBeTruthy();
    const chosen = within(dialog).getAllByRole('listitem').map((li) => li.textContent);
    expect(chosen.slice(0, 2)).toEqual([expect.stringMatching(/^Squat, /), expect.stringMatching(/^Jump landing, /)]);
    expect(within(dialog).getByText('Name: Priya')).toBeTruthy();
    expect(within(dialog).queryByText(/^Activities:/)).toBeNull();
    expect(within(dialog).getByText('Your email address is never shared.')).toBeTruthy();
    // Each assessment's result is always shared; the replay and the pain answer only when ticked (they were not).
    expect(within(dialog).getByText(/^Its date and time, result, score and confidence, measurements/)).toBeTruthy();
    expect(within(dialog).getByText('Movement replay: Not included')).toBeTruthy();
    expect(within(dialog).getByText('Your answer about pain: Not included')).toBeTruthy();
    expect(within(dialog).getByText(/^30 days, until about/)).toBeTruthy();
    expect(within(dialog).getByText('Physio, March')).toBeTruthy();
    expect(repo.createPassport).not.toHaveBeenCalled();

    await click(within(dialog).getByRole('button', { name: 'Create link' }));
    const field = (await screen.findByRole('textbox', { name: 'Share link' })) as HTMLInputElement;
    expect(field.value).toBe(LINK);
    expect(repo.createPassport).toHaveBeenCalledTimes(1);
    expect(repo.createPassport).toHaveBeenCalledWith({
      scope: 'selected',
      assessmentIds: ['s0', 's1'],
      include: { displayName: true, activityContexts: false, experienceLevel: false, replay: false, painReported: false },
      expiresInDays: 30,
      label: 'Physio, March',
    });
    const done = screen.getByRole('dialog', { name: 'Share link created' });
    expect(within(done).getByText(TOKEN.slice(-6))).toBeTruthy();
    expect(within(done).getByText(/only time the link is shown/)).toBeTruthy();
    expect(document.activeElement?.textContent).toBe('Copy your link now');

    // Copy: the whole link goes to the clipboard and the button says so.
    await click(within(done).getByRole('button', { name: 'Copy link' }));
    expect(writeText).toHaveBeenCalledWith(LINK);
    expect(within(done).getByRole('button', { name: 'Link copied' })).toBeTruthy();

    // The token is never stored, and the list shows the new link without it.
    for (const storage of [sessionStorage, localStorage]) {
      for (let i = 0; i < storage.length; i++) expect(storage.getItem(storage.key(i)!)).not.toContain(TOKEN);
    }
    const list = screen.getByRole('region', { name: 'Your share links' });
    expect(within(list).getByText('Physio, March')).toBeTruthy();
    expect(list.innerHTML).not.toContain(TOKEN);

    // Done: the link is gone for good and the form starts private again.
    await click(within(done).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(document.body.innerHTML).not.toContain(TOKEN);
    expect((within(form).getByRole('checkbox', { name: 'Name' }) as HTMLInputElement).checked).toBe(false);
    expect(within(picker).getAllByRole('checkbox').some((b) => (b as HTMLInputElement).checked)).toBe(false);
  });

  it('shares the movement replay and the pain answer only when they are ticked, and says so first', async () => {
    const { repo, form, picker } = await openCloudPage();
    const extras = within(form).getByRole('group', { name: 'Also share for each assessment' });
    const replay = within(extras).getByRole('checkbox', { name: 'Movement replay' }) as HTMLInputElement;
    const pain = within(extras).getByRole('checkbox', { name: 'Your answer about pain' }) as HTMLInputElement;
    expect(replay.checked).toBe(false);
    expect(pain.checked).toBe(false);
    await click(replay);
    await click(pain);

    const dialog = await reviewShare(form, picker, 1);
    expect(within(dialog).getByText('Movement replay: Included. Your tracked skeleton, never video.')).toBeTruthy();
    expect(within(dialog).getByText('Your answer about pain: Included')).toBeTruthy();
    expect(repo.createPassport).not.toHaveBeenCalled();
    await click(within(dialog).getByRole('button', { name: 'Create link' }));
    await screen.findByRole('textbox', { name: 'Share link' });
    expect((repo.createPassport.mock.calls[0]![0] as PassportCreate).include).toEqual({
      displayName: true,
      activityContexts: false,
      experienceLevel: false,
      replay: true,
      painReported: true,
    });

    // The next link starts private again.
    await click(within(screen.getByRole('dialog', { name: 'Share link created' })).getByRole('button', { name: 'Copy link' }));
    await click(within(screen.getByRole('dialog', { name: 'Share link created' })).getByRole('button', { name: 'Done' }));
    expect((within(extras).getByRole('checkbox', { name: 'Movement replay' }) as HTMLInputElement).checked).toBe(false);
    expect((within(extras).getByRole('checkbox', { name: 'Your answer about pain' }) as HTMLInputElement).checked).toBe(false);
  });

  it('sends nothing when the confirmation is cancelled', async () => {
    const { repo, form, picker } = await openCloudPage();
    const dialog = await reviewShare(form, picker);
    await click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(repo.createPassport).not.toHaveBeenCalled();
  });

  it('asks before closing when the link was not copied', async () => {
    const { form, picker } = await openCloudPage();
    const dialog = await reviewShare(form, picker);
    await click(within(dialog).getByRole('button', { name: 'Create link' }));
    const done = await screen.findByRole('dialog', { name: 'Share link created' });
    await click(within(done).getByRole('button', { name: 'Done' }));
    expect(within(done).getByRole('alert').textContent).toMatch(/not copied the link yet/);
    await click(within(done).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('needs at least one assessment and allows at most 10 per link', async () => {
    const { repo, form, picker } = await openCloudPage();
    await click(within(form).getByRole('button', { name: 'Review and create link' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form).getByText('Choose at least one assessment to share.')).toBeTruthy();

    const boxes = within(picker).getAllByRole('checkbox') as HTMLInputElement[];
    for (const box of boxes.slice(0, 10)) await click(box);
    expect(within(picker).getByText(/^10 of 10 chosen/)).toBeTruthy();
    expect(boxes[10]!.disabled).toBe(true);
    expect(boxes[11]!.disabled).toBe(true);
    await click(within(form).getByRole('button', { name: 'Review and create link' }));
    const dialog = screen.getByRole('dialog', { name: 'Create a share link' });
    expect(within(dialog).getByText('Assessments (10)')).toBeTruthy();
    await click(within(dialog).getByRole('button', { name: 'Create link' }));
    await screen.findByRole('dialog', { name: 'Share link created' });
    expect((repo.createPassport.mock.calls[0]![0] as PassportCreate).assessmentIds).toHaveLength(10);
  });

  it('does not send a request when 20 links are already active', async () => {
    const twenty = Array.from({ length: 20 }, (_, i) => grant(`b${i}`, { label: i === 0 ? 'Dr Lee, knee' : `Link ${i}` }));
    const { repo, form, picker } = await openCloudPage(fakeRepo('cloud', twenty));
    await click(within(picker).getAllByRole('checkbox')[0]!);
    await click(within(form).getByRole('button', { name: 'Review and create link' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(form).getByRole('alert').textContent).toMatch(/already have 20 active share links/);
    expect(repo.createPassport).not.toHaveBeenCalled();
  });
});

describe('when creating a link fails', () => {
  async function failOnce(error: unknown) {
    const repo = fakeRepo('cloud');
    repo.createPassport.mockRejectedValueOnce(error);
    const opened = await openCloudPage(repo);
    const dialog = await reviewShare(opened.form, opened.picker);
    await click(within(dialog).getByRole('button', { name: 'Create link' }));
    return { ...opened, dialog: screen.getByRole('dialog', { name: 'Create a share link' }) };
  }

  it('email not verified: explains, resends the email, and tries again with a fresh token', async () => {
    const { repo, auth, dialog } = await failOnce(new ApiError(403, 'email_verification_required', 'Please verify your email address first.'));
    expect(within(dialog).getByRole('heading', { name: 'Verify your email address first' })).toBeTruthy();
    expect(within(dialog).getByText(/No link was created/)).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Share link' })).toBeNull();

    await click(within(dialog).getByRole('button', { name: 'Resend verification email' }));
    expect(auth.sendVerificationEmail).toHaveBeenCalledTimes(1);
    expect(within(dialog).getByRole('status').textContent).toMatch(/Verification email sent to priya@example.test/);

    await click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(auth.getIdToken).toHaveBeenCalledWith(true);
    expect(await screen.findByRole('textbox', { name: 'Share link' })).toBeTruthy();
    expect(repo.createPassport).toHaveBeenCalledTimes(2);
  });

  it('sign-in too old: asks for the password, signs in again on this page and creates the link', async () => {
    const { repo, auth, dialog } = await failOnce(new ApiError(401, 'reauth_required', 'Please confirm your password again.'));
    expect(within(dialog).getByRole('heading', { name: 'Sign in again to share' })).toBeTruthy();

    // A wrong password: explained, and nothing is sent again.
    auth.reauthenticate.mockRejectedValueOnce(new AuthError('invalid_credentials', 'That password is not right. Try again.'));
    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'wrong' } });
    await click(within(dialog).getByRole('button', { name: 'Sign in and create link' }));
    expect(within(dialog).getByText('That password is not right. Try again.')).toBeTruthy();
    expect(repo.createPassport).toHaveBeenCalledTimes(1);

    fireEvent.change(within(dialog).getByLabelText('Password'), { target: { value: 'correct horse' } });
    await click(within(dialog).getByRole('button', { name: 'Sign in and create link' }));
    expect(auth.reauthenticate).toHaveBeenLastCalledWith('correct horse');
    expect(await screen.findByRole('textbox', { name: 'Share link' })).toBeTruthy();
    expect(repo.createPassport).toHaveBeenCalledTimes(2);
    expect(screen.getByRole('heading', { name: 'Share with a clinician' })).toBeTruthy(); // still on this page
  });

  it('daily limit: says so plainly and offers no retry', async () => {
    const { dialog } = await failOnce(new ApiError(429, 'rate_limited', 'Too many requests.', 'req-1', 7200));
    expect(within(dialog).getByRole('heading', { name: 'Daily limit reached' })).toBeTruthy();
    expect(within(dialog).getByText(/up to 20 share links a day.*No link was created\. You can create another in about 2 hours\./)).toBeTruthy();
    expect(within(dialog).queryByRole('button', { name: 'Try again' })).toBeNull();
  });

  it('active-link cap reached on the server: says so plainly', async () => {
    const { dialog } = await failOnce(new ApiError(409, 'conflict', 'You have reached the maximum number of active share links.'));
    expect(within(dialog).getByRole('heading', { name: 'Too many active links' })).toBeTruthy();
    expect(within(dialog).getByText(/Revoke a link you no longer need/)).toBeTruthy();
  });

  it('network failure: says the link was not created, and Try again works', async () => {
    const { repo, dialog } = await failOnce(new OfflineError());
    expect(within(dialog).getByText('The link was not created because MoveGuard could not be reached. Check your connection and try again.')).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Share link' })).toBeNull();
    await click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('textbox', { name: 'Share link' })).toBeTruthy();
    expect(repo.createPassport).toHaveBeenCalledTimes(2);
  });

  it('shows no success while the request is still running', async () => {
    const repo = fakeRepo('cloud');
    const pending = deferred<CreatedPassportGrant>();
    repo.createPassport.mockReturnValueOnce(pending.promise);
    const { form, picker } = await openCloudPage(repo);
    const dialog = await reviewShare(form, picker);
    await click(within(dialog).getByRole('button', { name: 'Create link' }));
    expect(within(dialog).getByRole('button', { name: 'Creating link' })).toBeTruthy();
    expect(screen.queryByRole('textbox', { name: 'Share link' })).toBeNull();
    await act(async () => pending.resolve(created()));
    expect(await screen.findByRole('textbox', { name: 'Share link' })).toBeTruthy();
  });
});

describe('the list of share links', () => {
  it('shows every link with its status in words, page by page', async () => {
    const repo = fakeRepo('cloud', undefined, [
      { items: [WAITING, OPENED], nextCursor: 'cursor-1' },
      { items: [REVOKED, EXPIRED], nextCursor: null },
    ]);
    await openCloudPage(repo);
    const list = screen.getByRole('region', { name: 'Your share links' });
    expect(within(list).getByText('Active, not opened yet')).toBeTruthy();
    expect(within(list).getByText('Active, opened by a clinician')).toBeTruthy();
    expect(within(list).getByText('Active: 2 of 20')).toBeTruthy();
    expect(repo.listPassports).toHaveBeenCalledWith();
    // What each link shares, and when the clinician opened it.
    const waiting = within(list).getByText('Dr Lee, knee').closest('li')!;
    expect(within(waiting).getByText('2 assessments. No identifying details. No movement replay or pain answer.')).toBeTruthy();
    expect(within(waiting).queryByText('Opened')).toBeNull();
    const opened = within(list).getByText('Clinic').closest('li')!;
    expect(within(opened).getByText('2 assessments. Name. Movement replay included, pain answer not included.')).toBeTruthy();
    expect(within(opened).getByText('Opened')).toBeTruthy();
    expect(within(opened).getByText('Last viewed')).toBeTruthy();

    await click(within(list).getByRole('button', { name: 'Show more links' }));
    expect(repo.listPassports).toHaveBeenLastCalledWith({ cursor: 'cursor-1' });
    expect(within(list).getByText('Ended, revoked')).toBeTruthy();
    expect(within(list).getByText('Ended, expired')).toBeTruthy();
    expect(within(list).queryByRole('button', { name: 'Show more links' })).toBeNull();
    // Only active links can be revoked.
    expect(within(list).getAllByRole('button', { name: /^Revoke (?!all links$)/ }).map((b) => b.getAttribute('aria-label'))).toEqual([
      'Revoke Dr Lee, knee',
      'Revoke Clinic',
    ]);
  });

  it('explains when the links cannot be loaded and retries', async () => {
    const repo = fakeRepo('cloud');
    repo.listPassports.mockRejectedValueOnce(new OfflineError());
    await renderPage(repo);
    const list = await screen.findByRole('region', { name: 'Your share links' });
    expect((await within(list).findByRole('alert')).textContent).toBe('You appear to be offline.');
    await click(within(list).getByRole('button', { name: 'Try again' }));
    expect(await within(list).findByText('Dr Lee, knee')).toBeTruthy();
  });
});

describe('revoking', () => {
  it('revokes one link only after the API confirms it, and says what the clinician loses', async () => {
    const repo = fakeRepo('cloud');
    const pending = deferred<PassportGrant>();
    repo.revokePassport.mockReturnValueOnce(pending.promise);
    await openCloudPage(repo);
    const list = screen.getByRole('region', { name: 'Your share links' });
    await click(within(list).getByRole('button', { name: 'Revoke Clinic' }));

    const confirm = screen.getByRole('alertdialog', { name: 'Revoke this share link?' });
    expect(within(confirm).getByText(/loses access straight away/)).toBeTruthy();
    expect(within(confirm).getByText(/notes they wrote about them are deleted/)).toBeTruthy();
    await click(within(confirm).getByRole('button', { name: 'Revoke link' }));
    expect(repo.revokePassport).toHaveBeenCalledWith(OPENED.id);
    expect(within(list).getByText('Active, opened by a clinician')).toBeTruthy(); // not yet confirmed

    await act(async () => pending.resolve({ ...OPENED, status: 'revoked' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(within(list).queryByText('Active, opened by a clinician')).toBeNull();
    expect(within(list).getAllByText('Ended, revoked')).toHaveLength(2);
    await waitFor(() => expect(screen.getByText('Link revoked. Nobody can use it any more.')).toBeTruthy());
    // The pressed button is gone with the active link, so focus lands on the list heading, not the page body.
    expect(document.activeElement).toBe(within(list).getByRole('heading', { name: 'Your share links' }));
  });

  it('keeps the old status and explains when revoking fails', async () => {
    const repo = fakeRepo('cloud');
    repo.revokePassport.mockRejectedValueOnce(new OfflineError());
    await openCloudPage(repo);
    const list = screen.getByRole('region', { name: 'Your share links' });
    await click(within(list).getByRole('button', { name: 'Revoke Dr Lee, knee' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Revoke this share link?' });
    expect(within(confirm).getByText(/Nobody has opened this link yet/)).toBeTruthy();
    await click(within(confirm).getByRole('button', { name: 'Revoke link' }));
    expect(await within(confirm).findByText(/The link was not revoked because MoveGuard could not be reached\. It still works\./)).toBeTruthy();
    expect(within(list).getByText('Active, not opened yet')).toBeTruthy();
  });

  it('revokes every link with one action, once the API confirms it', async () => {
    const { repo } = await openCloudPage();
    const list = screen.getByRole('region', { name: 'Your share links' });
    await click(within(list).getByRole('button', { name: 'Revoke all links' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Revoke all your share links?' });
    expect(within(confirm).getByText(/Every active link stops working at once/)).toBeTruthy();
    await click(within(confirm).getByRole('button', { name: 'Revoke all links' }));
    expect(repo.revokeAllPassports).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(within(list).queryByText(/^Active, /)).toBeNull();
    expect(within(list).getAllByText('Ended, revoked')).toHaveLength(3);
    await waitFor(() => expect(screen.getByText('2 links revoked. Nobody can use them any more.')).toBeTruthy());
    expect(document.activeElement).toBe(within(list).getByRole('heading', { name: 'Your share links' }));
    expect(within(list).queryByRole('button', { name: 'Revoke all links' })).toBeNull(); // nothing active is left
  });

  it('keeps every status when revoking all fails', async () => {
    const repo = fakeRepo('cloud');
    repo.revokeAllPassports.mockRejectedValueOnce(new OfflineError());
    await openCloudPage(repo);
    const list = screen.getByRole('region', { name: 'Your share links' });
    await click(within(list).getByRole('button', { name: 'Revoke all links' }));
    const confirm = screen.getByRole('alertdialog', { name: 'Revoke all your share links?' });
    await click(within(confirm).getByRole('button', { name: 'Revoke all links' }));
    expect(await within(confirm).findByText(/Your links were not revoked because MoveGuard could not be reached\. They still work\./)).toBeTruthy();
    expect(within(list).getByText('Active, not opened yet')).toBeTruthy();
    expect(within(list).getByText('Active, opened by a clinician')).toBeTruthy();
  });
});
