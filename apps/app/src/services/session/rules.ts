/** Pure session rules (docs/ARCHITECTURE.md §5): which sessions can resume, which must restart, and why. */
import { PROTOCOL_VERSION, type PoseFrame, type RepSegment, type SessionCheckpoint, type SessionStatus } from '@moveguard/core';
import { SESSION_MAX_AGE_MS } from './types';

export const UNFINISHED_STATUSES: readonly SessionStatus[] = ['setup', 'ready', 'recording', 'paused', 'interrupted', 'processing'];
export const RESUMABLE_STATUSES: readonly SessionStatus[] = ['setup', 'ready', 'recording', 'paused', 'interrupted'];

export type RecoveryState =
  | 'resumable'
  | 'expired'
  | 'version_mismatch'
  | 'processing'
  | 'completed'
  | 'abandoned'
  | 'failed';

export function isUnfinished(status: SessionStatus): boolean {
  return UNFINISHED_STATUSES.includes(status);
}

export function sessionAgeMs(cp: Pick<SessionCheckpoint, 'startedAt'>, now: number = Date.now()): number {
  const started = Date.parse(cp.startedAt);
  return Number.isFinite(started) ? Math.max(0, now - started) : Number.POSITIVE_INFINITY;
}

export function isExpired(cp: Pick<SessionCheckpoint, 'startedAt'>, now: number = Date.now(), maxAgeMs = SESSION_MAX_AGE_MS): boolean {
  return sessionAgeMs(cp, now) > maxAgeMs;
}

/** What may happen to a stored session now. Processing/completed sessions route onwards (duplicate prevention). */
export function recoveryState(cp: SessionCheckpoint, now: number = Date.now()): RecoveryState {
  if (cp.status === 'completed') return 'completed';
  if (cp.status === 'processing') return 'processing';
  if (cp.status === 'failed') return 'failed';
  if (cp.status === 'abandoned') return cp.error === 'expired' ? 'expired' : 'abandoned';
  if (cp.protocolVersion !== PROTOCOL_VERSION || cp.session?.protocolVersion !== PROTOCOL_VERSION) return 'version_mismatch';
  if (isExpired(cp, now)) return 'expired';
  return 'resumable';
}

/** Frames up to (and including) the end of the last completed rep; the in-progress rep is discarded. */
export function framesThroughLastRep(frames: readonly PoseFrame[], reps: readonly RepSegment[]): PoseFrame[] {
  if (!reps.length) return [];
  const endT = reps[reps.length - 1]!.endT;
  let n = frames.length;
  while (n > 0 && frames[n - 1]!.t > endT) n--;
  return frames.slice(0, n);
}

/** "12 minutes ago", "3 hours ago", "2 days ago" (plain, no dependency). */
export function formatAge(ms: number): string {
  if (!Number.isFinite(ms)) return 'at an unknown time';
  const min = Math.floor(ms / 60_000);
  if (min < 1) return 'just now';
  if (min < 60) return `${min} minute${min === 1 ? '' : 's'} ago`;
  const h = Math.floor(min / 60);
  if (h < 48) return `${h} hour${h === 1 ? '' : 's'} ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? '' : 's'} ago`;
}
