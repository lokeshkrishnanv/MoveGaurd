/**
 * AI coach Listen (p10-mute-volume-voice): no /api/tts request while coaching audio is muted, silent or off, with the
 * reason shown and a way to unmute; the voice chosen in Settings → Audio is used when the server offers it.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { synthesizeSession } from '@moveguard/core';
import type { AudioSettings } from '../../../services/audio';
import { recordAiCoachAck } from '../../../services/data/aiCoachConsent';
import { processSessionOnDevice } from '../../../services/data/local/pipeline';
import { AiCoachPanel } from './AiCoachPanel';

const { SARAH, ROGER } = vi.hoisted(() => ({ SARAH: 'EXAVITQu4vr4xnSDxMaL', ROGER: 'CwhRBWXzGAHq8TQ4Fs17' }));

const h = vi.hoisted(() => ({
  service: null as import('../../../services/ai').AiService | null,
  requests: [] as { path: string; body: Record<string, unknown> }[],
  settings: { muted: false, volume: 0.8, provider: 'elevenlabs-pack', voiceId: 'sarah' } as AudioSettings,
  played: 0,
  updates: [] as Partial<AudioSettings>[],
}));

vi.mock('../../../services/ai', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/ai')>();
  const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { 'content-type': 'application/json' } });
  const transport = async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
    const path = String(input);
    if (path === '/api/ai-status') {
      return json({
        gemini: { available: true, model: 'gemini-test' },
        elevenlabs: { available: true, voices: [{ id: SARAH, label: 'Sarah' }, { id: ROGER, label: 'Roger' }], cuePack: true },
        adaption: { available: false, modelLabel: null },
      });
    }
    h.requests.push({ path, body: JSON.parse(String(init?.body)) as Record<string, unknown> });
    if (path === '/api/coach') {
      return json({ summary: 'Your knees moved inwards a little.', observations: [], nextSteps: [], model: 'gemini-test', speechText: 'Your knees.', speechSig: 'sig-1' });
    }
    if (path === '/api/tts') return new Response(new Blob(['mp3'], { type: 'audio/mpeg' }), { status: 200, headers: { 'content-type': 'audio/mpeg' } });
    return new Response('not found', { status: 404 });
  };
  // A fresh client per test (it caches explanations and audio for the page session).
  return { ...actual, getAiService: () => (h.service ??= actual.createAiService({ fetchImpl: transport as typeof fetch, probe: true })) };
});

vi.mock('../../../services/audio', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../services/audio')>();
  const coach = {
    getState: () => ({ settings: h.settings, speaking: false, current: null, error: null, needsUnlock: false }),
    subscribe: () => () => undefined,
    unlock: async () => undefined,
    speakCue: async () => undefined,
    playAudio: async () => {
      h.played += 1;
    },
    stop: () => undefined,
    updateSettings: (patch: Partial<AudioSettings>) => {
      h.updates.push(patch);
      h.settings = { ...h.settings, ...patch };
    },
    listVoices: async () => [],
  };
  const manifest = {
    model: 'm',
    generatedAt: '2026-12-01',
    attribution: 'Voice by ElevenLabs',
    voices: [
      { key: 'sarah', label: 'Sarah', voiceId: SARAH },
      { key: 'roger', label: 'Roger', voiceId: ROGER },
    ],
    cues: ['x'],
  };
  return { ...actual, getAudioCoach: () => coach, getVoicePack: async () => manifest };
});

beforeEach(() => {
  localStorage.clear();
  recordAiCoachAck(); // the notice itself is covered in aiCoachPrivacy.test.tsx
  h.service = null;
  h.requests.length = 0;
  h.updates.length = 0;
  h.played = 0;
  h.settings = { muted: false, volume: 0.8, provider: 'elevenlabs-pack', voiceId: 'sarah' };
});
afterEach(() => cleanup());

const record = processSessionOnDevice(synthesizeSession({ type: 'squat', reps: 3, seed: 11, leadOutSec: 0.5 }), null, {
  id: 'a1',
  now: new Date('2026-12-18T10:00:00Z'),
}).record;

const ttsRequests = () => h.requests.filter((r) => r.path === '/api/tts');

async function explained() {
  render(<AiCoachPanel record={record} routineExerciseIds={[]} />);
  fireEvent.click(await screen.findByRole('button', { name: 'Explain my results' }));
  return screen.findByRole('button', { name: 'Listen' });
}

describe('AI coach Listen', () => {
  it('sends nothing while coaching audio is muted, says why, and plays after unmuting', async () => {
    h.settings = { ...h.settings, muted: true };
    fireEvent.click(await explained());
    await screen.findByText('Coaching audio is muted, so Listen did not send or play anything.');
    expect(ttsRequests()).toHaveLength(0);

    fireEvent.click(screen.getByRole('button', { name: 'Unmute and listen' }));
    expect(h.updates).toEqual([{ muted: false }]);
    await waitFor(() => expect(h.played).toBe(1));
    expect(ttsRequests()).toHaveLength(1);
    expect(screen.queryByText(/Coaching audio is muted/)).toBeNull();
  });

  it('sends nothing at volume 0 or with spoken coaching off', async () => {
    h.settings = { ...h.settings, volume: 0 };
    fireEvent.click(await explained());
    await screen.findByText('The coaching volume is set to 0, so Listen did not send or play anything.');
    expect(screen.getByRole('button', { name: 'Turn the volume up and listen' })).toBeTruthy();
    cleanup();

    h.settings = { ...h.settings, volume: 0.8, provider: 'none', voiceId: null };
    fireEvent.click(await explained());
    await screen.findByText(/Spoken coaching is turned off on this device/);
    expect(ttsRequests()).toHaveLength(0);
    expect(h.played).toBe(0);
  });

  it('uses the voice chosen in Settings when the server offers it', async () => {
    h.settings = { ...h.settings, provider: 'elevenlabs-pack', voiceId: 'roger' };
    fireEvent.click(await explained());
    await waitFor(() => expect(ttsRequests()).toHaveLength(1));
    expect(ttsRequests()[0]!.body).toMatchObject({ text: 'Your knees.', sig: 'sig-1', voiceId: ROGER });
    await waitFor(() => expect(h.played).toBe(1));
  });

  it('uses the server voice directly and falls back to the default for a device voice', async () => {
    h.settings = { ...h.settings, provider: 'elevenlabs', voiceId: SARAH };
    fireEvent.click(await explained());
    await waitFor(() => expect(ttsRequests()).toHaveLength(1));
    expect(ttsRequests()[0]!.body.voiceId).toBe(SARAH);
    cleanup();

    h.settings = { ...h.settings, provider: 'device', voiceId: null };
    fireEvent.click(await explained());
    await waitFor(() => expect(ttsRequests()).toHaveLength(2));
    expect(ttsRequests()[1]!.body).not.toHaveProperty('voiceId');
  });
});
