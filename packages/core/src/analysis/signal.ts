/**
 * Numeric building blocks with exact NumPy/SciPy semantics (ANALYSIS_SPEC §3.5, §3.6, §6).
 * NaN marks a missing sample everywhere.
 */
import { MIN_FINITE_RATIO, SG_COEFFS, SG_HALF, SG_WINDOW } from './constants';

export type Series = Float64Array;

export const nanSeries = (n: number): Series => new Float64Array(n).fill(Number.NaN);

/**
 * Savitzky–Golay smoothing, window 7, polyorder 2, applied to each contiguous finite run of length ≥ 7
 * (shorter runs and NaN samples are copied unchanged). Inside a run this equals SciPy
 * `savgol_filter(run, 7, 2, mode='nearest')`: edges are padded by repeating the run's edge values.
 */
export function savgolRuns(input: ArrayLike<number>): Series {
  const x = input instanceof Float64Array ? input : Float64Array.from(input);
  const n = x.length;
  const out = new Float64Array(n);
  const edge = (k: number, i: number, j: number): number => {
    let s = 0;
    for (let m = -SG_HALF; m <= SG_HALF; m++) {
      const idx = k + m < i ? i : k + m > j ? j : k + m;
      s += SG_COEFFS[m + SG_HALF]! * x[idx]!;
    }
    return s;
  };
  let i = 0;
  while (i < n) {
    if (!Number.isFinite(x[i]!)) {
      out[i] = Number.NaN;
      i++;
      continue;
    }
    let j = i;
    while (j + 1 < n && Number.isFinite(x[j + 1]!)) j++;
    if (j - i + 1 >= SG_WINDOW) {
      for (let k = i; k < i + SG_HALF; k++) out[k] = edge(k, i, j);
      for (let k = i + SG_HALF; k <= j - SG_HALF; k++) {
        out[k] = (-2 * (x[k - 3]! + x[k + 3]!) + 3 * (x[k - 2]! + x[k + 2]!) + 6 * (x[k - 1]! + x[k + 1]!) + 7 * x[k]!) / 21;
      }
      for (let k = Math.max(i + SG_HALF, j - SG_HALF + 1); k <= j; k++) out[k] = edge(k, i, j);
    } else {
      for (let k = i; k <= j; k++) out[k] = x[k]!;
    }
    i = j + 1;
  }
  return out;
}

/**
 * `numpy.gradient(s, dt)` with `edge_order=1`: central differences inside, one-sided differences at both ends.
 * Any NaN operand yields NaN. Fewer than 2 samples → all NaN (NumPy raises).
 */
export function gradient(s: ArrayLike<number>, dt: number): Series {
  const n = s.length;
  const out = nanSeries(n);
  if (n < 2) return out;
  out[0] = (s[1]! - s[0]!) / dt;
  out[n - 1] = (s[n - 1]! - s[n - 2]!) / dt;
  for (let i = 1; i < n - 1; i++) out[i] = (s[i + 1]! - s[i - 1]!) / (2 * dt);
  return out;
}

/** Finite values of a series (copy). */
export function finiteValues(s: ArrayLike<number>): number[] {
  const out: number[] = [];
  for (let i = 0; i < s.length; i++) if (Number.isFinite(s[i]!)) out.push(s[i]!);
  return out;
}

/** `numpy.percentile(values, q)` (method 'linear') over the finite values; NaN when there are none. */
export function percentile(values: ArrayLike<number>, q: number): number {
  const v = finiteValues(values).sort((a, b) => a - b);
  if (v.length === 0) return Number.NaN;
  const pos = ((v.length - 1) * q) / 100;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return v[lo]! + (v[hi]! - v[lo]!) * (pos - lo);
}

/** Median of the finite values (NumPy semantics: mean of the two middle values); NaN when empty. */
export function medianOf(values: ArrayLike<number>): number {
  const v = finiteValues(values).sort((a, b) => a - b);
  if (v.length === 0) return Number.NaN;
  const m = v.length >> 1;
  return v.length % 2 ? v[m]! : (v[m - 1]! + v[m]!) / 2;
}

/** Mean of the finite values; NaN when empty. */
export function meanOf(values: ArrayLike<number>): number {
  let s = 0;
  let c = 0;
  for (let i = 0; i < values.length; i++) {
    const x = values[i]!;
    if (Number.isFinite(x)) {
      s += x;
      c++;
    }
  }
  return c ? s / c : Number.NaN;
}

