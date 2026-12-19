/**
 * Camera stall watchdog. A camera can stop delivering frames without an `ended` or `mute` event (a page-initiated
 * track.stop(), some Android camera failures): the picture freezes and the screen would keep saying "Recording".
 * While counting down or recording with the page visible, about 3 s without a new video frame is treated as the
 * camera ending, so the controller takes the same path as a real `ended` event (pause, keep the completed reps, offer
 * to resume after the camera checks). Paused, hidden and model-loading phases are never watched.
 */
import type { CapturePhase } from './machine';

/** No new video frame for this long while watched counts as a camera interruption. */
export const FRAME_STALL_MS = 3000;
/** How often the watchdog looks. */
export const FRAME_STALL_CHECK_MS = 500;

/**
 * Phases in which a missing frame means a stalled camera: the countdown and the recording, with the page visible.
 * Setup and revalidation only wait for the checks, a pause expects nothing, and the model may load for a long time.
 */
export function watchesFrames(phase: CapturePhase, pageVisible: boolean): boolean {
  return pageVisible && (phase === 'countdown' || phase === 'recording');
}

export interface FrameWatchdogOptions {
  /** true while a stall should count (see watchesFrames) */
  watching(): boolean;
  onStall(): void;
  /** clock in ms (default performance.now) */
  now?: () => number;
  stallMs?: number;
  checkEveryMs?: number;
}

export class FrameWatchdog {
  private lastFrameAt = Number.NEGATIVE_INFINITY;
  /** when the current watched stretch began (null: not watching) */
  private watchingSince: number | null = null;
  private lastCheckAt: number | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private readonly now: () => number;
  private readonly stallMs: number;
  private readonly checkEveryMs: number;

  constructor(private readonly options: FrameWatchdogOptions) {
    this.now = options.now ?? (() => performance.now());
    this.stallMs = options.stallMs ?? FRAME_STALL_MS;
    this.checkEveryMs = options.checkEveryMs ?? FRAME_STALL_CHECK_MS;
  }

  start(): void {
    if (this.timer) return;
    this.lastCheckAt = null;
    this.timer = setInterval(() => this.check(), this.checkEveryMs);
  }

  stop(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.watchingSince = null;
    this.lastCheckAt = null;
  }

  /** A new video frame arrived. */
  frame(): void {
    this.lastFrameAt = this.now();
  }

  /** One look (run by the timer; public for tests). */
  check(): void {
    const now = this.now();
    // A timer that ran far too late means the main thread was busy (a long task), not that the camera stopped:
    // the frames waiting behind it have not been processed yet, so the stall is measured again from now.
    const late = this.lastCheckAt !== null && now - this.lastCheckAt > this.checkEveryMs * 3;
    this.lastCheckAt = now;
    if (!this.options.watching()) {
      this.watchingSince = null;
      return;
    }
    if (this.watchingSince === null || late) this.watchingSince = now;
    if (now - Math.max(this.watchingSince, this.lastFrameAt) >= this.stallMs) {
      this.watchingSince = null;
      this.options.onStall();
    }
  }
}
