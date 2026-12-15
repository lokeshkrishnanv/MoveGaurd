/** Mapping between normalised camera-frame coordinates and a drawing rectangle (contain / cover, mirrored). */
import type { FitMode, PoseRect } from './types';

export interface FitTransform {
  /** pixels per source pixel */
  scale: number;
  /** drawn frame size and top-left corner (may extend beyond the rect for 'cover') */
  width: number;
  height: number;
  offsetX: number;
  offsetY: number;
}

export function computeFit(source: { width: number; height: number }, rect: PoseRect, fit: FitMode = 'contain'): FitTransform {
  const sw = source.width > 0 ? source.width : rect.width || 1;
  const sh = source.height > 0 ? source.height : rect.height || 1;
  const sx = rect.width / sw;
  const sy = rect.height / sh;
  const scale = fit === 'cover' ? Math.max(sx, sy) : Math.min(sx, sy);
  const width = sw * scale;
  const height = sh * scale;
  return {
    scale,
    width,
    height,
    offsetX: rect.x + (rect.width - width) / 2,
    offsetY: rect.y + (rect.height - height) / 2,
  };
}

/** Normalised (x, y) → drawing coordinates. */
export function projectPoint(x: number, y: number, fit: FitTransform, mirrored = false): { x: number; y: number } {
  return { x: fit.offsetX + (mirrored ? 1 - x : x) * fit.width, y: fit.offsetY + y * fit.height };
}

/** Drawing coordinates → normalised (x, y) in the raw camera frame. */
export function unprojectPoint(px: number, py: number, fit: FitTransform, mirrored = false): { x: number; y: number } {
  const nx = fit.width ? (px - fit.offsetX) / fit.width : 0;
  const ny = fit.height ? (py - fit.offsetY) / fit.height : 0;
  return { x: mirrored ? 1 - nx : nx, y: ny };
}
