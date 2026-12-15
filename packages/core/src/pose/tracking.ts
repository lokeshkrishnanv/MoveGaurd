/**
 * Live tracking monitor: confidence degradation, short-gap holding status, glitch detection and
 * the distinction between real movement and tracking failure (docs/ANALYSIS_SPEC.md §12, §3.3).
 *
 * Feed RAW detector frames in order (plus the `held` list from PoseSmoother when available).
 * - Usable landmark (§3.1): visibility ≥ 0.5 and −0.05 ≤ x, y ≤ 1.05.
 * - Glitch (§3.3, pixel space, TL = torso length): `jump = |P_j(now) − P_j(ref)| / TL`, `nbr` = mean of the same
 *   quantity over j's POSE_CONNECTIONS neighbours usable in the previous and current frame (0 if none);
 *   glitch when `jump > 0.5` and `nbr < 0.15`, only for Δt ≤ 100 ms. Live variant: `ref` is the landmark's last
 *   non-glitched usable sample, so the return from a one-frame spike is not flagged a second time and a
 *   persistent jump is accepted once the reference is older than 100 ms.
 * - Visibility collapse: between frames ≤ 100 ms apart, ≥ 3 required landmarks fall from ≥ 0.5 to < 0.5, or the
 *   mean required visibility drops by ≥ 0.3 to below 0.5. Like a glitch, it is a tracking failure, never movement.
 * - Coherent fast motion of connected joints (both ends of a required skeleton edge moving ≥ 1 TL/s) is real
 *   movement and is reported as `fastMovement`, not as a failure.
 * Status: `no_person` (null landmarks) → `lost` (no frame with all required landmarks usable and unglitched for
 * `lostAfterMs`) → `degraded` (lower-limb confidence < 0.6, glitches, held lower-limb landmarks, a required
 * landmark unusable in this frame, or a visibility collapse) → `tracking`.
 */
import type { Landmark, PoseFrame, TrackingState, VideoGeometry } from '../types';
import { LANDMARK_COUNT, LANDMARK_NEIGHBOURS, LOWER_LIMB, POSE_CONNECTIONS, REQUIRED_FOR_ANALYSIS } from './landmarks';
import { median } from '../util/math';

export interface TrackingMonitorOptions {
  video: VideoGeometry;
  /** torso length in pixels from the setup phase; estimated on the fly when absent */
  torsoLengthPx?: number;
  /** ms without all required landmarks before status becomes 'lost' (default 500) */
  lostAfterMs?: number;
  /** protocol camera view; side-on ('sagittal') the far limbs are hidden, so the side facing the camera is required */
  view?: 'frontal' | 'sagittal';
}

export type TrackingFailure = 'glitch' | 'visibility_collapse';

/** TrackingState plus live diagnostics (a strict superset, so it can be used wherever TrackingState is expected). */
export interface LiveTrackingState extends TrackingState {
  /** why the latest frame must not be used as a measurement, or null */
  failure: TrackingFailure | null;
  /** connected required landmarks moved fast together (≥ 1 TL/s each): real movement, not a failure */
  fastMovement: boolean;
  /** all required landmarks usable (and not glitched) in the latest frame */
  requiredUsable: boolean;
  /** torso length (px) used for glitch detection, null until known */
  torsoLengthPx: number | null;
}

export const TRACKING_GLITCH_JUMP_TL = 0.5;
export const TRACKING_GLITCH_NEIGHBOUR_TL = 0.15;
export const TRACKING_GLITCH_MAX_DT_MS = 100;
export const TRACKING_USABLE_VISIBILITY = 0.5;
export const TRACKING_DEGRADED_LOWER_LIMB = 0.6;
const FAST_MOVEMENT_TL_PER_S = 1.0;
const REQUIRED_EDGES = POSE_CONNECTIONS.filter(([a, b]) => REQUIRED_FOR_ANALYSIS.includes(a) && REQUIRED_FOR_ANALYSIS.includes(b));
const TL_HISTORY = 90;

/** Usable landmark per ANALYSIS_SPEC §3.1 (frame-level null handling is the caller's job). */
export function isUsableLandmark(l: Landmark | undefined): boolean {
  return (
    !!l &&
    Number.isFinite(l.x) &&
    Number.isFinite(l.y) &&
    Number.isFinite(l.visibility) &&
    l.visibility >= TRACKING_USABLE_VISIBILITY &&
    l.x >= -0.05 &&
    l.x <= 1.05 &&
    l.y >= -0.05 &&
    l.y <= 1.05
  );
}

