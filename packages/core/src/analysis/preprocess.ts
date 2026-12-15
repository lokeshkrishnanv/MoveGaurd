/**
 * Offline pre-processing (ANALYSIS_SPEC §3): usable test, body scale, glitch removal, 30 Hz resampling with the
 * 200 ms gap rule and per-run Savitzky–Golay smoothing. Works on RAW recorded frames; never mutates the session.
 */
import type { BodyScale, Landmark, PoseFrame, VideoGeometry } from '../types';
import { LANDMARK_COUNT, LANDMARK_NEIGHBOURS, REQUIRED_FOR_ANALYSIS } from '../pose/landmarks';
import {
  GLITCH_JUMP_TL,
  GLITCH_MAX_DT_MS,
  GLITCH_NEIGHBOUR_TL,
  GRID_DT_MS,
  MIN_SCALE_FRAMES,
  RESAMPLE_MAX_GAP_MS,
  USABLE_MAX,
  USABLE_MIN,
  USABLE_VISIBILITY,
} from './constants';
import { type Series, medianOf, nanSeries, savgolRuns } from './signal';

const N = LANDMARK_COUNT;

/** §3.1: frame present, finite, visibility ≥ 0.5 and −0.05 ≤ x, y ≤ 1.05. */
export function isUsable(l: Landmark | undefined | null): boolean {
  return (
    !!l &&
    Number.isFinite(l.x) &&
    Number.isFinite(l.y) &&
    Number.isFinite(l.z) &&
    Number.isFinite(l.visibility) &&
    l.visibility >= USABLE_VISIBILITY &&
    l.x >= USABLE_MIN &&
    l.x <= USABLE_MAX &&
    l.y >= USABLE_MIN &&
    l.y <= USABLE_MAX
  );
}

/** Per-frame usable mask, `mask[i * 33 + j]` (1 = usable). Frames without 33 landmarks are fully unusable. */
export function usableMask(frames: readonly PoseFrame[]): Uint8Array {
  const mask = new Uint8Array(frames.length * N);
  frames.forEach((f, i) => {
    const lms = f.landmarks;
    if (!lms || lms.length < N) return;
    for (let j = 0; j < N; j++) if (isUsable(lms[j])) mask[i * N + j] = 1;
  });
  return mask;
}

const allUsable = (mask: Uint8Array, i: number, idx: readonly number[]): boolean => idx.every((j) => mask[i * N + j] === 1);

export interface ScaleResult {
  scale: BodyScale | null;
  /** number of raw frames that contributed to each estimate */
  counts: { torso: number; leg: number; hip: number };
}

/**
 * §3.2 body scale in pixels: medians over raw frames whose needed landmarks are usable (before glitch removal).
 * TL needs 11, 12, 23, 24; LL needs both sides' hip, knee and ankle (23–28); HW needs 23, 24. Each estimate
 * needs ≥ 10 frames and a positive value, otherwise `scale` is null.
 */
export function estimateBodyScale(frames: readonly PoseFrame[], mask: Uint8Array, video: VideoGeometry): ScaleResult {
  const W = video.width;
  const H = video.height;
  const tl: number[] = [];
  const ll: number[] = [];
  const hw: number[] = [];
  frames.forEach((f, i) => {
    const l = f.landmarks;
    if (!l) return;
    const P = (j: number) => ({ x: l[j]!.x * W, y: l[j]!.y * H });
    const dist = (a: number, b: number) => Math.hypot(P(a).x - P(b).x, P(a).y - P(b).y);
    if (allUsable(mask, i, [11, 12, 23, 24])) {
      const sx = (P(11).x + P(12).x) / 2, sy = (P(11).y + P(12).y) / 2;
      const hx = (P(23).x + P(24).x) / 2, hy = (P(23).y + P(24).y) / 2;
      tl.push(Math.hypot(sx - hx, sy - hy));
    }
    if (allUsable(mask, i, [23, 24, 25, 26, 27, 28])) {
      ll.push((dist(23, 25) + dist(25, 27) + dist(24, 26) + dist(26, 28)) / 2);
    }
    if (allUsable(mask, i, [23, 24])) hw.push(dist(23, 24));
  });
  const counts = { torso: tl.length, leg: ll.length, hip: hw.length };
  if (tl.length < MIN_SCALE_FRAMES || ll.length < MIN_SCALE_FRAMES || hw.length < MIN_SCALE_FRAMES) return { scale: null, counts };
  const scale: BodyScale = { torsoLengthPx: medianOf(tl), legLengthPx: medianOf(ll), hipWidthPx: medianOf(hw) };
  if (!(scale.torsoLengthPx > 0 && scale.legLengthPx > 0 && scale.hipWidthPx > 0)) return { scale: null, counts };
  return { scale, counts };
}

