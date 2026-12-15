/**
 * Live smoothing for display, live rep counting and the quality gate (docs/ANALYSIS_SPEC.md §12).
 * Recorded sessions always keep RAW landmarks; offline analysis does its own resampling + Savitzky–Golay.
 *
 * PoseSmoother semantics (per landmark index j, decided on the RAW image-landmark visibility):
 * - good sample (visibility ≥ 0.5, finite coordinates): One Euro on x, y, z; output visibility is the EMA (α = 0.5).
 * - low-visibility sample within `holdMs` of the last good sample: the last good smoothed value is repeated
 *   and j is listed in `held` (held values must never be recorded as measurements).
 * - after `holdMs`: the raw position is passed through with a visibility below 0.5 (reported missing).
 * - null frame: landmarks still inside their hold window are emitted as held, the rest with visibility 0;
 *   once nothing can be held the output is null.
 * - gaps longer than `resetAfterMs` (whole frame or a single landmark) reset the filters, so the next good
 *   sample passes through instead of being dragged towards a stale value.
 * World landmarks follow the same gating (by image visibility) with their own filters.
 */
import type { Landmark, PoseFrame } from '../types';
import { LANDMARK_COUNT } from './landmarks';

export interface OneEuroParams {
  /** Hz, default 1.5 */
  minCutoff: number;
  /** speed coefficient, default 0.3 (normalised units) */
  beta: number;
  /** Hz, default 1.0 */
  dCutoff: number;
}

export const DEFAULT_ONE_EURO: OneEuroParams = { minCutoff: 1.5, beta: 0.3, dCutoff: 1.0 };

/** Visibility at or above which a raw landmark counts as a good sample. */
export const SMOOTHER_VISIBILITY_THRESHOLD = 0.5;
/** EMA weight of the newest visibility sample. */
export const VISIBILITY_EMA_ALPHA = 0.5;

function smoothingAlpha(cutoffHz: number, dtSec: number): number {
  const tau = 1 / (2 * Math.PI * cutoffHz);
  return 1 / (1 + tau / dtSec);
}

/** Scalar One Euro filter (Casiez et al. 2012). Timestamps may be irregular; the first sample passes through. */
export class OneEuroFilter {
  private xPrev: number | null = null;
  private dxPrev = 0;
  private tPrev = 0;

  constructor(public params: OneEuroParams = DEFAULT_ONE_EURO) {}

  /** @param value raw sample @param tMs timestamp in ms @returns filtered value */
  filter(value: number, tMs: number): number {
    if (!Number.isFinite(value)) return value;
    if (this.xPrev === null) {
      this.xPrev = value;
      this.dxPrev = 0;
      this.tPrev = tMs;
      return value;
    }
    const dt = (tMs - this.tPrev) / 1000;
    // Duplicate or out-of-order timestamp: keep the previous output and state.
    if (!(dt > 0)) return this.xPrev;
    const dx = (value - this.xPrev) / dt;
    const aD = smoothingAlpha(this.params.dCutoff, dt);
    const edx = aD * dx + (1 - aD) * this.dxPrev;
    const cutoff = this.params.minCutoff + this.params.beta * Math.abs(edx);
    const a = smoothingAlpha(cutoff, dt);
    const x = a * value + (1 - a) * this.xPrev;
    this.xPrev = x;
    this.dxPrev = edx;
    this.tPrev = tMs;
    return x;
  }

  /** Last filtered value, or null before the first sample. */
  get last(): number | null {
    return this.xPrev;
  }

  reset(): void {
    this.xPrev = null;
    this.dxPrev = 0;
    this.tPrev = 0;
  }
}

export interface SmoothedFrame extends PoseFrame {
  /** indices of landmarks currently held from the last good value (short dropout ≤ 150 ms) */
  held: number[];
}

class Vec3Filter {
  readonly x: OneEuroFilter;
  readonly y: OneEuroFilter;
  readonly z: OneEuroFilter;
  vis: number | null = null;
  constructor(params: OneEuroParams) {
    this.x = new OneEuroFilter(params);
    this.y = new OneEuroFilter(params);
    this.z = new OneEuroFilter(params);
  }
  filterPos(l: Landmark, t: number): { x: number; y: number; z: number } {
    return { x: this.x.filter(l.x, t), y: this.y.filter(l.y, t), z: this.z.filter(l.z, t) };
  }
  updateVis(raw: number): number {
    this.vis = this.vis === null ? raw : VISIBILITY_EMA_ALPHA * raw + (1 - VISIBILITY_EMA_ALPHA) * this.vis;
    return this.vis;
  }
  reset(): void {
    this.x.reset();
    this.y.reset();
    this.z.reset();
    this.vis = null;
  }
}

interface LandmarkTrack {
  img: Vec3Filter;
  world: Vec3Filter;
  lastGood: Landmark | null;
  lastGoodWorld: Landmark | null;
  lastGoodT: number;
  /** last emitted values (used for null frames) */
  lastOut: Landmark | null;
  lastOutWorld: Landmark | null;
}

const finiteLandmark = (l: Landmark | undefined): l is Landmark =>
  !!l && Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z);

const visOf = (l: Landmark | undefined): number => (l && Number.isFinite(l.visibility) ? l.visibility : 0);

/** Applies One Euro to x,y,z and EMA to visibility for all 33 landmarks; holds short dropouts. */
export class PoseSmoother {
  private tracks: LandmarkTrack[] = [];
  private lastNonNullT: number | null = null;

