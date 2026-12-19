/**
 * Tracking failure vs real movement while recording (ANALYSIS_SPEC §12, pure; unit-tested). A frame whose tracking
 * failed (one landmark jumping with still neighbours, or visibility collapsing) is still recorded raw for the offline
 * analysis, which removes glitches itself, but it never drives the live rep counter. A visibility collapse, or
 * failures lasting longer than FAILURE_LOST_MS, mean tracking is lost: the recording pauses and the in-progress rep
 * is dropped. Fast coherent movement is real movement and is never treated as a failure.
 */
import type { LiveTrackingState } from '@moveguard/core';

export const FAILURE_LOST_MS = 300;
/** How long the "Tracking unsure" chip stays after the last failed frame (avoids flicker). */
export const UNSURE_HOLD_MS = 600;

export type FrameVerdict = 'count' | 'skip' | 'lost';

export class TrackingFailureTracker {
  private since: number | null = null;
  private lastFailureT: number | null = null;

  /** Verdict for one recorded frame at pipeline time `t`. */
  update(tracking: Pick<LiveTrackingState, 'failure' | 'fastMovement'>, t: number): FrameVerdict {
    const failure = tracking.failure;
    if (!failure) {
      this.since = null;
      return 'count';
    }
    this.lastFailureT = t;
    if (failure === 'visibility_collapse') return 'lost';
    this.since ??= t;
    return t - this.since > FAILURE_LOST_MS ? 'lost' : 'skip';
  }

  /** A failure was seen recently: show "Tracking unsure". */
  unsure(t: number): boolean {
    return this.lastFailureT !== null && t - this.lastFailureT <= UNSURE_HOLD_MS;
  }

  reset(): void {
    this.since = null;
    this.lastFailureT = null;
  }
}
