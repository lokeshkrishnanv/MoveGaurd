import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { getProtocol, type AssessmentType, type QualityCheckResult, type QualityReport } from '@moveguard/core';
import { OUTPUT_CHANGED_MESSAGE } from '../../../services/audio/errors';
import type { AudioCoach, AudioCoachState } from '../../../services/audio/types';
import { MemorySessionStore } from '../../../services/session';
import { CaptureController, type CaptureSnapshot } from './controller';
import { rejectedMoveCopy } from './copy';
import { LiveView } from './LiveView';
import { captureReducer, initialCaptureState, type CaptureEvent, type CaptureState } from './machine';

beforeAll(() => {
  window.matchMedia ??= ((query: string) =>
    ({ matches: false, media: query, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {}, onchange: null, dispatchEvent: () => false }) as unknown as MediaQueryList);
  HTMLCanvasElement.prototype.getContext = (() => null) as unknown as HTMLCanvasElement['getContext'];
});
afterEach(() => cleanup());

const run = (s: CaptureState, ...events: CaptureEvent[]): CaptureState => events.reduce(captureReducer, s);
const setupState = (): CaptureState =>
  run(initialCaptureState(), { type: 'START_CAMERA' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true });
const recordingState = (): CaptureState => run(setupState(), { type: 'GATE_OPEN' }, { type: 'COUNTDOWN_DONE' });

function makeSnapshot(patch: Partial<CaptureSnapshot> = {}, type: AssessmentType = 'squat'): CaptureSnapshot {
  const protocol = getProtocol(type);
  return {
    state: setupState(),
    protocol,
    clientSessionId: 'session-1',
    camera: { width: 1280, height: 720, mirrored: true, facing: 'user', deviceId: 'cam-1', label: 'Camera', frameRate: 30 },
    devices: [],
    modelVariant: 'full',
    modelProgress: null,
    quality: null,
    tracking: null,
    passingForMs: 0,
    countdownRemainingMs: null,
    completedReps: 0,
    requiredReps: protocol.requiredReps,
    recordingMs: 0,
    maxDurationMs: protocol.maxDurationSec * 1000,
    targetMs: null,
    completing: false,
    movementHint: null,
    lastCue: null,
    lowBattery: null,
    lowFps: null,
    geometryMismatch: false,
    runRestarted: false,
    audio: { available: true, muted: false, needsUnlock: false, error: null },
    screenAwake: 'held',
    saveWarning: null,
    perf: { fps: 30, latencyMs: 20, delegate: 'GPU', frames: 0 },
    ...patch,
  };
}

function fakeController(): CaptureController & Record<string, ReturnType<typeof vi.fn>> {
  const fns = ['attachVideo', 'attachOverlay', 'unlockAudio', 'pause', 'resume', 'confirmResume', 'repeatCue', 'toggleMute', 'switchCamera', 'useModel'];
  return Object.fromEntries(fns.map((f) => [f, vi.fn()])) as unknown as CaptureController & Record<string, ReturnType<typeof vi.fn>>;
}

function renderLive(snap: CaptureSnapshot, controller = fakeController()) {
  render(<LiveView controller={controller} snap={snap} onExit={() => undefined} onStop={() => undefined} onStartFresh={() => undefined} />);
  return controller;
}

