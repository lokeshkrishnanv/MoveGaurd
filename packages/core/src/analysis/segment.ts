/**
 * Segmentation (ANALYSIS_SPEC §6) on resampled, smoothed pixel data. Indices refer to the 30 Hz grid.
 */
import type { Side } from '../types';
import {
  JUMP_AIRBORNE_LL,
  JUMP_CONTACT_LL,
  JUMP_FLIGHT_MIN_SAMPLES,
  JUMP_FLOOR_PERCENTILE,
  JUMP_MIN_POST_IC,
  JUMP_POST_IC,
  JUMP_PRE_FLIGHT,
  REP_MAX_SEC,
  REP_MIN_SEC,
  SINGLE_LEG_VALID_PEAK_D,
  SQUAT_BASELINE_PERCENTILE,
  SQUAT_END_D,
  SQUAT_REFINE_D,
  SQUAT_START_D,
  SQUAT_VALID_PEAK_D,
  STANCE_DIFF_LL,
  STRIKE_CONTACT_LL,
  STRIKE_MIN_SEPARATION,
  STRIKE_PEAK_HALF,
  STRIKE_REFINE_MAX,
  STRIKE_PROMINENCE_HALF,
  STRIKE_PROMINENCE_LL,
} from './constants';
import type { AnalysisGrid } from './preprocess';
import { type Series, hasCoverage, meanOf, medianOf, percentile, slidingExtreme } from './signal';

// ───────────────────────────── Squat / single-leg squat ─────────────────────────────

export interface SquatRep {
  start: number;
  end: number;
  bottom: number;
  peakD: number;
  valid: boolean;
  invalidReason?: string;
  /** single-leg stance side */
  side?: Side;
}

/** Depth signal d(t) = (hipY − s0) / LL with s0 = 10th percentile of hipY. */
export function depthSignal(hipY: Series, legLengthPx: number): Series {
  const s0 = percentile(hipY, SQUAT_BASELINE_PERCENTILE);
  const d = new Float64Array(hipY.length);
  for (let k = 0; k < hipY.length; k++) d[k] = (hipY[k]! - s0) / legLengthPx;
  return d;
}

/**
 * A rep starts at the first sample with d > 0.10 and ends at the next sample with d < 0.04 (NaN samples never
 * trigger either). The start is refined back to the last sample with d < 0.03, searching no earlier than the sample
 * after the previous rep's end (or index 0); if none is found the start is that lower bound. A rep still open at the
 * end of the data ends at the last sample and is invalid ('incomplete').
 */
export function segmentSquat(d: Series, gridT: Series, singleLeg: boolean): SquatRep[] {
  const n = d.length;
  const reps: SquatRep[] = [];
  let lower = 0;
  let k = 0;
  while (k < n) {
    if (!(d[k]! > SQUAT_START_D)) {
      k++;
      continue;
    }
    const trigger = k;
    let m = trigger + 1;
    while (m < n && !(d[m]! < SQUAT_END_D)) m++;
    const complete = m < n;
    const end = complete ? m : n - 1;
    let start = lower;
    for (let j = trigger - 1; j >= lower; j--) {
      if (d[j]! < SQUAT_REFINE_D) {
        start = j;
        break;
      }
    }
    let bottom = start;
    let peak = -Infinity;
    for (let j = start; j <= end; j++) {
      if (Number.isFinite(d[j]!) && d[j]! > peak) {
        peak = d[j]!;
        bottom = j;
      }
    }
    const dur = (gridT[end]! - gridT[start]!) / 1000;
    const minPeak = singleLeg ? SINGLE_LEG_VALID_PEAK_D : SQUAT_VALID_PEAK_D;
    let invalidReason: string | undefined;
    if (!complete) invalidReason = 'incomplete';
    else if (!(peak >= minPeak)) invalidReason = 'too_shallow';
    else if (dur < REP_MIN_SEC) invalidReason = 'too_fast';
    else if (dur > REP_MAX_SEC) invalidReason = 'too_slow';
    const rep: SquatRep = { start, end, bottom, peakD: peak, valid: !invalidReason };
    if (invalidReason) rep.invalidReason = invalidReason;
    reps.push(rep);
    lower = end + 1;
    k = end + 1;
  }
  return reps;
}

/** Inputs for the single-leg stance decision. */
export interface StanceContext {
  grid: AnalysisGrid;
  legLengthPx: number;
  /** world-space "up" unit vector (hip-mid → shoulder-mid while standing) or null */
  up: [number, number, number] | null;
  /** world leg length in metres or NaN */
  legLengthM: number;
}

/**
 * World "up" = normalised component-wise median of (midShoulder − midHip) over standing samples (d < 0.03), and
 * the world leg length (median over samples of the mean of both sides' |hip − knee| + |knee − ankle|).
 */
