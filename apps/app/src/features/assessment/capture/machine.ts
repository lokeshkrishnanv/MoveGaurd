/**
 * Capture flow as an explicit state machine (pure reducer, unit-tested):
 * explain → requesting → (denied | no_camera | in_use | error) → initializing_camera → loading_model → setup
 * → countdown → recording ⇄ paused → interrupted → revalidating → finishing → done.
 * Any phase → blocked when the stored session can no longer be continued from this page (finished, discarded or
 * expired elsewhere, taken over by another tab).
 *
 * Rules (docs/ARCHITECTURE.md §5): recording only starts after the gate opens and the countdown completes;
 * an interruption always stops the camera and needs camera → model → gate → (user confirms) before recording
 * continues; tracking loss pauses automatically and resumes only after the gate passes again.
 */
import type { AssessmentType, InterruptionReason } from '@moveguard/core';
import type { CameraErrorInfo } from '../../../services/camera/types';

export type CapturePhase =
  | 'explain'
  | 'requesting'
  | 'denied'
  | 'no_camera'
  | 'in_use'
  | 'error'
  | 'initializing_camera'
  | 'loading_model'
  | 'setup'
  | 'countdown'
  | 'recording'
  | 'paused'
  | 'interrupted'
  | 'revalidating'
  | 'finishing'
  | 'done'
  | 'blocked';

/**
 * Why this page stopped: the stored session was finished, failed, discarded or expired, another tab or window took
 * it over, it belongs to another account, or it is no longer stored (same reasons as an unusable ?resume= link).
 */
export type SessionBlockReason =
  | 'missing'
  | 'wrong_type'
  | 'unavailable'
  | 'expired'
  | 'version_mismatch'
  | 'abandoned'
  | 'failed'
  | 'finished'
  | 'other_tab'
  | 'other_account';

export type PauseReason = 'user' | 'tracking_lost';
export type FinishReason = 'reps' | 'duration' | 'user';
/** Phase that the camera/model setup returns to, and that a cancelled countdown falls back to. */
export type GatePhase = 'setup' | 'revalidating' | 'paused';

export interface CaptureErrorState {
  source: 'camera' | 'model' | 'save';
  kind: string;
  detail: string;
}

export interface CaptureState {
  phase: CapturePhase;
  error: CaptureErrorState | null;
  pauseReason: PauseReason | null;
  interruption: InterruptionReason | null;
  /** recording has started at least once (a session exists in the store) */
  hasRecording: boolean;
  /** resuming after an interruption or from a stored session: the user confirms once the gate passes */
  needsConfirm: boolean;
  confirmed: boolean;
  /** the quality gate currently reports open (all required checks passed for 1.5 s) */
  gateOpen: boolean;
  /** where camera/model setup returns to */
  gatePhase: GatePhase;
  finishReason: FinishReason | null;
  /** set in the blocked phase */
  blocked: SessionBlockReason | null;
}

export type CaptureEvent =
  | { type: 'START_CAMERA' }
  | { type: 'CAMERA_READY' }
  | { type: 'CAMERA_FAILED'; error: CameraErrorInfo }
  | { type: 'VIDEO_READY'; modelReady: boolean }
  | { type: 'MODEL_READY' }
  | { type: 'MODEL_FAILED'; kind: string; detail: string }
  | { type: 'USE_MODEL' }
  | { type: 'SWITCH_CAMERA' }
  | { type: 'GATE_OPEN' }
  | { type: 'GATE_CLOSED' }
  | { type: 'CONFIRM_RESUME' }
  | { type: 'COUNTDOWN_DONE' }
  | { type: 'TRACKING_LOST' }
  | { type: 'PAUSE' }
  | { type: 'RESUME' }
  | { type: 'INTERRUPT'; reason: InterruptionReason }
  | { type: 'FINISH'; reason: FinishReason }
  | { type: 'SAVED' }
  | { type: 'SAVE_FAILED'; detail: string }
  | { type: 'BLOCKED'; reason: SessionBlockReason }
  | { type: 'RETRY' };

