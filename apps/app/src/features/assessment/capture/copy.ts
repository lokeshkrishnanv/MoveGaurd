/** User-facing copy for the capture screen (plain, specific, honest; pure helpers are unit-tested). */
import type { InterruptionReason, QualityCheckId, QualityStatus } from '@moveguard/core';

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

export function formatClock(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export function confidenceLevel(value: number): 'High' | 'Medium' | 'Low' {
  if (value >= 0.8) return 'High';
  if (value >= 0.6) return 'Medium';
  return 'Low';
}
