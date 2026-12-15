/**
 * Pixel statistics for the quality gate (docs/ANALYSIS_SPEC.md §13): mean luma, luma spread, person-box vs
 * background luma and background motion, from a 64×36 downscale of the raw camera frame taken every ~250 ms.
 * The computation is pure (unit-tested on synthetic ImageData); FrameStatsSampler does the canvas work.
 */
import type { FrameStats, Landmark } from '@moveguard/core';

/** Normalised box in raw camera-frame coordinates. */
export interface NormBox {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export const STATS_INTERVAL_MS = 250;
const LONG_SIDE = 64;

export interface PixelData {
  width: number;
  height: number;
  /** RGBA bytes, like ImageData.data */
  data: ArrayLike<number>;
}

/** Bounding box of the usable landmarks, padded by 10 % of its size (head and feet extend past the points). */
export function personBoxFromLandmarks(lms: readonly Landmark[] | null | undefined, minVisibility = 0.5): NormBox | null {
  if (!lms || lms.length === 0) return null;
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  let n = 0;
  for (const l of lms) {
    if (!l || !(l.visibility >= minVisibility) || !Number.isFinite(l.x) || !Number.isFinite(l.y)) continue;
    x0 = Math.min(x0, l.x);
    y0 = Math.min(y0, l.y);
    x1 = Math.max(x1, l.x);
    y1 = Math.max(y1, l.y);
    n++;
  }
  if (n < 4) return null;
  const padX = (x1 - x0) * 0.1 + 0.02;
  const padY = (y1 - y0) * 0.1 + 0.02;
  return {
    x0: Math.max(0, x0 - padX),
    y0: Math.max(0, y0 - padY),
    x1: Math.min(1, x1 + padX),
    y1: Math.min(1, y1 + padY),
  };
}

/** Rec. 601 luma per pixel (0..255). */
export function toGray(px: PixelData): Float32Array {
  const n = px.width * px.height;
  const gray = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const o = i * 4;
    gray[i] = 0.299 * px.data[o]! + 0.587 * px.data[o + 1]! + 0.114 * px.data[o + 2]!;
  }
  return gray;
}

/**
 * Stats for one sample. `prevGray` must come from the previous sample at the same size; background motion is
 * the mean absolute difference over pixels outside the person box (both samples), and is omitted when there is
 * no previous sample or no background left.
 */
export function computeFrameStats(
  px: PixelData,
  t: number,
  box: NormBox | null,
  prevGray: Float32Array | null,
): { stats: FrameStats; gray: Float32Array } {
  const { width: w, height: h } = px;
  const gray = toGray(px);
  const n = gray.length;
  let sum = 0;
  let sumSq = 0;
  for (let i = 0; i < n; i++) {
    sum += gray[i]!;
    sumSq += gray[i]! * gray[i]!;
  }
  const mean = n ? sum / n : 0;
  const variance = n ? Math.max(0, sumSq / n - mean * mean) : 0;
  const stats: FrameStats = { t, meanLuma: mean, lumaStd: Math.sqrt(variance) };

  if (box) {
    const bx0 = Math.floor(box.x0 * w);
    const bx1 = Math.ceil(box.x1 * w);
    const by0 = Math.floor(box.y0 * h);
    const by1 = Math.ceil(box.y1 * h);
    let pSum = 0;
    let pN = 0;
    let bSum = 0;
    let bN = 0;
    let motion = 0;
    const canDiff = !!prevGray && prevGray.length === n;
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const i = y * w + x;
        const inside = x >= bx0 && x < bx1 && y >= by0 && y < by1;
        if (inside) {
          pSum += gray[i]!;
          pN++;
        } else {
          bSum += gray[i]!;
          bN++;
          if (canDiff) motion += Math.abs(gray[i]! - prevGray![i]!);
        }
      }
    }
    if (pN > 0) stats.personLuma = pSum / pN;
    // Need a meaningful background region (at least 10 % of the frame) for background statistics.
    if (bN >= n * 0.1) {
      stats.backgroundLuma = bSum / bN;
      if (canDiff) stats.backgroundMotion = motion / bN;
    }
  } else if (prevGray && prevGray.length === n) {
    // Nobody detected: the whole frame is background.
    let motion = 0;
    for (let i = 0; i < n; i++) motion += Math.abs(gray[i]! - prevGray[i]!);
    stats.backgroundMotion = n ? motion / n : 0;
    stats.backgroundLuma = mean;
  }
  return { stats, gray };
}

/** Size of the downscaled sample: 64 px on the long side, keeping the frame's aspect ratio (64×36 for 16:9). */
export function sampleSize(videoWidth: number, videoHeight: number): { width: number; height: number } {
  if (!(videoWidth > 0) || !(videoHeight > 0)) return { width: LONG_SIDE, height: 36 };
  if (videoWidth >= videoHeight) return { width: LONG_SIDE, height: Math.max(1, Math.round((LONG_SIDE * videoHeight) / videoWidth)) };
  return { width: Math.max(1, Math.round((LONG_SIDE * videoWidth) / videoHeight)), height: LONG_SIDE };
}

/** Draws the raw (never mirrored) video into a tiny canvas and computes FrameStats. */
export class FrameStatsSampler {
  private canvas: HTMLCanvasElement | OffscreenCanvas | null = null;
  private ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null = null;
  private prevGray: Float32Array | null = null;
  private lastAt = -Infinity;

  /** Returns new stats at most every STATS_INTERVAL_MS, otherwise null. */
  maybeSample(video: HTMLVideoElement, t: number, nowMs: number, box: NormBox | null): FrameStats | null {
    if (nowMs - this.lastAt < STATS_INTERVAL_MS) return null;
    if (video.readyState < 2 || !(video.videoWidth > 0)) return null;
    this.lastAt = nowMs;
    const { width, height } = sampleSize(video.videoWidth, video.videoHeight);
    const ctx = this.context(width, height);
    if (!ctx) return null;
    try {
      ctx.drawImage(video, 0, 0, width, height);
      const img = ctx.getImageData(0, 0, width, height);
      const { stats, gray } = computeFrameStats(img, t, box, this.prevGray);
      this.prevGray = gray;
      return stats;
    } catch {
      return null;
    }
  }

  private context(width: number, height: number): CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null {
    if (this.canvas && this.canvas.width === width && this.canvas.height === height) return this.ctx;
    this.prevGray = null;
    if (!this.canvas) {
      this.canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(width, height) : document.createElement('canvas');
    }
    this.canvas.width = width;
    this.canvas.height = height;
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true }) as
      | CanvasRenderingContext2D
      | OffscreenCanvasRenderingContext2D
      | null;
    return this.ctx;
  }

  reset(): void {
    this.prevGray = null;
    this.lastAt = -Infinity;
  }
}
