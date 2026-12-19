/** User-facing copy for the capture screen (plain, specific, honest; pure helpers are unit-tested). */
import type { AssessmentType, InterruptionReason, LiveRejectReason, QualityCheckId, QualityStatus } from '@moveguard/core';
import type { SessionBlockReason } from './machine';

/**
 * Why the live counter followed a movement but did not count it, shown under the rep count while recording. The
 * analysis applies the same rules, so a movement that is not counted here is not measured afterwards either.
 */
export function rejectedMoveCopy(type: AssessmentType, reason: LiveRejectReason): string {
  if (reason === 'next_jump_too_soon') return 'That landing went straight into another jump, so it was not counted. Hold each landing for about two seconds.';
  return type === 'single_leg_squat'
    ? 'Both feet left the floor, so that one was not counted. Keep your standing foot on the floor.'
    : 'Your feet left the floor, so that one was not counted. Keep your heels down and squat without jumping.';
}

export const PRIVACY_LINE = 'MoveGuard uses your camera to track 33 body landmarks on this device. Video is not recorded or uploaded.';

export const CHECK_LABELS: Record<QualityCheckId, string> = {
  person_present: 'Person in view',
  full_body: 'Whole body visible',
  distance: 'Distance',
  view_angle: 'Camera angle',
  framing: 'Position in frame',
  lighting: 'Lighting',
  occlusion: 'Legs unobstructed',
  camera_motion: 'Camera steady',
  stability: 'Holding still',
};

export const STATUS_WORD: Record<QualityStatus, string> = {
  pass: 'Passed',
  warn: 'Warning',
  fail: 'Needs fixing',
  pending: 'Checking',
};

export function repsSaved(n: number): string {
  if (n <= 0) return 'No reps were completed yet.';
  return `Your ${n} completed rep${n === 1 ? ' is' : 's are'} saved.`;
}

export function interruptionCopy(reason: InterruptionReason | null, reps: number): { title: string; body: string } {
  const saved = repsSaved(reps);
  switch (reason) {
    case 'camera_ended':
    case 'device_removed':
    case 'permission_revoked':
    case 'camera_muted':
      return {
        title: 'Assessment paused',
        body: `Assessment paused because the camera became unavailable. ${saved}`,
      };
    case 'visibility_hidden':
    case 'page_hidden':
      return {
        title: 'Assessment paused',
        body: `The camera stopped while MoveGuard was in the background. Nothing was measured in the meantime. ${saved}`,
      };
    case 'error':
      return {
        title: 'Tracking stopped',
        body: `The movement model hit an error, so the assessment was paused. ${saved}`,
      };
    default:
      return { title: 'Assessment paused', body: saved };
  }
}

/** Why a session cannot be continued (unusable ?resume= link, or a stale or second tab). */
export const BLOCKED_COPY: Record<SessionBlockReason, { title: string; body: string }> = {
  missing: { title: 'This session is not on this device', body: 'It may have been discarded or recorded in another browser. Start a fresh assessment instead.' },
  wrong_type: { title: 'This session belongs to another assessment', body: 'Open it from the list of unfinished sessions, or start a fresh assessment.' },
  expired: {
    title: 'This session has expired',
    body: 'Sessions older than 72 hours cannot be continued, because your movement may have changed since then. Start a fresh assessment.',
  },
  version_mismatch: {
    title: 'This session needs a fresh start',
    body: 'The assessment protocol was updated since this session was recorded, so the reps cannot be combined. Start a fresh assessment.',
  },
  abandoned: { title: 'This session was discarded', body: 'Start a fresh assessment instead.' },
  failed: {
    title: 'This recording could not be analysed',
    body: 'Nothing more can be recorded into it. You can try the analysis again from your unfinished sessions, or start a fresh assessment.',
  },
  finished: {
    title: 'This assessment is already finished',
    body: 'It was finished in another tab or window, so nothing more is recorded here. Your saved reps are kept.',
  },
  other_tab: {
    title: 'This session continued in another tab',
    body: 'Another tab or window took over this session, so this page stopped to keep the recording intact. Continue in the other tab, or start a fresh assessment.',
  },
  other_account: {
    title: 'This session belongs to another account',
    body: 'The signed-in account changed, so this recording stopped. Sign in with the account that started it, or start a fresh assessment.',
  },
  unavailable: { title: 'Saved sessions could not be read', body: 'Your browser blocked access to stored data. Start a fresh assessment instead.' },
};

/** Running is one continuous take: what resuming means (shown before and after a resume). */
export const RUN_RESTART_NOTE = 'When you resume, the run starts again from the beginning, because running is recorded in one continuous take.';
export const RUN_RESTARTED = 'The run started again from the beginning, because running is recorded in one continuous take.';

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function confidenceLevel(value: number): 'High' | 'Medium' | 'Low' {
  if (value >= 0.8) return 'High';
  if (value >= 0.6) return 'Medium';
  return 'Low';
}
