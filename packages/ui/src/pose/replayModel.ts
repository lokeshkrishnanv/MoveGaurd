/** Pure timeline helpers for <PoseReplay>. */
import { LANDMARK_COUNT } from '@moveguard/core';

export const REPLAY_SPEEDS = [0.25, 0.5, 1] as const;
export type ReplaySpeed = (typeof REPLAY_SPEEDS)[number];

/**
 * Frame times relative to the first frame (ms). Uses `t` when it is complete, finite and non-decreasing;
 * otherwise derives times from `fps`.
 */
export function buildTimeline(t: readonly number[] | undefined, frameCount: number, fps: number): number[] {
  const count = Math.max(0, frameCount);
  const usable =
    !!t &&
    t.length >= count &&
    t.slice(0, count).every((v, i, arr) => Number.isFinite(v) && (i === 0 || v >= arr[i - 1]));
  if (usable && t) {
    const t0 = t[0] ?? 0;
    return t.slice(0, count).map((v) => v - t0);
  }
  const step = 1000 / (fps > 0 && Number.isFinite(fps) ? fps : 30);
  return Array.from({ length: count }, (_, i) => i * step);
}

/** Index of the last frame whose time is ≤ `time` (binary search); clamps to the valid range. */
export function frameIndexAt(times: readonly number[], time: number): number {
  const n = times.length;
  if (n === 0) return 0;
  if (!(time > times[0])) return 0;
  if (time >= times[n - 1]) return n - 1;
  let lo = 0;
  let hi = n - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (times[mid] <= time) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** Index of the frame nearest to `time`. */
export function nearestFrameIndex(times: readonly number[], time: number): number {
  const i = frameIndexAt(times, time);
  if (i + 1 < times.length && Math.abs(times[i + 1] - time) < Math.abs(times[i] - time)) return i + 1;
  return i;
}

export function clampFrame(index: number, count: number): number {
  if (count <= 0) return 0;
  return Math.max(0, Math.min(count - 1, Math.round(index)));
}

/** "1.24 s" */
export function formatSeconds(ms: number): string {
  return `${(Math.max(0, ms) / 1000).toFixed(2)} s`;
}

export function speedLabel(speed: number): string {
  return `${speed}×`;
}

/** A frame is drawable when it has all 33 × 4 numbers. */
export function isPoseFrame(frame: readonly number[] | null | undefined): frame is readonly number[] {
  return !!frame && frame.length >= LANDMARK_COUNT * 4;
}

/**
 * Floor height estimate (normalised y) from heel and toe landmarks across frames: the 90th percentile of the
 * lowest visible foot point. Null when the feet are never visible.
 */
export function estimateFloorY(frames: readonly (readonly number[] | null)[], visibilityThreshold = 0.5): number | null {
  const lows: number[] = [];
  for (const f of frames) {
    if (!isPoseFrame(f)) continue;
    let low = -Infinity;
    for (const i of [29, 30, 31, 32]) {
      const y = f[i * 4 + 1];
      const v = f[i * 4 + 3];
      if (Number.isFinite(y) && v >= visibilityThreshold && y > low) low = y;
    }
    if (low > -Infinity) lows.push(low);
  }
  if (!lows.length) return null;
  lows.sort((a, b) => a - b);
  return lows[Math.min(lows.length - 1, Math.floor(lows.length * 0.9))];
}
