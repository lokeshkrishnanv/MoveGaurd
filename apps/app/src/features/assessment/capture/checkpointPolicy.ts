/**
 * When a "recording" checkpoint is worth writing (Part 17: persist at meaningful checkpoints). Each write stores the
 * whole session again, on the main thread that also runs pose detection. Rep-based assessments write after every
 * completed rep (a handful per set). Running counts every foot strike as a rep (about three a second), so while
 * running a checkpoint is written at most every RUNNING_CHECKPOINT_MS; pauses, interruptions, leaving and finishing
 * always write at once, so no completed rep is lost when the run stops normally.
 */
import type { AssessmentType } from '@moveguard/core';

export const RUNNING_CHECKPOINT_MS = 5000;

export class CheckpointPolicy {
  private lastAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly type: AssessmentType) {}

  /** A completed rep or strike, or the periodic timer, asks for a "recording" checkpoint at `nowMs`. */
  due(nowMs: number): boolean {
    if (this.type !== 'running') return true;
    return nowMs - this.lastAt >= RUNNING_CHECKPOINT_MS;
  }

  /** A checkpoint (any status) was written at `nowMs`. */
  written(nowMs: number): void {
    this.lastAt = nowMs;
  }
}