/**
 * §3.3 glitch removal. Frames are processed in increasing order. For frame i, displacements use frame i−1's mask
 * AFTER removal and frame i's mask BEFORE removal; every landmark of frame i is decided before any is marked.
 * Returns the cleaned mask (copy) and the number of removed (frame, landmark) samples.
 */
export function removeGlitches(
  frames: readonly PoseFrame[],
  baseMask: Uint8Array,
  video: VideoGeometry,
  torsoLengthPx: number,
): { mask: Uint8Array; removed: number } {
  const mask = baseMask.slice();
  const W = video.width;
  const H = video.height;
  const disp = new Float64Array(N);
  const marks: number[] = [];
  let removed = 0;
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1]!.landmarks;
    const b = frames[i]!.landmarks;
    if (!a || !b) continue;
    if (frames[i]!.t - frames[i - 1]!.t > GLITCH_MAX_DT_MS) continue;
    for (let j = 0; j < N; j++) {
      disp[j] =
        mask[(i - 1) * N + j] === 1 && mask[i * N + j] === 1
          ? Math.hypot((b[j]!.x - a[j]!.x) * W, (b[j]!.y - a[j]!.y) * H) / torsoLengthPx
          : Number.NaN;
    }
    marks.length = 0;
    for (const j of REQUIRED_FOR_ANALYSIS) {
      const jump = disp[j]!;
      if (!(jump > GLITCH_JUMP_TL)) continue;
      let s = 0;
      let c = 0;
      for (const nb of LANDMARK_NEIGHBOURS[j]!) {
        if (Number.isFinite(disp[nb]!)) {
          s += disp[nb]!;
          c++;
        }
      }
      const nbr = c ? s / c : 0;
      if (nbr < GLITCH_NEIGHBOUR_TL) marks.push(j);
    }
    for (const j of marks) {
      mask[i * N + j] = 0;
      removed++;
    }
  }
  return { mask, removed };
}

/** Uniform 30 Hz analysis grid with per-landmark series (index [landmark][sample]). */
export interface AnalysisGrid {
  n: number;
  t0: number;
  /** grid times in ms: t0 + k · (1000 / 30) */
  t: Series;
  /** smoothed pixel coordinates */
  X: Series[];
  Y: Series[];
  /** resampled, unsmoothed pixel coordinates (jitter) */
  rawX: Series[];
  rawY: Series[];
  /** smoothed world coordinates (metres); all-NaN when the session has no world landmarks */
  WX: Series[];
  WY: Series[];
  WZ: Series[];
  /** resampled visibility (unsmoothed) */
  V: Series[];
}

/** Number of grid samples covering [tFirst, tLast]: floor((tLast − tFirst) / (1000/30) + 1e-9) + 1. */
export function gridLength(tFirst: number, tLast: number): number {
  if (!(tLast >= tFirst)) return 0;
  return Math.floor((tLast - tFirst) / GRID_DT_MS + 1e-9) + 1;
}

/**
 * §3.4 linear resampling of landmark `j` (flat sources `src[c][i * 33 + j]`, usable where `ok[i * 33 + j] === 1`)
 * onto the grid. A grid point gets a value only when it lies on a usable sample or between two consecutive usable
 * samples ≤ 200 ms apart; otherwise it stays NaN (outputs must be NaN-initialised).
 */
function resampleLandmark(grid: Series, times: Float64Array, ok: Uint8Array, j: number, src: Float64Array[], out: Series[], idx: Int32Array): void {
  let count = 0;
  for (let i = 0; i < times.length; i++) if (ok[i * N + j] === 1) idx[count++] = i;
  if (count === 0) return;
  const tFirst = times[idx[0]!]!;
  const tLast = times[idx[count - 1]!]!;
  const C = src.length;
  let p = 0;
  for (let k = 0; k < grid.length; k++) {
    const g = grid[k]!;
    if (g < tFirst || g > tLast) continue;
    while (p + 1 < count && times[idx[p + 1]!]! <= g) p++;
    const ia = idx[p]!;
    const ta = times[ia]!;
    if (ta === g) {
      for (let c = 0; c < C; c++) out[c]![k] = src[c]![ia * N + j]!;
      continue;
    }
    if (p + 1 >= count) continue;
    const ib = idx[p + 1]!;
    const tb = times[ib]!;
    if (tb - ta > RESAMPLE_MAX_GAP_MS) continue;
    const u = (g - ta) / (tb - ta);
    for (let c = 0; c < C; c++) {
      const va = src[c]![ia * N + j]!;
      const vb = src[c]![ib * N + j]!;
      out[c]![k] = va + (vb - va) * u;
    }
  }
}

