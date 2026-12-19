import { describe, expect, it } from 'vitest';
import { captureReducer, hasUnsavedRecording, initialCaptureState, wantsScreenAwake, type CaptureEvent, type CaptureState } from './machine';

const run = (s: CaptureState, ...events: CaptureEvent[]): CaptureState => events.reduce(captureReducer, s);
const toSetup = (s = initialCaptureState()): CaptureState =>
  run(s, { type: 'START_CAMERA' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: false }, { type: 'MODEL_READY' });
const toRecording = (): CaptureState => run(toSetup(), { type: 'GATE_OPEN' }, { type: 'COUNTDOWN_DONE' });

describe('capture state machine', () => {
  it('walks the happy path explain → … → done', () => {
    let s = initialCaptureState();
    expect(s.phase).toBe('explain');
    s = run(s, { type: 'START_CAMERA' });
    expect(s.phase).toBe('requesting');
    s = run(s, { type: 'CAMERA_READY' });
    expect(s.phase).toBe('initializing_camera');
    s = run(s, { type: 'VIDEO_READY', modelReady: false });
    expect(s.phase).toBe('loading_model');
    s = run(s, { type: 'MODEL_READY' });
    expect(s.phase).toBe('setup');
    s = run(s, { type: 'GATE_OPEN' });
    expect(s.phase).toBe('countdown');
    s = run(s, { type: 'COUNTDOWN_DONE' });
    expect(s.phase).toBe('recording');
    expect(s.hasRecording).toBe(true);
    s = run(s, { type: 'FINISH', reason: 'reps' });
    expect(s.phase).toBe('finishing');
    s = run(s, { type: 'SAVED' });
    expect(s.phase).toBe('done');
  });

  it('skips model loading when the model is already ready', () => {
    const s = run(initialCaptureState(), { type: 'START_CAMERA' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true });
    expect(s.phase).toBe('setup');
  });

  it('maps camera errors to their own states and retries the camera', () => {
    const fail = (kind: string): CaptureState =>
      run(initialCaptureState(), { type: 'START_CAMERA' }, { type: 'CAMERA_FAILED', error: { kind: kind as never, name: 'X', detail: '' } });
    expect(fail('denied').phase).toBe('denied');
    expect(fail('no_camera').phase).toBe('no_camera');
    expect(fail('in_use').phase).toBe('in_use');
    expect(fail('insecure').phase).toBe('error');
    expect(run(fail('denied'), { type: 'RETRY' }).phase).toBe('requesting');
  });

  it('retries the model (not the camera) after a model failure', () => {
    let s = run(initialCaptureState(), { type: 'START_CAMERA' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: false });
    s = run(s, { type: 'MODEL_FAILED', kind: 'offline', detail: 'x' });
    expect(s.phase).toBe('error');
    expect(s.error?.source).toBe('model');
    expect(run(s, { type: 'RETRY' }).phase).toBe('loading_model');
  });

  it('never records before the gate opens and the countdown completes', () => {
    const setup = toSetup();
    expect(run(setup, { type: 'COUNTDOWN_DONE' }).phase).toBe('setup');
    const countdown = run(setup, { type: 'GATE_OPEN' });
    // a required check failing during the countdown cancels it
    expect(run(countdown, { type: 'GATE_CLOSED' }).phase).toBe('setup');
  });

  it('pauses automatically on tracking loss and resumes only after the gate passes again', () => {
    let s = run(toRecording(), { type: 'TRACKING_LOST' });
    expect(s.phase).toBe('paused');
    expect(s.pauseReason).toBe('tracking_lost');
    expect(run(s, { type: 'COUNTDOWN_DONE' }).phase).toBe('paused');
    s = run(s, { type: 'GATE_OPEN' });
    expect(s.phase).toBe('countdown');
    expect(run(s, { type: 'GATE_CLOSED' }).phase).toBe('paused');
    expect(run(s, { type: 'COUNTDOWN_DONE' }).phase).toBe('recording');
  });

  it('user pause needs an explicit resume, then revalidation', () => {
    let s = run(toRecording(), { type: 'PAUSE' });
    expect(s).toMatchObject({ phase: 'paused', pauseReason: 'user' });
    expect(run(s, { type: 'GATE_OPEN' }).phase).toBe('paused');
    s = run(s, { type: 'RESUME' });
    expect(s.phase).toBe('revalidating');
    s = run(s, { type: 'GATE_OPEN' });
    expect(s.phase).toBe('countdown');
  });

  it('an interruption stops recording; resume re-acquires the camera, revalidates and needs confirmation', () => {
    let s = run(toRecording(), { type: 'INTERRUPT', reason: 'visibility_hidden' });
    expect(s).toMatchObject({ phase: 'interrupted', interruption: 'visibility_hidden', hasRecording: true });
    expect(run(s, { type: 'COUNTDOWN_DONE' }).phase).toBe('interrupted');
    s = run(s, { type: 'RESUME' });
    expect(s.phase).toBe('requesting');
    s = run(s, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true });
    expect(s.phase).toBe('revalidating');
    s = run(s, { type: 'GATE_OPEN' });
    expect(s.phase).toBe('revalidating'); // waits for the user
    s = run(s, { type: 'CONFIRM_RESUME' });
    expect(s.phase).toBe('countdown');
    s = run(s, { type: 'COUNTDOWN_DONE' });
    expect(s).toMatchObject({ phase: 'recording', needsConfirm: false, interruption: null });
  });

  it('confirming before the gate opens starts the countdown as soon as it opens', () => {
    let s = run(initialCaptureState(true), { type: 'START_CAMERA' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true });
    expect(s.phase).toBe('revalidating');
    s = run(s, { type: 'CONFIRM_RESUME' });
    expect(s.phase).toBe('revalidating');
    expect(run(s, { type: 'GATE_OPEN' }).phase).toBe('countdown');
  });

  it('interruptions during setup or model loading are handled; explain and finishing ignore them', () => {
    expect(run(toSetup(), { type: 'INTERRUPT', reason: 'camera_ended' }).phase).toBe('interrupted');
    expect(run(initialCaptureState(), { type: 'INTERRUPT', reason: 'camera_ended' }).phase).toBe('explain');
    const finishing = run(toRecording(), { type: 'FINISH', reason: 'reps' });
    expect(run(finishing, { type: 'INTERRUPT', reason: 'visibility_hidden' }).phase).toBe('finishing');
    // without a recording, resume goes back to plain setup
    const s = run(toSetup(), { type: 'INTERRUPT', reason: 'visibility_hidden' }, { type: 'RESUME' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true });
    expect(s.phase).toBe('setup');
  });

  it('finish is only possible once something was recorded; save failures can be retried', () => {
    expect(run(toSetup(), { type: 'FINISH', reason: 'user' }).phase).toBe('setup');
    let s = run(toRecording(), { type: 'PAUSE' }, { type: 'FINISH', reason: 'user' });
    expect(s.phase).toBe('finishing');
    s = run(s, { type: 'SAVE_FAILED', detail: 'quota' });
    expect(s).toMatchObject({ phase: 'error', error: { source: 'save' } });
    expect(run(s, { type: 'RETRY' }).phase).toBe('finishing');
  });

  it('flags recordings that leaving would interrupt', () => {
    expect(hasUnsavedRecording(toSetup())).toBe(false);
    expect(hasUnsavedRecording(toRecording())).toBe(true);
    expect(hasUnsavedRecording(run(toRecording(), { type: 'PAUSE' }))).toBe(true);
  });

  it('stops for good when the stored session cannot be continued from this page', () => {
    for (const s of [initialCaptureState(true), toSetup(), toRecording(), run(toRecording(), { type: 'PAUSE' }), run(toRecording(), { type: 'INTERRUPT', reason: 'page_hidden' })]) {
      const blocked = run(s, { type: 'BLOCKED', reason: 'other_tab' });
      expect(blocked).toMatchObject({ phase: 'blocked', blocked: 'other_tab', gateOpen: false });
      // terminal: nothing resumes, records or finishes from here
      for (const e of [{ type: 'RESUME' }, { type: 'START_CAMERA' }, { type: 'GATE_OPEN' }, { type: 'FINISH', reason: 'user' }, { type: 'RETRY' }] as CaptureEvent[]) {
        expect(run(blocked, e).phase).toBe('blocked');
      }
      expect(hasUnsavedRecording(blocked)).toBe(false);
      expect(wantsScreenAwake(blocked)).toBe(false);
    }
    const done = run(toRecording(), { type: 'FINISH', reason: 'reps' }, { type: 'SAVED' });
    expect(run(done, { type: 'BLOCKED', reason: 'finished' }).phase).toBe('done');
  });

  it('never resumes recording after a camera or model switch without the person confirming', () => {
    for (const e of [{ type: 'SWITCH_CAMERA' }, { type: 'USE_MODEL' }] as CaptureEvent[]) {
      let s = run(toRecording(), { type: 'PAUSE' }, e);
      s = run(s, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true }, { type: 'MODEL_READY' });
      expect(s.phase).toBe('revalidating');
      s = run(s, { type: 'GATE_OPEN' });
      expect(s.phase).toBe('revalidating'); // waits for "Continue assessment"
      expect(run(s, { type: 'CONFIRM_RESUME' }).phase).toBe('countdown');
    }
    // before anything was recorded a switch simply returns to setup
    const setup = run(toSetup(), { type: 'SWITCH_CAMERA' }, { type: 'CAMERA_READY' }, { type: 'VIDEO_READY', modelReady: true });
    expect(run(setup, { type: 'GATE_OPEN' }).phase).toBe('countdown');
  });

  it('keeps the screen awake during hands-free setup and recording only', () => {
    expect(wantsScreenAwake(initialCaptureState())).toBe(false);
    expect(wantsScreenAwake(run(initialCaptureState(), { type: 'START_CAMERA' }))).toBe(true);
    expect(wantsScreenAwake(toSetup())).toBe(true);
    expect(wantsScreenAwake(run(toSetup(), { type: 'GATE_OPEN' }))).toBe(true);
    expect(wantsScreenAwake(toRecording())).toBe(true);
    // the automatic tracking-lost pause is still hands-free; a user pause lets the screen sleep
    expect(wantsScreenAwake(run(toRecording(), { type: 'TRACKING_LOST' }))).toBe(true);
    expect(wantsScreenAwake(run(toRecording(), { type: 'PAUSE' }))).toBe(false);
    expect(wantsScreenAwake(run(toRecording(), { type: 'INTERRUPT', reason: 'visibility_hidden' }))).toBe(false);
    expect(wantsScreenAwake(run(toRecording(), { type: 'FINISH', reason: 'reps' }))).toBe(false);
    // returning from an interruption asks again once the camera restarts
    expect(wantsScreenAwake(run(toRecording(), { type: 'INTERRUPT', reason: 'visibility_hidden' }, { type: 'RESUME' }))).toBe(true);
  });
});