describe('LiveView audio recovery', () => {
  it('offers "Resume coaching" when the audio output changed, and it reinitialises audio', () => {
    const c = renderLive(makeSnapshot({ state: recordingState(), audio: { available: true, muted: false, needsUnlock: true, error: OUTPUT_CHANGED_MESSAGE } }));
    expect(screen.getByText(OUTPUT_CHANGED_MESSAGE)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Resume coaching' }));
    expect(c.unlockAudio).toHaveBeenCalledTimes(1);
  });

  it('offers "Resume coaching" when the browser paused audio during setup (alarm, call, Siri)', () => {
    renderLive(makeSnapshot({ audio: { available: true, muted: false, needsUnlock: true, error: null } }));
    expect(screen.getByText('Voice coaching is paused.')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Resume coaching' })).toBeTruthy();
  });

  it('stays quiet when the person muted coaching or audio works', () => {
    renderLive(makeSnapshot({ audio: { available: true, muted: true, needsUnlock: true, error: null } }));
    expect(screen.queryByRole('button', { name: 'Resume coaching' })).toBeNull();
    cleanup();
    renderLive(makeSnapshot());
    expect(screen.queryByRole('button', { name: 'Resume coaching' })).toBeNull();
  });
});

describe('LiveView movements that were not counted', () => {
  it('says why while recording, as a status message, and not in other phases', () => {
    const text = rejectedMoveCopy('jump_landing', 'next_jump_too_soon');
    renderLive(makeSnapshot({ state: recordingState(), movementHint: text }, 'jump_landing'));
    expect(screen.getByText(text).getAttribute('role')).toBe('status');
    cleanup();
    renderLive(makeSnapshot({ movementHint: text }, 'jump_landing'));
    expect(screen.queryByText(text)).toBeNull();
  });

  it('never shows more reps than requested while the last one is being finished', () => {
    renderLive(makeSnapshot({ state: recordingState(), completedReps: 4, completing: true }, 'jump_landing'));
    expect(document.querySelector('.cap-reps__count')!.textContent).toBe('3 of 3');
    expect(screen.getByText('All reps recorded. Finishing…')).toBeTruthy();
  });

  it('words the reason for each assessment in plain language', () => {
    expect(rejectedMoveCopy('jump_landing', 'next_jump_too_soon')).toBe(
      'That landing went straight into another jump, so it was not counted. Hold each landing for about two seconds.',
    );
    expect(rejectedMoveCopy('squat', 'left_floor')).toMatch(/^Your feet left the floor, so that one was not counted\. Keep your heels down/);
    expect(rejectedMoveCopy('single_leg_squat', 'left_floor')).toMatch(/standing foot on the floor/);
    for (const [type, reason] of [['jump_landing', 'next_jump_too_soon'], ['squat', 'left_floor'], ['single_leg_squat', 'left_floor']] as const) {
      expect(rejectedMoveCopy(type, reason)).not.toMatch(/—/);
    }
  });
});

function report(checks: QualityCheckResult[]): QualityReport {
  const primary = checks.find((c) => c.required && c.status === 'fail');
  return { checks, allRequiredPass: !primary, detectedView: 'frontal', ...(primary ? { primaryIssue: primary } : {}) };
}
const pass = (id: QualityCheckResult['id']): QualityCheckResult => ({ id, status: 'pass', required: true, message: 'OK' });

describe('LiveView quality fixes', () => {
  it('shows how to fix a warning when no check is failing', () => {
    const quality = report([
      pass('person_present'),
      pass('full_body'),
      { id: 'lighting', status: 'warn', required: true, message: 'Strong light behind you', fix: 'Turn so the light is in front of you.' },
    ]);
    renderLive(makeSnapshot({ quality }));
    expect(screen.getByText('Required checks passed')).toBeTruthy();
    // in the guidance panel and in the checklist row
    expect(screen.getAllByText(/Turn so the light is in front of you\./)).toHaveLength(2);
  });

  it('shows the fix of every failing check in the checklist, not only the first', () => {
    const quality = report([
      pass('person_present'),
      { id: 'distance', status: 'fail', required: true, message: "You're too close to the camera", fix: 'Step back about one step.' },
      { id: 'lighting', status: 'fail', required: true, message: "It's too dark", fix: 'Turn on a light or face a window.' },
    ]);
    renderLive(makeSnapshot({ quality }));
    expect(screen.getAllByText('Step back about one step.')).toHaveLength(2); // primary issue + checklist
    expect(screen.getByText('Turn on a light or face a window.')).toBeTruthy(); // secondary failure
    expect(screen.queryByText('Required checks passed')).toBeNull();
  });
});

describe('LiveView running takes', () => {
  it('explains before resuming that the run starts again, and after the restart', () => {
    const paused = captureReducer(recordingState(), { type: 'PAUSE' });
    renderLive(makeSnapshot({ state: paused, completedReps: 9 }, 'running'));
    expect(screen.getByText(/run starts again from the beginning/)).toBeTruthy();
    cleanup();
    renderLive(makeSnapshot({ state: recordingState(), runRestarted: true }, 'running'));
    expect(screen.getByText(/The run started again from the beginning/)).toBeTruthy();
    cleanup();
    // other assessments keep their reps
    renderLive(makeSnapshot({ state: paused, completedReps: 3 }));
    expect(screen.getByText(/Your 3 completed reps are saved/)).toBeTruthy();
  });
});

describe('LiveView body-position guide', () => {
  it('shows a front-facing guide for the squat and a side-on guide for running, then a check once the angle passes', () => {
    const { container } = render(<LiveView controller={fakeController()} snap={makeSnapshot()} onExit={() => undefined} onStop={() => undefined} onStartFresh={() => undefined} />);
    expect(container.querySelector('.cap-pose')?.getAttribute('data-view')).toBe('frontal');
    expect(screen.getByText('Face the camera, feet about shoulder-width apart')).toBeTruthy();
    cleanup();
    const running = render(<LiveView controller={fakeController()} snap={makeSnapshot({}, 'running')} onExit={() => undefined} onStop={() => undefined} onStartFresh={() => undefined} />);
    expect(running.container.querySelector('.cap-pose')?.getAttribute('data-view')).toBe('sagittal');
    expect(screen.getByText('Stand side-on to the camera')).toBeTruthy();
    cleanup();
    renderLive(makeSnapshot({ quality: report([pass('person_present'), pass('view_angle')]) }, 'running'));
    expect(screen.getByText('Side-on to the camera')).toBeTruthy();
  });

  it('is not drawn while recording', () => {
    const { container } = render(<LiveView controller={fakeController()} snap={makeSnapshot({ state: recordingState() })} onExit={() => undefined} onStop={() => undefined} onStartFresh={() => undefined} />);
    expect(container.querySelector('.cap-pose')).toBeNull();
  });
});

describe('LiveView screen wake lock note', () => {
  it('asks to turn off auto-lock only when the screen cannot be kept on', () => {
    renderLive(makeSnapshot({ screenAwake: 'unavailable' }));
    expect(screen.getByText(/cannot keep the screen on/)).toBeTruthy();
    cleanup();
    renderLive(makeSnapshot({ screenAwake: 'held' }));
    expect(screen.queryByText(/cannot keep the screen on/)).toBeNull();
  });
});

/** Coach stand-in in the "output changed" state; unlock() clears it like the real coach. */
function fakeCoach(initial: Partial<AudioCoachState>) {
  let state: AudioCoachState = {
    settings: { muted: false, volume: 1, provider: 'device', voiceId: null },
    speaking: false,
    current: null,
    error: null,
    needsUnlock: false,
    ...initial,
  };
  const listeners = new Set<(s: AudioCoachState) => void>();
  const coach = {
    getState: () => state,
    subscribe: (l: (s: AudioCoachState) => void) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    unlock: vi.fn(async () => {
      state = { ...state, needsUnlock: false, error: null };
      for (const l of listeners) l(state);
    }),
    speakCue: vi.fn(async () => undefined),
    stop: vi.fn(),
    updateSettings: vi.fn((patch: Partial<AudioCoachState['settings']>) => {
      state = { ...state, settings: { ...state.settings, ...patch } };
    }),
  };
  return coach;
}

describe('CaptureController audio recovery', () => {
  it('unlockAudio() reinitialises the coach and clears the interruption from the snapshot', () => {
    const coach = fakeCoach({ needsUnlock: true, error: OUTPUT_CHANGED_MESSAGE });
    const controller = new CaptureController({
      type: 'squat',
      painReported: false,
      store: new MemorySessionStore(),
      coach: coach as unknown as AudioCoach,
      wakeLock: undefined,
      onDone: () => undefined,
    });
    controller.mount();
    expect(controller.getSnapshot().audio).toMatchObject({ error: OUTPUT_CHANGED_MESSAGE, needsUnlock: true });
    controller.unlockAudio();
    expect(coach.unlock).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().audio).toMatchObject({ error: null, needsUnlock: false });
    // other taps on the camera screen also reinitialise audio
    controller.repeatCue();
    controller.toggleMute(); // mute: no unlock needed
    controller.toggleMute(); // unmute: unlock
    expect(coach.unlock).toHaveBeenCalledTimes(3);
    controller.unmount();
  });
});