/** Torso length in pixels (|midShoulder − midHip|) or null when the trunk is not usable. */
export function frameTorsoLengthPx(lms: readonly Landmark[], video: Pick<VideoGeometry, 'width' | 'height'>): number | null {
  const [ls, rs, lh, rh] = [lms[11], lms[12], lms[23], lms[24]];
  if (!isUsableLandmark(ls) || !isUsableLandmark(rs) || !isUsableLandmark(lh) || !isUsableLandmark(rh)) return null;
  const sx = ((ls!.x + rs!.x) / 2) * video.width;
  const sy = ((ls!.y + rs!.y) / 2) * video.height;
  const hx = ((lh!.x + rh!.x) / 2) * video.width;
  const hy = ((lh!.y + rh!.y) / 2) * video.height;
  const tl = Math.hypot(sx - hx, sy - hy);
  return tl > 0 ? tl : null;
}

interface RefPoint {
  x: number;
  y: number;
  t: number;
}

const visOf = (l: Landmark | undefined): number =>
  l && Number.isFinite(l.visibility) ? Math.min(1, Math.max(0, l.visibility)) : 0;

export class TrackingMonitor {
  private refs: (RefPoint | null)[] = [];
  private prev: { t: number; lms: Landmark[] } | null = null;
  private tlHistory: number[] = [];
  private startT: number | null = null;
  private lastGoodT: number | null = null;

  constructor(public options: TrackingMonitorOptions) {
    this.reset();
  }

  private get lostAfterMs(): number {
    return this.options.lostAfterMs ?? 500;
  }

  private currentTL(fallback: number | null): number | null {
    const fixed = this.options.torsoLengthPx;
    if (fixed !== undefined && Number.isFinite(fixed) && fixed > 0) return fixed;
    if (this.tlHistory.length) return median(this.tlHistory);
    return fallback;
  }

