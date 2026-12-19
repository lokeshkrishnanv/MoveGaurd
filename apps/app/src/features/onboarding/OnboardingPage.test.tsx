/** Onboarding screens in device-only mode (the deployed mode), with the real LocalRepository on fake-indexeddb. */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { listProtocols } from '@moveguard/core';
import { ToastProvider } from '@moveguard/ui';
import { PRIVACY_VERSION } from '../../config';
import { AuthProvider } from '../../services/auth';
import { createLocalAuthController } from '../../services/auth/localController';
import { RepositoryProvider } from '../../services/data';
import { LocalRepository } from '../../services/data/local/LocalRepository';
import { durationLine, viewLabel } from '../assessment/select/selectModel';
import OnboardingPage from './OnboardingPage';

/** Opens onboarding on the given screen (the draft is how a reload resumes it). */
function renderAtStep(step: number) {
  sessionStorage.setItem('mg-onboarding', JSON.stringify({ step, name: '' }));
  const repository = new LocalRepository();
  const view = render(
    <MemoryRouter initialEntries={['/onboarding']}>
      <RepositoryProvider repository={repository}>
        <AuthProvider controller={createLocalAuthController({ repository })}>
          <ToastProvider>
            <OnboardingPage />
          </ToastProvider>
        </AuthProvider>
      </RepositoryProvider>
    </MemoryRouter>,
  );
  return { repository, ...view };
}

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
});
beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  sessionStorage.clear();
  localStorage.clear();
});
afterEach(() => cleanup());

describe('onboarding: camera and privacy', () => {
  it('explains the microphone accurately: a short window per press, and the browser speech service', async () => {
    renderAtStep(2);
    const heading = await screen.findByRole('heading', { name: 'Microphone' });
    const text = heading.parentElement?.textContent ?? '';
    expect(text).toContain('Each press of the microphone button listens for a few seconds');
    expect(text).toContain('never continuously');
    expect(text).toContain('online speech service');
    expect(text).toContain('MoveGuard asks before using one');
    expect(text).not.toMatch(/hold the talk button/i);
  });
});

describe('onboarding: about MoveGuard', () => {
  it('says what each assessment involves, how long it takes and which camera view it needs', async () => {
    renderAtStep(0);
    await screen.findByRole('heading', { name: 'The assessments' });
    for (const p of listProtocols()) {
      const term = screen.getByText(p.shortTitle, { selector: 'dt' });
      const details = term.nextElementSibling?.textContent ?? '';
      expect(details).toContain(p.summary);
      expect(details).toContain(durationLine(p));
      expect(details).toContain(viewLabel(p.cameraSetup.view));
    }
  });
});

describe('onboarding: your activity (optional)', () => {
  it('saves the chosen experience level and activities into the profile', async () => {
    const { repository } = renderAtStep(0);
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'Your activity.' });
    fireEvent.click(screen.getByRole('radio', { name: /Competitive/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Running' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Team sport' }));
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    await screen.findByRole('heading', { name: 'Your camera, your data.' });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(async () => expect((await repository.peek()).profile).not.toBeNull());
    const { profile } = await repository.peek();
    expect(profile).toMatchObject({ experienceLevel: 'competitive', activityContexts: ['running', 'team_sport'] });
    expect(profile?.consents.privacyVersion).toBe(PRIVACY_VERSION);
  });

  it('can be skipped, keeping the beginner level and no activities', async () => {
    const { repository } = renderAtStep(1);
    await screen.findByRole('heading', { name: 'Your activity.' });
    fireEvent.click(screen.getByRole('radio', { name: /Train regularly/ }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Dance' }));
    fireEvent.click(screen.getByRole('button', { name: 'Skip this step' }));
    await screen.findByRole('heading', { name: 'Your camera, your data.' });
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));

    await waitFor(async () => expect((await repository.peek()).profile).not.toBeNull());
    expect((await repository.peek()).profile).toMatchObject({ experienceLevel: 'new', activityContexts: [] });
  });

  it('asks the browser once to keep the device data after the profile is saved, and copes with a refusal', async () => {
    for (const answer of [true, false, 'throws'] as const) {
      const persist = vi.fn(async () => {
        if (answer === 'throws') throw new Error('not allowed');
        return answer;
      });
      Object.defineProperty(navigator, 'storage', { configurable: true, value: { persist } });
      try {
        const { repository } = renderAtStep(2);
        await screen.findByRole('heading', { name: 'Your camera, your data.' });
        expect(persist).not.toHaveBeenCalled();
        fireEvent.click(screen.getByRole('button', { name: 'Start' }));
        await waitFor(async () => expect((await repository.peek()).profile).not.toBeNull());
        await waitFor(() => expect(persist).toHaveBeenCalledTimes(1));
        expect(screen.queryByRole('alert')).toBeNull();
      } finally {
        delete (navigator as { storage?: unknown }).storage;
        cleanup();
        globalThis.indexedDB = new IDBFactory();
        sessionStorage.clear();
      }
    }
  });

  it('allows at most five activities', async () => {
    renderAtStep(1);
    await screen.findByRole('heading', { name: 'Your activity.' });
    const group = screen.getByRole('group', { name: 'Activities you do' });
    for (const name of ['Running', 'Team sport', 'Court sport', 'Gym training', 'Dance', 'General fitness']) {
      fireEvent.click(within(group).getByRole('checkbox', { name }));
    }
    expect(screen.getByRole('alert').textContent).toBe('Choose up to 5 activities.');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(screen.getByRole('heading', { name: 'Your activity.' })).toBeTruthy();
  });
});