export function worldStanceContext(g: AnalysisGrid, d: Series): { up: [number, number, number] | null; legLengthM: number } {
  const ux: number[] = [], uy: number[] = [], uz: number[] = [], ll: number[] = [];
  const W = (arr: Series[], j: number, k: number) => arr[j]![k]!;
  for (let k = 0; k < g.n; k++) {
    const len = (a: number, b: number) => Math.hypot(W(g.WX, a, k) - W(g.WX, b, k), W(g.WY, a, k) - W(g.WY, b, k), W(g.WZ, a, k) - W(g.WZ, b, k));
    const leg = (len(23, 25) + len(25, 27) + len(24, 26) + len(26, 28)) / 2;
    if (Number.isFinite(leg)) ll.push(leg);
    if (!(d[k]! < SQUAT_REFINE_D)) continue;
    const vx = (W(g.WX, 11, k) + W(g.WX, 12, k)) / 2 - (W(g.WX, 23, k) + W(g.WX, 24, k)) / 2;
    const vy = (W(g.WY, 11, k) + W(g.WY, 12, k)) / 2 - (W(g.WY, 23, k) + W(g.WY, 24, k)) / 2;
    const vz = (W(g.WZ, 11, k) + W(g.WZ, 12, k)) / 2 - (W(g.WZ, 23, k) + W(g.WZ, 24, k)) / 2;
    if (!Number.isFinite(vx + vy + vz)) continue;
    ux.push(vx);
    uy.push(vy);
    uz.push(vz);
  }
  const mx = medianOf(ux), my = medianOf(uy), mz = medianOf(uz);
  const norm = Math.hypot(mx, my, mz);
  const up: [number, number, number] | null = norm > 0 ? [mx / norm, my / norm, mz / norm] : null;
  return { up, legLengthM: medianOf(ll) };
}

/**
 * Stance side of a single-leg rep: the side whose ankle is lower by more than 0.05 LL on average during the rep.
 * With world landmarks (≥ 70 % coverage in the rep) "lower" is measured along the world up vector in units of the
 * world leg length (perspective-free); otherwise in image Y (pixels / LL) as written in the spec. Null if unclear.
 */
export function stanceSide(ctx: StanceContext, start: number, end: number): Side | null {
  const g = ctx.grid;
  if (ctx.up && ctx.legLengthM > 0) {
    const [ux, uy, uz] = ctx.up;
    const delta = new Float64Array(end - start + 1);
    for (let k = start; k <= end; k++) {
      // (A_R − A_L) · up: positive when the right ankle is higher, i.e. the left foot is the planted one.
      delta[k - start] =
        (g.WX[28]![k]! - g.WX[27]![k]!) * ux + (g.WY[28]![k]! - g.WY[27]![k]!) * uy + (g.WZ[28]![k]! - g.WZ[27]![k]!) * uz;
    }
    if (hasCoverage(delta, 0, delta.length - 1)) {
      const m = meanOf(delta) / ctx.legLengthM;
      if (m > STANCE_DIFF_LL) return 'left';
      if (m < -STANCE_DIFF_LL) return 'right';
      return null;
    }
  }
  const diff = new Float64Array(end - start + 1);
  for (let k = start; k <= end; k++) diff[k - start] = g.Y[27]![k]! - g.Y[28]![k]!;
  if (!hasCoverage(diff, 0, diff.length - 1)) return null;
  const m = meanOf(diff) / ctx.legLengthPx;
  if (m > STANCE_DIFF_LL) return 'left';
  if (m < -STANCE_DIFF_LL) return 'right';
  return null;
}

// ───────────────────────────── Jump landing ─────────────────────────────

export interface JumpRep {
  flightStart: number;
  /** per-side initial contact sample (null when not found) */
  icLeft: number | null;
  icRight: number | null;
  /** min(icLeft, icRight) or null */
  ic: number | null;
  start: number;
  end: number;
  valid: boolean;
  invalidReason?: string;
}

/**
 * Floor F_s = 90th percentile of ankle Y_s. Airborne when both (F_s − Y_s)/LL > 0.06; a flight is an airborne run of
 * ≥ 3 samples. IC_s = first sample after the flight start (before the next flight start) with (F_s − Y_s)/LL ≤ 0.03.
 * start = max(0, flightStart − 9); end = min(IC + 60, nextFlightStart − 9, n − 1). Valid when both IC_s exist and
 * end ≥ IC + 15. Without IC the rep ends at min(nextFlightStart − 9, n − 1).
 */