  constructor(
    public params: OneEuroParams = DEFAULT_ONE_EURO,
    public holdMs = 150,
    /** gap after which filters restart from the next good sample (default 500 ms) */
    public resetAfterMs = 500,
  ) {
    this.reset();
  }

  push(frame: PoseFrame): SmoothedFrame {
    const t = frame.t;
    if (this.lastNonNullT !== null && t - this.lastNonNullT > this.resetAfterMs) {
      this.resetFilters();
    }
    const lms = frame.landmarks;
    if (!lms || lms.length < LANDMARK_COUNT) return this.pushNull(t);
    this.lastNonNullT = t;

    const world = frame.world && frame.world.length >= LANDMARK_COUNT ? frame.world : null;
    const outImg: Landmark[] = new Array(LANDMARK_COUNT);
    const outWorld: Landmark[] | null = world ? new Array(LANDMARK_COUNT) : null;
    const held: number[] = [];

    for (let j = 0; j < LANDMARK_COUNT; j++) {
      const tr = this.tracks[j]!;
      const raw = lms[j]!;
      const rawVis = visOf(raw);
      const vis = tr.img.updateVis(rawVis);
      const rawW = world ? world[j] : undefined;
      const wVis = rawW ? tr.world.updateVis(visOf(rawW)) : 0;
      const good = rawVis >= SMOOTHER_VISIBILITY_THRESHOLD && finiteLandmark(raw);

      if (good) {
        // A landmark missing for longer than the reset window restarts its filters.
        if (tr.lastGood && t - tr.lastGoodT > this.resetAfterMs) {
          tr.img.x.reset(); tr.img.y.reset(); tr.img.z.reset();
          tr.world.x.reset(); tr.world.y.reset(); tr.world.z.reset();
        }
        const p = tr.img.filterPos(raw, t);
        const o: Landmark = { ...p, visibility: vis };
        outImg[j] = o;
        tr.lastGood = o;
        tr.lastGoodT = t;
        if (outWorld) {
          const w: Landmark = finiteLandmark(rawW)
            ? { ...tr.world.filterPos(rawW, t), visibility: wVis }
            : { x: Number.NaN, y: Number.NaN, z: Number.NaN, visibility: 0 };
          outWorld[j] = w;
          tr.lastGoodWorld = w;
        }
      } else if (tr.lastGood && t - tr.lastGoodT <= this.holdMs) {
        held.push(j);
        outImg[j] = { ...tr.lastGood };
        if (outWorld) {
          outWorld[j] = tr.lastGoodWorld ? { ...tr.lastGoodWorld } : { ...(rawW as Landmark), visibility: Math.min(wVis, visOf(rawW)) };
        }
      } else {
        // Reported missing: visibility stays below the threshold (0 for non-finite coordinates, so a consumer that
        // only checks visibility never draws NaN), and the world landmark is never more visible than the image one.
        const missingVis = finiteLandmark(raw) ? Math.min(vis, rawVis) : 0;
        outImg[j] = { x: raw.x, y: raw.y, z: raw.z, visibility: missingVis };
        if (outWorld) {
          const r = rawW as Landmark;
          outWorld[j] = { x: r.x, y: r.y, z: r.z, visibility: Math.min(wVis, visOf(rawW), missingVis) };
        }
      }
      tr.lastOut = outImg[j]!;
      if (outWorld) tr.lastOutWorld = outWorld[j]!;
    }
    return { t, landmarks: outImg, world: outWorld, held };
  }

  private pushNull(t: number): SmoothedFrame {
    const held: number[] = [];
    for (let j = 0; j < LANDMARK_COUNT; j++) {
      const tr = this.tracks[j]!;
      if (tr.lastGood && t - tr.lastGoodT <= this.holdMs) held.push(j);
    }
    if (held.length === 0) return { t, landmarks: null, world: null, held };
    const heldSet = new Set(held);
    const img: Landmark[] = [];
    const world: Landmark[] = [];
    let hasWorld = true;
    for (let j = 0; j < LANDMARK_COUNT; j++) {
      const tr = this.tracks[j]!;
      const isHeld = heldSet.has(j);
      const src = isHeld ? tr.lastGood : tr.lastOut;
      img.push(src ? { ...src, visibility: isHeld ? src.visibility : 0 } : { x: Number.NaN, y: Number.NaN, z: Number.NaN, visibility: 0 });
      const srcW = isHeld ? tr.lastGoodWorld : tr.lastOutWorld;
      if (!srcW) hasWorld = false;
      else world.push({ ...srcW, visibility: isHeld ? srcW.visibility : 0 });
    }
    return { t, landmarks: img, world: hasWorld ? world : null, held };
  }

  private resetFilters(): void {
    for (const tr of this.tracks) {
      tr.img.reset();
      tr.world.reset();
      tr.lastGood = null;
      tr.lastGoodWorld = null;
      tr.lastGoodT = Number.NEGATIVE_INFINITY;
      tr.lastOut = null;
      tr.lastOutWorld = null;
    }
    this.lastNonNullT = null;
  }

  reset(): void {
    this.tracks = Array.from({ length: LANDMARK_COUNT }, () => ({
      img: new Vec3Filter(this.params),
      world: new Vec3Filter(this.params),
      lastGood: null,
      lastGoodWorld: null,
      lastGoodT: Number.NEGATIVE_INFINITY,
      lastOut: null,
      lastOutWorld: null,
    }));
    this.lastNonNullT = null;
  }
}

export type { Landmark };
