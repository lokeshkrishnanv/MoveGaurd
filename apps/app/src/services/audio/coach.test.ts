import { beforeEach, describe, expect, it } from 'vitest';
import type { CoachingCue } from '@moveguard/core';
import { createAudioCoach, isDeviceOnlyCue, type AudioCoachDeps, type CueProvider, type CueSpeakContext } from './coach';
import { AudioBlockedError, AudioOutputError, OUTPUT_CHANGED_MESSAGE } from './errors';
import { AUDIO_SETTINGS_KEY } from './settings';

/** Fake provider: every speak stays "playing" until finished or aborted by the coach. */
function fakeProvider(name: string, log: string[], opts: { fail?: (cue: CoachingCue) => Error | null; has?: (id: string) => boolean } = {}) {
  const playing: { id: string; end: () => void }[] = [];
  const provider: CueProvider = {
    canSpeak: (id) => opts.has?.(id) ?? true,
    speak(cue, { signal }) {
      const err = opts.fail?.(cue);
      if (err) return Promise.reject(err);
      log.push(`${name}:start:${cue.id}`);
      return new Promise<void>((resolve) => {
        const end = () => {
          const i = playing.findIndex((p) => p.end === end);
          if (i >= 0) playing.splice(i, 1);
          resolve();
        };
        playing.push({ id: cue.id, end });
        signal.addEventListener('abort', () => {
          log.push(`${name}:abort:${cue.id}`);
          end();
        });
      });
    },
  };
  return { provider, playing, finishCurrent: () => playing[0]?.end() };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

function setup(extra: Partial<AudioCoachDeps> = {}) {
  const log: string[] = [];
  let clock = 1_000_000;
  const device = fakeProvider('device', log);
  const coach = createAudioCoach({
    providers: { device: device.provider },
    playSource: () => Promise.resolve(),
    storage: localStorage,
    now: () => clock,
    hasUserActivation: () => true,
    ...extra,
  });
  return { coach, log, device, advance: (ms: number) => (clock += ms) };
}

describe('AudioCoach queue', () => {
  beforeEach(() => localStorage.clear());

  it('plays one utterance at a time, highest priority first', async () => {
    const { coach, log, device } = setup();
    void coach.speakCue('knees_aligned'); // form 60, starts immediately
    void coach.speakCue('good_rep'); // encouragement 40
    void coach.speakCue('next_exercise'); // routine 55
    await flush();
    expect(log).toEqual(['device:start:knees_aligned']);
    expect(coach.getState()).toMatchObject({ speaking: true, current: 'knees_aligned' });
    device.finishCurrent();
    await flush();
    expect(log.at(-1)).toBe('device:start:next_exercise');
    device.finishCurrent();
    await flush();
    expect(log.at(-1)).toBe('device:start:good_rep');
    device.finishCurrent();
    await flush();
    expect(coach.getState()).toMatchObject({ speaking: false, current: null });
    expect(device.playing).toHaveLength(0);
  });

  it('lets a higher-priority cue interrupt, but not a lower one', async () => {
    const { coach, log, device } = setup();
    void coach.speakCue('knees_aligned');
    await flush();
    void coach.speakCue('good_rep', { interrupt: true }); // lower: queues
    await flush();
    expect(log).toEqual(['device:start:knees_aligned']);
    void coach.speakCue('tracking_lost', { interrupt: true }); // system 100
    await flush();
    expect(log).toEqual(['device:start:knees_aligned', 'device:abort:knees_aligned', 'device:start:tracking_lost']);
    expect(device.playing.map((p) => p.id)).toEqual(['tracking_lost']); // never two at once
  });

  it('drops dropIfBusy cues while busy and respects per-cue spacing', async () => {
    const { coach, log, device, advance } = setup();
    void coach.speakCue('next_exercise');
    await flush();
    await coach.speakCue('rep_1', { dropIfBusy: true }); // resolves at once: dropped
    device.finishCurrent();
    await flush();
    expect(log).toEqual(['device:start:next_exercise']);

    advance(500);
    await coach.speakCue('next_exercise'); // within 1.5 s spacing: dropped
    expect(log).toHaveLength(1);
    advance(2000);
    void coach.speakCue('next_exercise');
    await flush();
    expect(log.at(-1)).toBe('device:start:next_exercise');
  });

  it('expires queued cues that would play too late', async () => {
    const { coach, log, device, advance } = setup();
    void coach.speakCue('switch_sides');
    void coach.speakCue('knees_aligned'); // form cues wait at most 3 s
    await flush();
    advance(5000);
    device.finishCurrent();
    await flush();
    expect(log).toEqual(['device:start:switch_sides']);
  });

  it('ignores unknown cue ids, and stays silent when muted or locked', async () => {
    const { coach, log } = setup({ hasUserActivation: () => false });
    await coach.speakCue('not_a_cue');
    await coach.speakCue('good_rep');
    expect(log).toEqual([]);
    expect(coach.getState().needsUnlock).toBe(true);
    void coach.unlock();
    expect(coach.getState().needsUnlock).toBe(false);
    coach.updateSettings({ muted: true });
    await coach.speakCue('good_rep');
    expect(log).toEqual([]);
    expect(JSON.parse(localStorage.getItem(AUDIO_SETTINGS_KEY)!)).toMatchObject({ muted: true });
  });

  it('stop() clears the queue and the current utterance', async () => {
    const { coach, log } = setup();
    void coach.speakCue('next_exercise');
    void coach.speakCue('good_rep');
    await flush();
    coach.stop();
    await flush();
    expect(log).toEqual(['device:start:next_exercise', 'device:abort:next_exercise']);
    expect(coach.getState().speaking).toBe(false);
  });

  it('falls back from the voice pack to the device voice per cue', async () => {
    const log: string[] = [];
    const pack = fakeProvider('pack', log, { has: (id) => id !== 'good_rep', fail: (c) => (c.id === 'switch_sides' ? new Error('404') : null) });
    const { coach, device } = setup({ providers: { 'elevenlabs-pack': pack.provider, device: fakeProvider('device', log).provider } });
    coach.setAutoProvider('elevenlabs-pack', 'calm');
    void coach.speakCue('next_exercise');
    await flush();
    pack.finishCurrent();
    void coach.speakCue('good_rep'); // not in the pack
    void coach.speakCue('switch_sides'); // file missing
    await flush();
    expect(log).toEqual(['pack:start:next_exercise', 'device:start:switch_sides']);
    void device;
  });

  it('plays dynamic audio through the same queue without overlapping cues', async () => {
    const order: string[] = [];
    let endAudio: () => void = () => undefined;
    const { coach, log, device } = setup({
      playSource: () =>
        new Promise<void>((resolve) => {
          order.push('audio:start');
          endAudio = resolve;
        }),
    });
    void coach.playAudio(new Blob(['x']));
    void coach.speakCue('knees_aligned'); // form 60 < audio 70: waits
    await flush();
    expect(order).toEqual(['audio:start']);
    expect(log).toEqual([]);
    endAudio();
    await flush();
    expect(log).toEqual(['device:start:knees_aligned']);
    void device;
  });

  it('stops and asks for a tap when the audio output is lost', async () => {
    const log: string[] = [];
    const broken = fakeProvider('device', log, { fail: () => new AudioOutputError() });
    const { coach } = setup({ providers: { device: broken.provider } });
    await coach.speakCue('next_exercise');
    await flush();
    expect(coach.getState()).toMatchObject({ error: OUTPUT_CHANGED_MESSAGE, needsUnlock: true, speaking: false });
    void coach.unlock();
    expect(coach.getState()).toMatchObject({ error: null, needsUnlock: false });
  });

  it('flags needsUnlock when the browser blocks playback', async () => {
    const log: string[] = [];
    const blocked = fakeProvider('device', log, { fail: () => new AudioBlockedError() });
    const { coach } = setup({ providers: { device: blocked.provider } });
    await coach.speakCue('next_exercise');
    await flush();
    expect(coach.getState().needsUnlock).toBe(true);
  });

  it('keeps an explicit provider choice over the automatic default', () => {
    const { coach } = setup();
    coach.updateSettings({ provider: 'device', voiceId: 'voice-a' });
    coach.setAutoProvider('elevenlabs-pack', 'calm');
    expect(coach.getState().settings).toMatchObject({ provider: 'device', voiceId: 'voice-a' });
  });
});

describe('device-voice-only cues', () => {
  beforeEach(() => localStorage.clear());

  /** Records who spoke what, and with which volume and voice; every speak finishes at once. */
  function recording(name: string, log: string[], ctxs: CueSpeakContext[], available = true): CueProvider {
    return {
      canSpeak: () => available,
      speak(cue, ctx) {
        log.push(`${name}:${cue.id}`);
        ctxs.push(ctx);
        return Promise.resolve();
      },
    };
  }

  it('marks rest_over as device-only in the catalogue', () => {
    expect(isDeviceOnlyCue('rest_over')).toBe(true);
    expect(isDeviceOnlyCue('next_exercise')).toBe(false);
  });

  it('speaks a device-only cue with the device voice, never the voice pack or server voices, at the chosen volume', async () => {
    const log: string[] = [];
    const ctxs: CueSpeakContext[] = [];
    const { coach } = setup({
      providers: {
        elevenlabs: recording('server', log, []),
        'elevenlabs-pack': recording('pack', log, []), // claims every cue: it must still not be asked
        device: recording('device', log, ctxs),
      },
    });
    coach.updateSettings({ provider: 'elevenlabs', voiceId: 'server-voice', volume: 0.35 });
    await coach.speakCue('rest_over');
    await flush();
    coach.updateSettings({ provider: 'elevenlabs-pack', voiceId: 'calm' });
    await coach.speakCue('next_exercise'); // a pack cue still uses the pack
    await flush();
    expect(log).toEqual(['device:rest_over', 'pack:next_exercise']);
    expect(ctxs[0]).toMatchObject({ volume: 0.35, voiceId: null }); // the device's default voice, not the server voice id
  });

  it('uses the chosen device voice, and stays silent when spoken cues are off', async () => {
    const log: string[] = [];
    const ctxs: CueSpeakContext[] = [];
    const { coach, advance } = setup({ providers: { device: recording('device', log, ctxs) } });
    coach.updateSettings({ provider: 'device', voiceId: 'voice-b' });
    await coach.speakCue('rest_over');
    await flush();
    expect(ctxs[0]?.voiceId).toBe('voice-b');
    advance(10_000);
    coach.updateSettings({ muted: true });
    await coach.speakCue('rest_over');
    coach.updateSettings({ muted: false, volume: 0 });
    await coach.speakCue('rest_over');
    await flush();
    expect(log).toEqual(['device:rest_over']);
  });

  it('skips a device-only cue quietly where speech synthesis is unavailable', async () => {
    const log: string[] = [];
    const { coach } = setup({
      providers: { 'elevenlabs-pack': recording('pack', log, []), device: recording('device', log, [], false) },
    });
    coach.setAutoProvider('elevenlabs-pack', 'calm');
    const states: boolean[] = [];
    coach.subscribe((s) => states.push(s.speaking));
    await coach.speakCue('rest_over');
    await flush();
    expect(log).toEqual([]);
    expect(states).not.toContain(true); // never even queued
    expect(coach.getState()).toMatchObject({ speaking: false, error: null, needsUnlock: false });
    // the queue carries on normally afterwards
    await coach.speakCue('next_exercise');
    await flush();
    expect(log).toEqual(['pack:next_exercise']);
  });
});