export function segmentJump(ankleYL: Series, ankleYR: Series, legLengthPx: number): JumpRep[] {
  const n = ankleYL.length;
  const fL = percentile(ankleYL, JUMP_FLOOR_PERCENTILE);
  const fR = percentile(ankleYR, JUMP_FLOOR_PERCENTILE);
  const hL = (k: number) => (fL - ankleYL[k]!) / legLengthPx;
  const hR = (k: number) => (fR - ankleYR[k]!) / legLengthPx;
  const flights: number[] = [];
  let k = 0;
  while (k < n) {
    if (hL(k) > JUMP_AIRBORNE_LL && hR(k) > JUMP_AIRBORNE_LL) {
      let m = k;
      while (m + 1 < n && hL(m + 1) > JUMP_AIRBORNE_LL && hR(m + 1) > JUMP_AIRBORNE_LL) m++;
      if (m - k + 1 >= JUMP_FLIGHT_MIN_SAMPLES) flights.push(k);
      k = m + 1;
    } else k++;
  }
  return flights.map((fs, i) => {
    const next = i + 1 < flights.length ? flights[i + 1]! : null;
    const searchEnd = next ?? n;
    const find = (h: (k: number) => number): number | null => {
      for (let j = fs + 1; j < searchEnd; j++) if (h(j) <= JUMP_CONTACT_LL) return j;
      return null;
    };
    const icLeft = find(hL);
    const icRight = find(hR);
    const ic = icLeft !== null && icRight !== null ? Math.min(icLeft, icRight) : (icLeft ?? icRight);
    const start = Math.max(0, fs - JUMP_PRE_FLIGHT);
    const cap = Math.min(next !== null ? next - JUMP_PRE_FLIGHT : n - 1, n - 1);
    const end = Math.max(start, ic !== null ? Math.min(ic + JUMP_POST_IC, cap) : cap);
    let invalidReason: string | undefined;
    if (icLeft === null || icRight === null) invalidReason = 'no_contact';
    else if (end < ic! + JUMP_MIN_POST_IC) invalidReason = 'too_short_after_contact';
    const rep: JumpRep = { flightStart: fs, icLeft, icRight, ic, start, end, valid: !invalidReason };
    if (invalidReason) rep.invalidReason = invalidReason;
    return rep;
  });
}

// ───────────────────────────── Running ─────────────────────────────

/**
 * Foot strikes = peaks of ankle Y: (1) Y_k equals the max over [k−4, k+4]; (2) Y_k − min(Y[k−9 … k+9]) ≥ 0.03 LL;
 * (3) greedy by height (ties: lower index first), dropping candidates closer than 8 samples to a kept peak.
 * Windows are clamped to the series and ignore NaN samples; candidates must be finite and have their full ±4 peak
 * window inside the data (4 ≤ k ≤ n − 5), so a truncated rise at either end of the recording is not a strike.
 * (4) Spec note: each kept peak k moves back to the first sample of its contact plateau, the smallest j ≥ k − 8 with
 * every Y[j … k] finite and ≥ Y_k − 0.02 LL. While the foot is planted ankle Y is nearly flat, so the argmax in
 * step 3 lands anywhere in stance; the plateau start is the stable, contact-aligned instant.
 * Returns sorted indices.
 */
export function detectStrikes(ankleY: Series, legLengthPx: number): number[] {
  const mx = slidingExtreme(ankleY, STRIKE_PEAK_HALF, 'max');
  const mn = slidingExtreme(ankleY, STRIKE_PROMINENCE_HALF, 'min');
  const cand: number[] = [];
  for (let k = STRIKE_PEAK_HALF; k < ankleY.length - STRIKE_PEAK_HALF; k++) {
    const y = ankleY[k]!;
    if (!Number.isFinite(y) || y !== mx[k]) continue;
    if (y - mn[k]! >= STRIKE_PROMINENCE_LL * legLengthPx) cand.push(k);
  }
  cand.sort((a, b) => ankleY[b]! - ankleY[a]! || a - b);
  const kept: number[] = [];
  for (const c of cand) if (kept.every((q) => Math.abs(c - q) >= STRIKE_MIN_SEPARATION)) kept.push(c);
  const floor = STRIKE_CONTACT_LL * legLengthPx;
  const refined = kept.map((k) => {
    let j = k;
    while (j - 1 >= Math.max(0, k - STRIKE_REFINE_MAX) && ankleY[j - 1]! >= ankleY[k]! - floor) j--;
    return j;
  });
  return refined.sort((a, b) => a - b);
}

/** Running direction: sign(median(nose.X − midEar.X)); 0 when unknown. */
export function runningDirection(noseX: Series, earX: Series): number {
  const diff = new Float64Array(noseX.length);
  for (let k = 0; k < diff.length; k++) diff[k] = noseX[k]! - earX[k]!;
  const m = medianOf(diff);
  return Number.isFinite(m) ? Math.sign(m) : 0;
}
