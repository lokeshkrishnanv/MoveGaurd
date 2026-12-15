/**
 * Per-frame annotations for the skeleton replay, computed from the replay landmarks themselves
 * (frontal: hip–knee–ankle lines and knee-in angle arcs; side view: knee bend and trunk line).
 * Angles use the same definition as ANALYSIS_SPEC §7 (2D, pixel space). No JSX.
 */
import { findThreshold, type AssessmentType, type CameraView, type KeyFrameKind, type MovementTag, type ReplayData, type Side } from '@moveguard/core';
import type { PoseAnnotation } from '@moveguard/ui';

const IDX = {
  left: { shoulder: 11, hip: 23, knee: 25, ankle: 27 },
  right: { shoulder: 12, hip: 24, knee: 26, ankle: 28 },
} as const;
const OTHER: Readonly<Record<Side, Side>> = { left: 'right', right: 'left' };
const MIN_VISIBILITY = 0.5;

interface Pt {
  x: number;
  y: number;
  v: number;
}

function point(frame: readonly number[], i: number, w: number, h: number): Pt | null {
  const o = i * 4;
  const x = frame[o];
  const y = frame[o + 1];
  const v = frame[o + 3];
  if (x === undefined || y === undefined || !Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x: x * w, y: y * h, v: v ?? 0 };
}

function legVisible(frame: readonly number[], side: Side, w: number, h: number): { hip: Pt; knee: Pt; ankle: Pt } | null {
  const s = IDX[side];
  const hip = point(frame, s.hip, w, h);
  const knee = point(frame, s.knee, w, h);
  const ankle = point(frame, s.ankle, w, h);
  if (!hip || !knee || !ankle) return null;
  if (hip.v < MIN_VISIBILITY || knee.v < MIN_VISIBILITY || ankle.v < MIN_VISIBILITY) return null;
  return { hip, knee, ankle };
}

/** Signed frontal-plane knee-in angle in degrees (+ = knee inside the hip–ankle line), or null. */
export function kneeInAngle(frame: readonly number[], side: Side, width: number, height: number): number | null {
  const leg = legVisible(frame, side, width, height);
  const otherHip = point(frame, IDX[OTHER[side]].hip, width, height);
  if (!leg || !otherHip) return null;
  const { hip, knee, ankle } = leg;
  const tx = knee.x - hip.x, ty = knee.y - hip.y;
  const ux = ankle.x - knee.x, uy = ankle.y - knee.y;
  const ex = ankle.x - hip.x, ey = ankle.y - hip.y;
  const lt = Math.hypot(tx, ty), lu = Math.hypot(ux, uy), le2 = ex * ex + ey * ey;
  if (!(lt > 0 && lu > 0 && le2 > 0)) return null;
  const c = Math.max(-1, Math.min(1, (tx * ux + ty * uy) / (lt * lu)));
  const theta = (Math.acos(c) * 180) / Math.PI;
  const proj = (tx * ex + ty * ey) / le2;
  const px = tx - proj * ex, py = ty - proj * ey;
  const sign = Math.sign(px * (otherHip.x - hip.x) + py * (otherHip.y - hip.y));
  return sign * theta;
}

/** Knee bend in degrees (0 = straight leg) from 2D landmarks, or null. */
export function kneeBend(frame: readonly number[], side: Side, width: number, height: number): number | null {
  const leg = legVisible(frame, side, width, height);
  if (!leg) return null;
  const { hip, knee, ankle } = leg;
  const ax = hip.x - knee.x, ay = hip.y - knee.y, bx = ankle.x - knee.x, by = ankle.y - knee.y;
  const la = Math.hypot(ax, ay), lb = Math.hypot(bx, by);
  if (!(la > 0 && lb > 0)) return null;
  const c = Math.max(-1, Math.min(1, (ax * bx + ay * by) / (la * lb)));
  return 180 - (Math.acos(c) * 180) / Math.PI;
}

export interface AnnotationContext {
  view: CameraView;
  width: number;
  height: number;
  /** Sides tagged with knee_valgus */
  flaggedSides: ReadonlySet<Side>;
  /** Knee-in angle where the screening threshold starts (deg) */
  kneeInConcern: number;
}

