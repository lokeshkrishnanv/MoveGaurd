/**
 * Live pipeline (no DOM, unit-tested with synthetic frames): RAW frame → PoseSmoother (display/gate only) →
 * TrackingMonitor → evaluateQuality over a rolling 1.0 s window (at ~10 Hz) → QualityGate (timing from core).
 * Times are pipeline milliseconds (strictly increasing); the recorder maps them to session time.
 */
import {
  evaluateQuality,
  PoseSmoother,
  QUALITY_GATE_TIMING,
  QualityGate,
  TrackingMonitor,
  type AssessmentType,
  type CameraView,
  type FrameStats,
  type LiveTrackingState,
  type PoseFrame,
  type QualityReport,
  type SmoothedFrame,
  type VideoGeometry,
} from '@moveguard/core';

export const QUALITY_WINDOW_MS = QUALITY_GATE_TIMING.windowMs;
/** On slow devices (< ~7 fps) keep at least this many frames so the gate (which needs 10) can still evaluate... */
export const QUALITY_MIN_FRAMES = 12;
/** ...but never let the window grow beyond this. */
export const QUALITY_WINDOW_MAX_MS = 4000;
export const QUALITY_EVAL_INTERVAL_MS = 100;
export const STATS_KEEP = 8;
/** No person for this long during recording counts as tracking lost. */
export const NO_PERSON_LOST_MS = 500;

export interface PipelineFrameResult {
  smoothed: SmoothedFrame;
  tracking: LiveTrackingState;
  /** latest quality report (re-evaluated at most every 100 ms) */
  quality: QualityReport | null;
  gateOpen: boolean;
  /** ms the required checks have been passing continuously */
  passingForMs: number;
  /** tracking is lost (or nobody visible for ≥ 500 ms): never treat these frames as measurements */
  lost: boolean;
}

export class LivePipeline {
  private smoother = new PoseSmoother();
  private monitor: TrackingMonitor;
  private gate = new QualityGate(QUALITY_GATE_TIMING.holdMs, QUALITY_GATE_TIMING.countdownMs, QUALITY_GATE_TIMING.graceMs);
  private window: SmoothedFrame[] = [];
  private stats: FrameStats[] = [];
  private lastEvalAt = -Infinity;
  private quality: QualityReport | null = null;
  private gateOpen = false;
  private passingForMs = 0;

  constructor(
    private readonly protocol: { type: AssessmentType; view: CameraView },
    private video: VideoGeometry,
  ) {
    this.monitor = new TrackingMonitor({ video, view: this.protocol.view });
  }

  get geometry(): VideoGeometry {
    return this.video;
  }

  get latestQuality(): QualityReport | null {
    return this.quality;
  }

  /** New camera (or orientation): restart every filter and window. */
  setVideo(video: VideoGeometry): void {
    this.video = video;
    this.monitor = new TrackingMonitor({ video, view: this.protocol.view });
    this.reset();
  }

  /** Clear all live state (after an interruption, a pause or a camera switch). */
  reset(): void {
    this.smoother.reset();
    this.monitor.reset();
    this.monitor.options.torsoLengthPx = undefined;
    this.gate.reset();
    this.window = [];
    this.stats = [];
    this.lastEvalAt = -Infinity;
    this.quality = null;
    this.gateOpen = false;
    this.passingForMs = 0;
  }

  pushStats(s: FrameStats): void {
    this.stats.push(s);
    if (this.stats.length > STATS_KEEP) this.stats.shift();
  }

  /** Freeze the torso length used for live glitch detection at the setup value (ANALYSIS_SPEC §12). */
  freezeTorsoLength(tl: number | null): void {
    this.monitor.options.torsoLengthPx = tl && tl > 0 ? tl : undefined;
  }

  push(raw: PoseFrame, expectStill: boolean): PipelineFrameResult {
    const smoothed = this.smoother.push(raw);
    const tracking = this.monitor.update(raw, smoothed.held);
    this.window.push(smoothed);
    while (this.window.length > QUALITY_MIN_FRAMES && raw.t - this.window[0]!.t > QUALITY_WINDOW_MS) this.window.shift();
    while (this.window.length > 0 && raw.t - this.window[0]!.t > QUALITY_WINDOW_MAX_MS) this.window.shift();

    if (raw.t - this.lastEvalAt >= QUALITY_EVAL_INTERVAL_MS) {
      this.lastEvalAt = raw.t;
      this.quality = evaluateQuality({
        frames: this.window,
        stats: this.stats,
        video: this.video,
        protocol: this.protocol,
        expectStill,
      });
      const g = this.gate.update(this.quality, raw.t);
      this.gateOpen = g.open;
      this.passingForMs = g.passingForMs;
    }
    const lost = tracking.status === 'lost' || (tracking.status === 'no_person' && tracking.msSinceGood >= NO_PERSON_LOST_MS);
    return { smoothed, tracking, quality: this.quality, gateOpen: this.gateOpen, passingForMs: this.passingForMs, lost };
  }
}