/**
 * §3.4–§3.5: resample every landmark onto the 30 Hz grid and smooth each coordinate series per finite run.
 * World samples are usable when the image landmark is usable (after glitch removal) and the world landmark exists.
 */
export function buildGrid(frames: readonly PoseFrame[], mask: Uint8Array, video: VideoGeometry): AnalysisGrid | null {
  if (frames.length === 0) return null;
  const F = frames.length;
  const t0 = frames[0]!.t;
  const n = gridLength(t0, frames[F - 1]!.t);
  if (n <= 0) return null;
  const t = new Float64Array(n);
  for (let k = 0; k < n; k++) t[k] = t0 + k * GRID_DT_MS;
  const times = Float64Array.from(frames, (f) => f.t);
  const W = video.width;
  const H = video.height;
  // Flat raw values (i * 33 + j) and the world usability mask, extracted once.
  const px = new Float64Array(F * N), py = new Float64Array(F * N), pv = new Float64Array(F * N);
  const qx = new Float64Array(F * N), qy = new Float64Array(F * N), qz = new Float64Array(F * N);
  const worldOk = new Uint8Array(F * N);
  for (let i = 0; i < F; i++) {
    const lms = frames[i]!.landmarks;
    const w = frames[i]!.world;
    for (let j = 0; j < N; j++) {
      const o = i * N + j;
      if (mask[o] !== 1 || !lms) continue;
      const l = lms[j]!;
      px[o] = l.x * W;
      py[o] = l.y * H;
      pv[o] = l.visibility;
      const wl = w ? w[j] : undefined;
      if (wl && Number.isFinite(wl.x) && Number.isFinite(wl.y) && Number.isFinite(wl.z)) {
        qx[o] = wl.x;
        qy[o] = wl.y;
        qz[o] = wl.z;
        worldOk[o] = 1;
      }
    }
  }
  const mk = () => Array.from({ length: N }, () => nanSeries(n));
  const rawX = mk(), rawY = mk(), V = mk(), wx = mk(), wy = mk(), wz = mk();
  const idx = new Int32Array(F);
  for (let j = 0; j < N; j++) {
    resampleLandmark(t, times, mask, j, [px, py, pv], [rawX[j]!, rawY[j]!, V[j]!], idx);
    resampleLandmark(t, times, worldOk, j, [qx, qy, qz], [wx[j]!, wy[j]!, wz[j]!], idx);
  }
  return {
    n,
    t0,
    t,
    X: rawX.map(savgolRuns),
    Y: rawY.map(savgolRuns),
    rawX,
    rawY,
    WX: wx.map(savgolRuns),
    WY: wy.map(savgolRuns),
    WZ: wz.map(savgolRuns),
    V,
  };
}

export interface PreparedSession {
  frames: readonly PoseFrame[];
  video: VideoGeometry;
  /** usable mask before glitch removal */
  baseMask: Uint8Array;
  /** usable mask after glitch removal (equals baseMask when no body scale is available) */
  mask: Uint8Array;
  glitchesRemoved: number;
  scale: BodyScale | null;
  scaleCounts: ScaleResult['counts'];
  /** true when at least one frame carries world landmarks */
  hasWorld: boolean;
  /** null when the body scale is unavailable or there are no frames */
  grid: AnalysisGrid | null;
}

/** Run §3.1–§3.5 on a session's raw frames. */
export function prepareFrames(frames: readonly PoseFrame[], video: VideoGeometry): PreparedSession {
  const baseMask = usableMask(frames);
  const { scale, counts } = estimateBodyScale(frames, baseMask, video);
  const hasWorld = frames.some((f) => !!f.world && f.world.length >= N);
  if (!scale) {
    return { frames, video, baseMask, mask: baseMask, glitchesRemoved: 0, scale: null, scaleCounts: counts, hasWorld, grid: null };
  }
  const { mask, removed } = removeGlitches(frames, baseMask, video, scale.torsoLengthPx);
  return { frames, video, baseMask, mask, glitchesRemoved: removed, scale, scaleCounts: counts, hasWorld, grid: buildGrid(frames, mask, video) };
}