export function initialCaptureState(resuming = false): CaptureState {
  return {
    phase: 'explain',
    error: null,
    pauseReason: null,
    interruption: null,
    hasRecording: resuming,
    needsConfirm: resuming,
    confirmed: false,
    gateOpen: false,
    gatePhase: resuming ? 'revalidating' : 'setup',
    finishReason: null,
    blocked: null,
  };
}

const CAMERA_ERROR_PHASE: Record<string, CapturePhase> = { denied: 'denied', no_camera: 'no_camera', in_use: 'in_use' };

/** Phases in which a live camera feeds the pipeline. */
export const LIVE_PHASES: readonly CapturePhase[] = ['setup', 'countdown', 'recording', 'paused', 'revalidating'];
const INTERRUPTIBLE: readonly CapturePhase[] = ['initializing_camera', 'loading_model', ...LIVE_PHASES];
const GATE_PHASES: readonly CapturePhase[] = ['setup', 'revalidating'];

export function isLivePhase(phase: CapturePhase): boolean {
  return LIVE_PHASES.includes(phase);
}

export function isErrorPhase(phase: CapturePhase): boolean {
  return phase === 'denied' || phase === 'no_camera' || phase === 'in_use' || phase === 'error';
}

/**
 * Running is recorded in one continuous take: cadence spans first to last strike and step times would include the
 * gap, so a resumed run starts again instead of continuing (docs/ANALYSIS_SPEC.md §6, running).
 */
export function restartsTakeOnResume(type: AssessmentType): boolean {
  return type === 'running';
}

/** A recording with saved progress that leaving the page would interrupt. */
export function hasUnsavedRecording(s: CaptureState): boolean {
  return s.hasRecording && (s.phase === 'recording' || s.phase === 'paused' || s.phase === 'countdown' || s.phase === 'revalidating');
}

/**
 * Keep the screen on while the person sets up and records hands-free (camera start, checks, countdown,
 * recording, and the automatic tracking-lost pause). A user pause, an interruption, errors and finishing
 * release it.
 */
export function wantsScreenAwake(s: CaptureState): boolean {
  switch (s.phase) {
    case 'requesting':
    case 'initializing_camera':
    case 'loading_model':
    case 'setup':
    case 'countdown':
    case 'recording':
    case 'revalidating':
      return true;
    case 'paused':
      return s.pauseReason === 'tracking_lost';
    default:
      return false;
  }
}

function toCountdown(s: CaptureState, from: GatePhase): CaptureState {
  return { ...s, phase: 'countdown', gatePhase: from };
}

