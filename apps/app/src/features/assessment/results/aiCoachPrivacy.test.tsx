/**
 * Regression tests for ai-coach-undisclosed-third-party-processing (formerly aiCoachUndisclosedProcessing.poc.test.tsx).
 *
 * The device-only app may send an assessment summary to Google Gemini and coach text to ElevenLabs, but only after the
 * person presses a coach button and has seen a notice that says what is sent and to whom. Onboarding and Settings
 * describe that exception instead of saying nothing leaves the device. A question the coach declined (for example a
 * medical question) is never passed on to the model with a later question.
 *
 * Real code: AiCoachPanel with the real browser AI client (createAiService) on a fake transport, OnboardingPage and
 * SettingsPage with the device-only LocalRepository and auth controller.
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { synthesizeSession } from '@moveguard/core';
import { ToastProvider } from '@moveguard/ui';
import { PRIVACY_URL, PRIVACY_VERSION } from '../../../config';
import { AuthProvider } from '../../../services/auth';
import { createLocalAuthController } from '../../../services/auth/localController';
import { RepositoryProvider } from '../../../services/data';
import { AI_COACH_ACK_KEY, hasAiCoachAck, recordAiCoachAck } from '../../../services/data/aiCoachConsent';
import { LocalRepository } from '../../../services/data/local/LocalRepository';
import { processSessionOnDevice } from '../../../services/data/local/pipeline';
import OnboardingPage from '../../onboarding/OnboardingPage';
import SettingsPage from '../../settings/SettingsPage';
import { AiCoachPanel } from './AiCoachPanel';

/** The body https://moveguard-app.vercel.app/api/ai-status returned on 2026-12-18. */
const LIVE_STATUS = {
  gemini: { available: true, model: 'gemini-3.5-flash-lite' },
  elevenlabs: { available: true, voices: [{ id: 'EXAVITQu4vr4xnSDxMaL', label: 'Sarah' }], cuePack: true },
  adaption: { available: false, modelLabel: null },
};

const net = vi.hoisted(() => ({
  service: null as import('../../../services/ai').AiService | null,
  requests: [] as { path: string; body: Record<string, unknown> }[],
}));

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });

// The panel's AI service is the real browser client; only its transport is replaced and every request is recorded.
vi.mock('../../../services/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/ai')>();
  const transport = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const path = String(input);
    if (path === '/api/ai-status') return json(LIVE_STATUS);
    const body = JSON.parse(String(init?.body)) as Record<string, unknown>;
    net.requests.push({ path, body });
    if (path === '/api/coach' && body.mode === 'explain') {
      return json({ summary: 'Your knees moved inwards a little.', observations: [], nextSteps: [], model: 'gemini-test', speechText: 'Your knees.', speechSig: 'sig-1' });
    }
    if (path === '/api/coach') {
      const medical = /surgery|hurts/i.test(String(body.question));
      return json(
        medical
          ? { answer: "I can't give medical advice. Please ask a physiotherapist.", model: 'gemini-test', speechSig: 'sig-d', declined: true }
          : { answer: 'Start with the Clamshell.', model: 'gemini-test', speechSig: 'sig-2', declined: false },
      );
    }
    return new Response('not found', { status: 404 });
  };
  // A fresh client per test (it caches explanations and audio for the page session).
  return { ...actual, getAiService: () => (net.service ??= actual.createAiService({ fetchImpl: transport as typeof fetch, probe: true })) };
});

// Settings' audio panel needs real audio devices and is not part of this test; the voice pack is the shipped one.
vi.mock('../../settings/AudioSettingsPanel', () => ({ default: () => null }));
vi.mock('../../../services/audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/audio')>();
  const manifest = { model: 'm', generatedAt: '2026-12-01', attribution: 'Voice by ElevenLabs', voices: [{ key: 'sarah', label: 'Sarah', voiceId: 'EXAVITQu4vr4xnSDxMaL' }], cues: ['x'] };
  return { ...actual, getVoicePack: async () => manifest, getAudioCoach: () => null };
});

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
});

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  sessionStorage.clear();
  localStorage.clear();
  net.service = null;
  net.requests.length = 0;
});
afterEach(() => cleanup());

function recordWithPain() {
  const session = { ...synthesizeSession({ type: 'squat', reps: 3, seed: 11, leadOutSec: 0.5 }), painReported: true };
  return processSessionOnDevice(session, null, { id: 'a1', now: new Date('2026-12-18T10:00:00Z') }).record;
}

const coachRequests = () => net.requests.filter((r) => r.path === '/api/coach');

