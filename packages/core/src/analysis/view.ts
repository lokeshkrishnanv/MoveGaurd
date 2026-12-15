/** View detection (ANALYSIS_SPEC §5) on raw frames. */
import type { CameraView, DetectedView, PoseFrame, VideoGeometry } from '../types';
import { LANDMARK_COUNT } from '../pose/landmarks';
import { VIEW_FRONTAL_SWR, VIEW_SAGITTAL_SWR, VIEW_WINDOW_MS } from './constants';
import { medianOf } from './signal';

export interface ViewResult {
  view: DetectedView;
  /** median shoulder-width ratio |P11 − P12| / TL; NaN when unavailable */
  swr: number;
}

/**
 * SWR = median(|P11 − P12| / TL) over raw frames in which both shoulders are usable (after glitch removal), within
 * the first 1.5 s counted from the first such frame (t ≤ t_first + 1500 ms). Ambiguous without TL or frames.
 */
export function detectView(frames: readonly PoseFrame[], mask: Uint8Array, video: VideoGeometry, torsoLengthPx: number | null): ViewResult {
  if (!torsoLengthPx || !(torsoLengthPx > 0)) return { view: 'ambiguous', swr: Number.NaN };
  const ratios: number[] = [];
  let tStart: number | null = null;
  for (let i = 0; i < frames.length; i++) {
    if (mask[i * LANDMARK_COUNT + 11] !== 1 || mask[i * LANDMARK_COUNT + 12] !== 1) continue;
    const f = frames[i]!;
    if (tStart === null) tStart = f.t;
    if (f.t > tStart + VIEW_WINDOW_MS) break;
    const a = f.landmarks![11]!, b = f.landmarks![12]!;
    ratios.push(Math.hypot((a.x - b.x) * video.width, (a.y - b.y) * video.height) / torsoLengthPx);
  }
  const swr = medianOf(ratios);
  if (!Number.isFinite(swr)) return { view: 'ambiguous', swr };
  if (swr >= VIEW_FRONTAL_SWR) return { view: 'frontal', swr };
  if (swr <= VIEW_SAGITTAL_SWR) return { view: 'sagittal', swr };
  return { view: 'ambiguous', swr };
}

/** 1 = matches the protocol view, 0.5 = ambiguous, 0 = mismatch. */
export function viewScoreFor(detected: DetectedView, required: CameraView): number {
  if (detected === 'ambiguous') return 0.5;
  return detected === required ? 1 : 0;
}

/** A view-dependent metric is computed only for the protocol view and only when the detected view is not the opposite one. */
export function viewAllows(metricView: CameraView, required: CameraView, detected: DetectedView): boolean {
  return metricView === required && (detected === required || detected === 'ambiguous');
}
