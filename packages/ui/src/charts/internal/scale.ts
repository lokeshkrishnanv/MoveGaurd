/** Small, dependency-free scale helpers for the SVG charts. Pure functions (unit tested). */

export type Domain = readonly [number, number];

/** A "nice" step (1, 2, 2.5 or 5 × 10^k) that splits `span` into about `targetCount` intervals. */
export function niceStep(span: number, targetCount: number): number {
  const count = Math.max(1, Math.round(targetCount));
  if (!Number.isFinite(span) || span <= 0) return 1;
  const raw = span / count;
  const power = Math.pow(10, Math.floor(Math.log10(raw)));
  const fraction = raw / power;
  const nice = fraction <= 1 ? 1 : fraction <= 2 ? 2 : fraction <= 2.5 ? 2.5 : fraction <= 5 ? 5 : 10;
  return nice * power;
}

/** Expands [min, max] outward to multiples of a nice step. Degenerate ranges get a symmetric pad. */
export function niceDomain(min: number, max: number, targetCount = 5): [number, number] {
  let lo = Math.min(min, max);
  let hi = Math.max(min, max);
  if (!Number.isFinite(lo) || !Number.isFinite(hi)) return [0, 1];
  if (lo === hi) {
    const pad = lo === 0 ? 1 : Math.abs(lo) * 0.1;
    lo -= pad;
    hi += pad;
  }
  const step = niceStep(hi - lo, targetCount);
  return [roundTo(Math.floor(lo / step) * step, step), roundTo(Math.ceil(hi / step) * step, step)];
}

/** Tick values from `min` to `max` (inclusive, within floating tolerance) every `step`. */
export function ticksFor(domain: Domain, targetCount = 5): number[] {
  const [lo, hi] = domain;
  if (!(hi > lo)) return [lo];
  const step = niceStep(hi - lo, targetCount);
  const first = Math.ceil(lo / step - 1e-9) * step;
  const out: number[] = [];
  for (let v = first; v <= hi + step * 1e-9; v += step) {
    out.push(roundTo(v, step));
    if (out.length > 50) break;
  }
  return out;
}

/** Linear mapping from a domain to a pixel range. A zero-width domain maps to the range midpoint. */
export function linearScale(domain: Domain, range: Domain): (value: number) => number {
  const [d0, d1] = domain;
  const [r0, r1] = range;
  const span = d1 - d0;
  if (span === 0) {
    const mid = (r0 + r1) / 2;
    return () => mid;
  }
  const k = (r1 - r0) / span;
  return (value: number) => r0 + (value - d0) * k;
}

export function clamp(value: number, min: number, max: number): number {
  return value < min ? min : value > max ? max : value;
}

/** Removes floating noise such as 0.30000000000000004 relative to the step's precision. */
function roundTo(value: number, step: number): number {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)) + 2);
  const rounded = Number(value.toFixed(Math.min(decimals, 12)));
  return Object.is(rounded, -0) ? 0 : rounded;
}