export function annotateFrame(frame: readonly number[] | null | undefined, ctx: AnnotationContext): PoseAnnotation[] {
  if (!frame || frame.length < 132) return [];
  const { width: w, height: h } = ctx;
  const out: PoseAnnotation[] = [];

  if (ctx.view === 'frontal') {
    const flaggedKnees: number[] = [];
    for (const side of ['left', 'right'] as const) {
      const angle = kneeInAngle(frame, side, w, h);
      if (angle === null) continue;
      const s = IDX[side];
      const over = ctx.flaggedSides.has(side) && angle >= ctx.kneeInConcern;
      out.push({ kind: 'line', points: [s.hip, s.knee, s.ankle], tone: side, dashed: true });
      out.push({
        kind: 'angle',
        vertex: s.knee,
        from: s.hip,
        to: s.ankle,
        label: `${Math.round(Math.abs(angle))}° ${angle >= 0 ? 'in' : 'out'}`,
        tone: over ? 'highlight' : side,
      });
      if (over) flaggedKnees.push(s.knee);
    }
    if (flaggedKnees.length) out.push({ kind: 'highlight', landmarks: flaggedKnees });
    return out;
  }

  // Side view: the side nearer the camera is the better-tracked one.
  const vis = (side: Side) => {
    const s = IDX[side];
    return [s.hip, s.knee, s.ankle].reduce((sum, i) => sum + (frame[i * 4 + 3] ?? 0), 0);
  };
  const near: Side = vis('left') >= vis('right') ? 'left' : 'right';
  const s = IDX[near];
  const bend = kneeBend(frame, near, w, h);
  const shoulder = point(frame, s.shoulder, w, h);
  const hip = point(frame, s.hip, w, h);
  if (shoulder && hip && shoulder.v >= MIN_VISIBILITY && hip.v >= MIN_VISIBILITY) {
    out.push({ kind: 'line', points: [s.shoulder, s.hip], tone: 'muted', dashed: true });
  }
  if (bend !== null) {
    out.push({ kind: 'line', points: [s.hip, s.knee, s.ankle], tone: near, dashed: true });
    out.push({ kind: 'angle', vertex: s.knee, from: s.hip, to: s.ankle, label: `${Math.round(bend)}° bend`, tone: near });
  }
  return out;
}

/** Memoised annotator for PoseReplay's `annotate` prop. */
export function makeReplayAnnotator(
  replay: Pick<ReplayData, 'landmarks' | 'video'>,
  type: AssessmentType,
  view: CameraView,
  tags: readonly MovementTag[],
): (frameIndex: number) => PoseAnnotation[] {
  const flagged = new Set<Side>();
  for (const t of tags) if (t.id === 'knee_valgus') (t.side ? [t.side] : (['left', 'right'] as const)).forEach((s) => flagged.add(s));
  const ctx: AnnotationContext = {
    view,
    width: replay.video.width || 1,
    height: replay.video.height || 1,
    flaggedSides: flagged,
    kneeInConcern: findThreshold('knee_in_angle_peak', type)?.concernStart ?? 10,
  };
  const cache = new Map<number, PoseAnnotation[]>();
  return (i: number) => {
    let a = cache.get(i);
    if (!a) {
      a = annotateFrame(replay.landmarks[i], ctx);
      cache.set(i, a);
    }
    return a;
  };
}

export function nearestFrameIndex(times: readonly number[], t: number): number {
  if (!times.length) return 0;
  let best = 0;
  let bestDiff = Infinity;
  for (let i = 0; i < times.length; i++) {
    const d = Math.abs(times[i]! - t);
    if (d < bestDiff) {
      bestDiff = d;
      best = i;
    }
  }
  return best;
}

export interface KeyFrameStill {
  index: number;
  t: number;
  kind: KeyFrameKind;
  label: string;
}

const KIND_PRIORITY: readonly KeyFrameKind[] = ['peak_knee_in', 'initial_contact', 'peak_flexion', 'bottom', 'stabilized', 'foot_strike'];

/** Up to `max` important frames (one per kind; two for foot strikes and peak knee-in), in time order, that have a pose. */
export function pickKeyFrameStills(replay: Pick<ReplayData, 't' | 'landmarks' | 'keyFrames'>, max = 4): KeyFrameStill[] {
  const picked: KeyFrameStill[] = [];
  for (const kind of KIND_PRIORITY) {
    const limit = kind === 'foot_strike' || kind === 'peak_knee_in' ? 2 : 1;
    for (const k of replay.keyFrames.filter((f) => f.kind === kind).slice(0, limit)) {
      if (picked.length >= max) break;
      const index = nearestFrameIndex(replay.t, k.t);
      if (!replay.landmarks[index] || picked.some((p) => p.index === index)) continue;
      picked.push({ index, t: k.t, kind, label: k.label });
    }
  }
  return picked.sort((a, b) => a.t - b.t);
}