/** Population standard deviation (ddof = 0, NumPy default) of the finite values; NaN when empty. */
export function stdOf(values: ArrayLike<number>): number {
  const m = meanOf(values);
  if (!Number.isFinite(m)) return Number.NaN;
  let s = 0;
  let c = 0;
  for (let i = 0; i < values.length; i++) {
    const x = values[i]!;
    if (Number.isFinite(x)) {
      s += (x - m) * (x - m);
      c++;
    }
  }
  return Math.sqrt(s / c);
}

/** Share of finite samples in the inclusive index window [a, b] (clamped to the series). */
export function finiteRatio(s: ArrayLike<number>, a: number, b: number): number {
  const lo = Math.max(0, a);
  const hi = Math.min(s.length - 1, b);
  if (hi < lo) return 0;
  let c = 0;
  for (let i = lo; i <= hi; i++) if (Number.isFinite(s[i]!)) c++;
  return c / (hi - lo + 1);
}

/** ≥ 70 % finite samples in [a, b] (ANALYSIS_SPEC §3.7). */
export const hasCoverage = (s: ArrayLike<number>, a: number, b: number): boolean => finiteRatio(s, a, b) >= MIN_FINITE_RATIO;

/**
 * Maximum over the finite samples of the inclusive window [a, b] (clamped), with the first index of the maximum.
 * Returns null when the window fails the 70 % coverage rule.
 */
export function windowMax(s: ArrayLike<number>, a: number, b: number): { value: number; index: number } | null {
  if (!hasCoverage(s, a, b)) return null;
  const lo = Math.max(0, a);
  const hi = Math.min(s.length - 1, b);
  let best = -Infinity;
  let idx = -1;
  for (let i = lo; i <= hi; i++) {
    const v = s[i]!;
    if (Number.isFinite(v) && v > best) {
      best = v;
      idx = i;
    }
  }
  return idx >= 0 ? { value: best, index: idx } : null;
}

/** Minimum over the finite samples of [a, b] (clamped); null on failed coverage. */
export function windowMin(s: ArrayLike<number>, a: number, b: number): number | null {
  if (!hasCoverage(s, a, b)) return null;
  const lo = Math.max(0, a);
  const hi = Math.min(s.length - 1, b);
  let best = Infinity;
  for (let i = lo; i <= hi; i++) {
    const v = s[i]!;
    if (Number.isFinite(v) && v < best) best = v;
  }
  return Number.isFinite(best) ? best : null;
}

/** Mean over the finite samples of [a, b] (clamped); null on failed coverage. */
export function windowMean(s: ArrayLike<number>, a: number, b: number): number | null {
  if (!hasCoverage(s, a, b)) return null;
  const lo = Math.max(0, a);
  const hi = Math.min(s.length - 1, b);
  let sum = 0;
  let c = 0;
  for (let i = lo; i <= hi; i++) {
    const v = s[i]!;
    if (Number.isFinite(v)) {
      sum += v;
      c++;
    }
  }
  return c ? sum / c : null;
}

/** Finite sample value or null. */
export const valueAt = (s: ArrayLike<number>, k: number): number | null =>
  k >= 0 && k < s.length && Number.isFinite(s[k]!) ? s[k]! : null;

/**
 * Sliding maximum / minimum with SciPy `maximum_filter1d` / `minimum_filter1d` (`mode='nearest'`) semantics over
 * the finite samples: the window [k − half, k + half] is clamped to the series (repeating the edge value cannot
 * change a max/min) and NaN samples are ignored. NaN where the window holds no finite sample.
 */
export function slidingExtreme(s: ArrayLike<number>, half: number, kind: 'max' | 'min'): Series {
  const n = s.length;
  const out = nanSeries(n);
  for (let k = 0; k < n; k++) {
    const lo = Math.max(0, k - half);
    const hi = Math.min(n - 1, k + half);
    let best = kind === 'max' ? -Infinity : Infinity;
    for (let i = lo; i <= hi; i++) {
      const v = s[i]!;
      if (!Number.isFinite(v)) continue;
      if (kind === 'max' ? v > best : v < best) best = v;
    }
    if (Number.isFinite(best)) out[k] = best;
  }
  return out;
}