export function captureReducer(s: CaptureState, e: CaptureEvent): CaptureState {
  switch (e.type) {
    case 'START_CAMERA':
      return s.phase === 'explain' ? { ...s, phase: 'requesting', error: null } : s;

    case 'CAMERA_READY':
      return s.phase === 'requesting' ? { ...s, phase: 'initializing_camera' } : s;

    case 'CAMERA_FAILED': {
      if (s.phase !== 'requesting' && s.phase !== 'initializing_camera') return s;
      const phase = CAMERA_ERROR_PHASE[e.error.kind] ?? 'error';
      return { ...s, phase, gateOpen: false, error: { source: 'camera', kind: e.error.kind, detail: e.error.detail } };
    }

    case 'VIDEO_READY':
      if (s.phase !== 'initializing_camera') return s;
      return e.modelReady ? { ...s, phase: s.gatePhase === 'paused' ? 'revalidating' : s.gatePhase, gateOpen: false } : { ...s, phase: 'loading_model' };

    case 'MODEL_READY':
      return s.phase === 'loading_model' ? { ...s, phase: s.gatePhase === 'paused' ? 'revalidating' : s.gatePhase, gateOpen: false } : s;

    case 'MODEL_FAILED':
      if (s.phase !== 'loading_model' && !isLivePhase(s.phase)) return s;
      return { ...s, phase: 'error', gateOpen: false, error: { source: 'model', kind: e.kind, detail: e.detail } };

    // With reps already saved, recording continues only after the person confirms again (never straight from a
    // camera or model switch, e.g. after a user pause).
    case 'USE_MODEL':
      if (s.phase !== 'setup' && s.phase !== 'revalidating' && !(s.phase === 'paused' && s.pauseReason === 'user')) return s;
      return {
        ...s,
        phase: 'loading_model',
        gateOpen: false,
        gatePhase: s.hasRecording ? 'revalidating' : 'setup',
        needsConfirm: s.hasRecording,
        confirmed: false,
      };

    case 'SWITCH_CAMERA':
      if (s.phase !== 'setup' && s.phase !== 'revalidating' && s.phase !== 'paused' && s.phase !== 'countdown') return s;
      return {
        ...s,
        phase: 'requesting',
        gateOpen: false,
        gatePhase: s.hasRecording ? 'revalidating' : 'setup',
        needsConfirm: s.hasRecording,
        confirmed: false,
      };

    case 'GATE_OPEN': {
      const next = { ...s, gateOpen: true };
      if (GATE_PHASES.includes(s.phase)) {
        if (s.needsConfirm && !s.confirmed) return next;
        return toCountdown(next, s.phase as GatePhase);
      }
      if (s.phase === 'paused' && s.pauseReason === 'tracking_lost') return toCountdown(next, 'paused');
      return next;
    }

    case 'GATE_CLOSED':
      if (s.phase === 'countdown') return { ...s, phase: s.gatePhase, gateOpen: false };
      return s.gateOpen ? { ...s, gateOpen: false } : s;

    case 'CONFIRM_RESUME': {
      if (!GATE_PHASES.includes(s.phase)) return s;
      const next = { ...s, confirmed: true };
      return s.gateOpen ? toCountdown(next, s.phase as GatePhase) : next;
    }

    case 'COUNTDOWN_DONE':
      if (s.phase !== 'countdown') return s;
      return { ...s, phase: 'recording', hasRecording: true, pauseReason: null, interruption: null, needsConfirm: false, confirmed: false };

    case 'TRACKING_LOST':
      return s.phase === 'recording' ? { ...s, phase: 'paused', pauseReason: 'tracking_lost', gateOpen: false } : s;

    case 'PAUSE':
      if (s.phase === 'recording') return { ...s, phase: 'paused', pauseReason: 'user', gateOpen: false };
      if (s.phase === 'countdown') {
        return s.hasRecording ? { ...s, phase: 'paused', pauseReason: 'user', gateOpen: false } : { ...s, phase: 'setup', gateOpen: false };
      }
      if (s.phase === 'paused' && s.pauseReason === 'tracking_lost') return { ...s, pauseReason: 'user' };
      return s;

    case 'RESUME':
      if (s.phase === 'paused' && s.pauseReason === 'user') return { ...s, phase: 'revalidating', gateOpen: false, needsConfirm: false };
      if (s.phase === 'interrupted') {
        return {
          ...s,
          phase: 'requesting',
          gateOpen: false,
          gatePhase: s.hasRecording ? 'revalidating' : 'setup',
          needsConfirm: s.hasRecording,
          confirmed: false,
        };
      }
      return s;

    case 'INTERRUPT':
      if (!INTERRUPTIBLE.includes(s.phase)) return s;
      return { ...s, phase: 'interrupted', interruption: e.reason, gateOpen: false, pauseReason: null };

    case 'FINISH':
      if (s.phase === 'recording' || ((s.phase === 'paused' || s.phase === 'revalidating' || s.phase === 'countdown' || s.phase === 'interrupted') && s.hasRecording)) {
        return { ...s, phase: 'finishing', finishReason: e.reason, gateOpen: false };
      }
      return s;

    case 'SAVED':
      return s.phase === 'finishing' ? { ...s, phase: 'done' } : s;

    case 'SAVE_FAILED':
      return s.phase === 'finishing' ? { ...s, phase: 'error', error: { source: 'save', kind: 'save', detail: e.detail } } : s;

    case 'BLOCKED':
      // Terminal for this page: nothing is recorded or stored any more.
      if (s.phase === 'done' || s.phase === 'blocked') return s;
      return { ...s, phase: 'blocked', blocked: e.reason, gateOpen: false, pauseReason: null };

    case 'RETRY':
      if (!isErrorPhase(s.phase)) return s;
      if (s.error?.source === 'model') return { ...s, phase: 'loading_model', error: null };
      if (s.error?.source === 'save') return { ...s, phase: 'finishing', error: null };
      return { ...s, phase: 'requesting', error: null };

    default:
      return s;
  }
}