  /** Feed RAW frames in order. Returns the current tracking state. */
  update(frame: PoseFrame, held?: number[]): LiveTrackingState {
    const t = frame.t;
    if (this.startT === null) this.startT = t;
    const heldLandmarks = (held ?? []).filter((j) => Number.isInteger(j) && j >= 0 && j < LANDMARK_COUNT);
    const lms = frame.landmarks;

    if (!lms || lms.length < LANDMARK_COUNT) {
      this.prev = null;
      return {
        status: 'no_person',
        confidence: 0,
        lowerLimbConfidence: 0,
        heldLandmarks,
        glitchLandmarks: [],
        msSinceGood: t - (this.lastGoodT ?? this.startT),
        failure: null,
        fastMovement: false,
        requiredUsable: false,
        torsoLengthPx: this.currentTL(null),
      };
    }

    const { width, height } = this.options.video;
    const usable = lms.map((l) => isUsableLandmark(l));
    // Required set: both sides when facing the camera; the near-side chain when side-on.
    let REQ: readonly number[] = REQUIRED_FOR_ANALYSIS;
    let LL: readonly number[] = LOWER_LIMB;
    if (this.options.view === 'sagittal') {
      const left = [11, 23, 25, 27, 29, 31], right = [12, 24, 26, 28, 30, 32];
      const sum = (idx: number[]) => idx.reduce((a, j) => a + visOf(lms[j]), 0);
      REQ = sum(left) >= sum(right) ? left : right;
      LL = REQ.slice(1);
    }
    const frameTL = frameTorsoLengthPx(lms, this.options.video);
    const tl = this.currentTL(frameTL);
    const prev = this.prev && t - this.prev.t <= TRACKING_GLITCH_MAX_DT_MS && t > this.prev.t ? this.prev : null;
    const prevUsable = prev ? prev.lms.map((l) => isUsableLandmark(l)) : null;

    // Displacement of each landmark between consecutive frames, in TL units (NaN when not comparable).
    const stepTL = new Array<number>(LANDMARK_COUNT).fill(Number.NaN);
    if (prev && prevUsable && tl) {
      for (let j = 0; j < LANDMARK_COUNT; j++) {
        if (!usable[j] || !prevUsable[j]) continue;
        const a = lms[j]!, b = prev.lms[j]!;
        stepTL[j] = Math.hypot((a.x - b.x) * width, (a.y - b.y) * height) / tl;
      }
    }

    const glitchLandmarks: number[] = [];
    if (tl) {
      for (const j of REQ) {
        const ref = this.refs[j];
        if (!usable[j] || !ref) continue;
        const dt = t - ref.t;
        if (!(dt > 0) || dt > TRACKING_GLITCH_MAX_DT_MS) continue;
        const l = lms[j]!;
        const jump = Math.hypot(l.x * width - ref.x, l.y * height - ref.y) / tl;
        if (jump <= TRACKING_GLITCH_JUMP_TL) continue;
        let s = 0, n = 0;
        for (const k of LANDMARK_NEIGHBOURS[j]!) {
          if (Number.isFinite(stepTL[k]!)) {
            s += stepTL[k]!;
            n++;
          }
        }
        const nbr = n ? s / n : 0;
        if (nbr < TRACKING_GLITCH_NEIGHBOUR_TL) glitchLandmarks.push(j);
      }
    }
    const glitchSet = new Set(glitchLandmarks);

    // Update per-landmark references with every usable, non-glitched sample.
    for (let j = 0; j < LANDMARK_COUNT; j++) {
      if (usable[j] && !glitchSet.has(j)) this.refs[j] = { x: lms[j]!.x * width, y: lms[j]!.y * height, t };
    }

    // Visibility collapse between consecutive frames.
    let collapse = false;
    if (prev) {
      let dropped = 0, prevSum = 0, curSum = 0;
      for (const j of REQ) {
        const pv = visOf(prev.lms[j]);
        const cv = visOf(lms[j]);
        prevSum += pv;
        curSum += cv;
        if (pv >= TRACKING_USABLE_VISIBILITY && cv < TRACKING_USABLE_VISIBILITY) dropped++;
      }
      const n = REQ.length;
      collapse = dropped >= 3 || (prevSum / n - curSum / n >= 0.3 && curSum / n < TRACKING_USABLE_VISIBILITY);
    }

    const requiredUsable = REQ.every((j) => usable[j] && !glitchSet.has(j));
    if (requiredUsable) {
      this.lastGoodT = t;
      if (frameTL && !glitchSet.has(11) && !glitchSet.has(12) && !glitchSet.has(23) && !glitchSet.has(24)) {
        this.tlHistory.push(frameTL);
        if (this.tlHistory.length > TL_HISTORY) this.tlHistory.shift();
      }
    }

    // Real (coherent) fast movement: both ends of a skeleton edge between required landmarks move fast together.
    let fastMovement = false;
    if (prev && !glitchLandmarks.length && !collapse) {
      const dtS = (t - prev.t) / 1000;
      const fast = (j: number) => Number.isFinite(stepTL[j]!) && stepTL[j]! / dtS >= FAST_MOVEMENT_TL_PER_S;
      fastMovement = REQUIRED_EDGES.some(([a, b]) => fast(a) && fast(b));
    }

    const meanVis = (idx: readonly number[]) => idx.reduce((s, j) => s + visOf(lms[j]), 0) / idx.length;
    const confidence = meanVis(REQ);
    const lowerLimbConfidence = meanVis(LL);
    const msSinceGood = t - (this.lastGoodT ?? this.startT);
    const heldLower = heldLandmarks.some((j) => LL.includes(j));
    const failure: TrackingFailure | null = glitchLandmarks.length ? 'glitch' : collapse ? 'visibility_collapse' : null;

    let status: TrackingState['status'];
    if (!requiredUsable && msSinceGood >= this.lostAfterMs) status = 'lost';
    else if (
      lowerLimbConfidence < TRACKING_DEGRADED_LOWER_LIMB ||
      glitchLandmarks.length > 0 ||
      heldLower ||
      !requiredUsable ||
      collapse
    ) status = 'degraded';
    else status = 'tracking';

    this.prev = { t, lms: lms.map((l) => ({ x: l.x, y: l.y, z: l.z, visibility: l.visibility })) };
    return {
      status,
      confidence,
      lowerLimbConfidence,
      heldLandmarks,
      glitchLandmarks,
      msSinceGood,
      failure,
      fastMovement,
      requiredUsable,
      torsoLengthPx: tl,
    };
  }

  reset(): void {
    this.refs = new Array(LANDMARK_COUNT).fill(null);
    this.prev = null;
    this.tlHistory = [];
    this.startT = null;
    this.lastGoodT = null;
  }
}
