/** Compact skeleton replay (raw keypoints, never video): ≤ 30 fps, ≤ 900 frames, key frames from rep events. */
import type { FeatureSet, KeyFrameKind, MetricValue, RecordedSession, ReplayData, Side } from '../types';
import { LANDMARK_COUNT } from '../pose/landmarks';

export const REPLAY_MAX_FPS = 30;
export const REPLAY_MAX_FRAMES = 900;
const MAX_KEYFRAMES = 24;

type KeyFrame = ReplayData['keyFrames'][number];

const r4 = (v: number) => (Number.isFinite(v) ? Math.round(v * 1e4) / 1e4 : 0);
const r2 = (v: number) => (Number.isFinite(v) ? Math.round(v * 100) / 100 : 0);

/** Frame indices on a uniform slot grid (one frame per slot, the first at or after slot − Δ/2). */
function pickFrames(times: readonly number[], intervalMs: number): number[] {
  const kept: number[] = [];
  if (times.length === 0) return kept;
  let slot = times[0]!;
  for (let i = 0; i < times.length; i++) {
    if (times[i]! < slot - intervalMs / 2) continue;
    kept.push(i);
    slot += intervalMs;
    while (slot - intervalMs / 2 <= times[i]!) slot += intervalMs;
  }
  return kept;
}

const sideLabel = (s: Side) => (s === 'left' ? 'left' : 'right');

function peakRepIndex(m: MetricValue | undefined): number | null {
  if (!m?.perRep) return null;
  let best = -Infinity, idx: number | null = null;
  m.perRep.forEach((v, i) => {
    if (v !== null && v > best) {
      best = v;
      idx = i;
    }
  });
  return idx;
}

function keyFramesFor(features: FeatureSet): KeyFrame[] {
  const out: KeyFrame[] = [];
  const valid = features.reps.filter((r) => r.valid);
  const type = features.assessmentType;
  if (type === 'running') {
    for (const side of ['left', 'right'] as const) {
      const strikes = valid.filter((r) => r.side === side && r.events.strikeT !== undefined);
      const mid = Math.floor(strikes.length / 2);
      for (const r of strikes.slice(Math.max(0, mid - 1), mid + 1)) out.push({ t: r.events.strikeT!, label: `Foot strike (${sideLabel(side)})`, kind: 'foot_strike', side });
    }
  } else {
    valid.forEach((r, i) => {
      const n = i + 1;
      const e = r.events;
      if (type === 'jump_landing') {
        if (e.initialContactT !== undefined) out.push({ t: e.initialContactT, label: `Landing ${n}: initial contact`, kind: 'initial_contact' });
        if (e.peakFlexionT !== undefined) out.push({ t: e.peakFlexionT, label: `Landing ${n}: deepest knee bend`, kind: 'peak_flexion' });
        if (e.stabilizedT !== undefined) out.push({ t: e.stabilizedT, label: `Landing ${n}: settled`, kind: 'stabilized' });
      } else if (e.bottomT !== undefined) {
        out.push({ t: e.bottomT, label: `Rep ${n}: bottom`, kind: 'bottom', ...(r.side ? { side: r.side } : {}) });
      }
    });
    // Peak knee-in: the rep with the highest per-rep value for each side.
    for (const side of ['left', 'right'] as const) {
      const m = features.metrics.find((x) => x.id === 'knee_in_angle_peak' && x.side === side);
      const pi = peakRepIndex(m);
      if (pi === null) continue;
      const reps = type === 'single_leg_squat' ? valid.filter((r) => r.side === side) : valid;
      const rep = reps[pi];
      const key = side === 'left' ? 'peakKneeInLeftT' : 'peakKneeInRightT';
      const t = rep?.events[key];
      if (t !== undefined) out.push({ t, label: `Peak knee-in (${sideLabel(side)} knee)`, kind: 'peak_knee_in', side });
    }
  }
  out.sort((a, b) => a.t - b.t);
  if (out.length <= MAX_KEYFRAMES) return out;
  // Keep peak knee-in markers, then evenly thin the rest.
  const priority = out.filter((k) => k.kind === 'peak_knee_in');
  const rest = out.filter((k) => k.kind !== 'peak_knee_in');
  const room = MAX_KEYFRAMES - priority.length;
  const step = rest.length / room;
  const thinned = Array.from({ length: room }, (_, i) => rest[Math.floor(i * step)]!);
  return [...priority, ...thinned].sort((a, b) => a.t - b.t);
}

/** Downsampled replay (≤ 30 fps, ≤ 900 frames) with key frames derived from reps/events. */
export function buildReplay(session: RecordedSession, features: FeatureSet): ReplayData {
  const frames = session.frames ?? [];
  const times = frames.map((f) => f.t);
  const duration = frames.length > 1 ? times[times.length - 1]! - times[0]! : 0;
  const interval = Math.max(1000 / REPLAY_MAX_FPS, duration / (REPLAY_MAX_FRAMES - 1));
  let idx = pickFrames(times, interval);
  if (idx.length > REPLAY_MAX_FRAMES) idx = idx.slice(0, REPLAY_MAX_FRAMES);
  const pack = (i: number): number[] | null => {
    const l = frames[i]!.landmarks;
    if (!l || l.length < LANDMARK_COUNT) return null;
    const out: number[] = [];
    for (let j = 0; j < LANDMARK_COUNT; j++) out.push(r4(l[j]!.x), r4(l[j]!.y), r4(l[j]!.z), r2(l[j]!.visibility));
    return out;
  };
  return {
    fps: Math.round((1000 / interval) * 100) / 100,
    t: idx.map((i) => times[i]!),
    landmarks: idx.map(pack),
    keyFrames: keyFramesFor(features),
    video: { width: session.video.width, height: session.video.height, mirrored: session.video.mirrored },
  };
}

export type { KeyFrameKind };