describe('AI coach notice (device-only app)', () => {
  it('says what is sent, and to whom, before anything is sent', async () => {
    const { container } = render(<AiCoachPanel record={recordWithPain()} routineExerciseIds={[]} />);
    await screen.findByRole('button', { name: 'Explain my results' });
    const text = container.textContent ?? '';
    expect(text).toContain('nothing is sent until you press one of the buttons');
    expect(text).toContain('Google Gemini');
    expect(text).toContain("Listen sends the coach's text to ElevenLabs");
    expect(text).toContain('Your video, body landmarks and name are never sent');
    expect(screen.getByRole('link', { name: /Privacy policy/ }).getAttribute('href')).toMatch(new RegExp(`^${PRIVACY_URL}\\?theme=(light|dark)$`));
    expect(net.requests).toHaveLength(0);
  });

  it('shows the notice before the first Explain request, and sends nothing when declined', async () => {
    render(<AiCoachPanel record={recordWithPain()} routineExerciseIds={['clamshell']} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Explain my results' }));

    const notice = await screen.findByRole('dialog', { name: 'Before you use the AI coach' });
    expect(notice.textContent).toContain('Google Gemini');
    expect(notice.textContent).toContain('whether you reported pain');
    expect(notice.textContent).toContain('ElevenLabs');
    expect(notice.textContent).toContain('Never sent:');
    expect(within(notice).getByRole('link', { name: /privacy policy/i }).getAttribute('href')).toContain(PRIVACY_URL);
    expect(net.requests).toHaveLength(0);

    fireEvent.click(within(notice).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(net.requests).toHaveLength(0);
    expect(hasAiCoachAck()).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Explain my results' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(coachRequests()).toHaveLength(1));
    const sent = coachRequests()[0]!.body as { mode: string; assessment: { painReported: boolean } };
    expect(sent.mode).toBe('explain');
    expect(sent.assessment.painReported).toBe(true);
    expect(JSON.parse(localStorage.getItem(AI_COACH_ACK_KEY) ?? '{}')).toMatchObject({ version: PRIVACY_VERSION });
    await screen.findByText('Your knees moved inwards a little.');
  });

  it('asks before the first question, keeps it when declined, and does not ask again once accepted', async () => {
    render(<AiCoachPanel record={recordWithPain()} routineExerciseIds={['clamshell']} />);
    fireEvent.change(await screen.findByLabelText('Your question'), { target: { value: 'What does knee-in angle mean?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(net.requests).toHaveLength(0);
    expect((screen.getByLabelText('Your question') as HTMLInputElement).value).toBe('What does knee-in angle mean?');

    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    fireEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: 'Continue' }));
    await waitFor(() => expect(coachRequests()).toHaveLength(1));
    expect(coachRequests()[0]!.body.question).toBe('What does knee-in angle mean?');
    await screen.findByText('Start with the Clamshell.');

    // Remembered: the next question goes straight out.
    fireEvent.change(screen.getByLabelText('Your question'), { target: { value: 'How often should I re-test?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(coachRequests()).toHaveLength(2));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('asks again after the Privacy Policy version changes', () => {
    localStorage.setItem(AI_COACH_ACK_KEY, JSON.stringify({ version: '2026-12-14', acceptedAt: '2026-12-15T10:00:00.000Z' }));
    expect(hasAiCoachAck()).toBe(false);
    recordAiCoachAck(new Date('2026-12-19T10:00:00Z'));
    expect(hasAiCoachAck()).toBe(true);
  });

  it('does not pass a declined medical question on to the model with the next question', async () => {
    recordAiCoachAck();
    render(<AiCoachPanel record={recordWithPain()} routineExerciseIds={['clamshell']} />);
    const medical = 'My left knee still hurts since my ACL surgery in March, is that why it caves in?';
    fireEvent.change(await screen.findByLabelText('Your question'), { target: { value: medical } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByText(/I can't give medical advice/);

    fireEvent.change(screen.getByLabelText('Your question'), { target: { value: 'Which exercise should I start with?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    await waitFor(() => expect(coachRequests()).toHaveLength(2));
    const history = (coachRequests()[1]!.body as { history: { role: string; text: string }[] }).history;
    expect(JSON.stringify(history)).not.toContain('surgery');
    expect(JSON.stringify(history)).not.toContain('medical advice');
  });
});

describe('privacy copy in the device-only app', () => {
  function tree(page: ReactNode) {
    const repository = new LocalRepository();
    const controller = createLocalAuthController({ repository });
    return (
      <MemoryRouter>
        <RepositoryProvider repository={repository}>
          <AuthProvider controller={controller}>
            <ToastProvider>{page}</ToastProvider>
          </AuthProvider>
        </RepositoryProvider>
      </MemoryRouter>
    );
  }

  it('onboarding describes the AI coach exception instead of saying nothing is sent', async () => {
    sessionStorage.setItem('mg-onboarding', JSON.stringify({ step: 2, name: '' })); // the "Your camera, your data" screen
    const { container } = render(tree(<OnboardingPage />));
    await screen.findByRole('heading', { name: 'AI coach (optional)' });
    const text = container.textContent ?? '';
    expect(text).toContain('stored only in this browser on this device');
    expect(text).toContain('Google Gemini');
    expect(text).toContain('ElevenLabs');
    expect(text).not.toMatch(/nothing is sent to a server/i);
    expect(text).toContain('By continuing you accept the');
  });

  it('Settings names Gemini and ElevenLabs and lets the person see the notice again', async () => {
    recordAiCoachAck(new Date('2026-12-19T10:00:00Z'));
    const { container } = render(tree(<SettingsPage />));
    await screen.findByText(/the optional AI coach on a results page writes a second explanation with Google Gemini/);
    await screen.findByText(/Pre-recorded ElevenLabs voice files that come with the app/);
    const text = container.textContent ?? '';
    expect(text).not.toMatch(/nothing is sent to a server|No AI text generation|no account, no server/i);
    expect(text).toContain('passes them to Google Gemini');
    expect(text).toContain('Vercel Web Analytics');

    fireEvent.click(screen.getByRole('button', { name: 'Show the notice again' }));
    expect(hasAiCoachAck()).toBe(false);
    expect(container.textContent).toContain('A notice explains this again before the first request.');
  });
});
