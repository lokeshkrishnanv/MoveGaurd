/**
 * Product demonstration model: simulated sessions from the synthetic rig, analysed by the real
 * @moveguard/core pipeline (extractFeatures → scoreHeuristic → buildReplay). Nothing here is a real person
 * or a real assessment; every number shown in the demo is computed from these simulated keypoints.
 */
import {
  buildReplay,
  extractFeatures,
  formatMetricValue,
  getErrorTag,
  metricLabel,
  scoreHeuristic,
  synthesizeSession,
  type AssessmentType,
  type FeatureSet,
  type MetricId,
  type MetricValue,
  type ReplayData,
  type RiskResult,
  type Side,
  type SyntheticSessionSpec,
} from '@moveguard/core';

export type DemoScenarioId = 'controlled' | 'knee-in' | 'stiff' | 'fatigue';

export interface DemoScenario {
  id: DemoScenarioId;
  /** Selector label */
  label: string;
  /** One sentence describing the simulated movement */
  description: string;
  type: AssessmentType;
  spec: SyntheticSessionSpec;
}

/** Fixed seeds: the demo shows the same simulated sessions on every visit. */
export const DEMO_SCENARIOS: readonly DemoScenario[] = [
  {
    id: 'controlled',
    label: 'Controlled landing',
    description: 'Three landings from a low box with a soft knee bend and the knees tracking over the toes.',
    type: 'jump_landing',
    spec: { type: 'jump_landing', reps: 3, seed: 4101, leadOutSec: 0.6, params: { landingFlexion: 70, kneeValgusL: 1, kneeValgusR: 1 } },
  },
  {
    id: 'knee-in',
    label: 'Knee moves inward on landing',
    description: 'Three landings from a low box where the right knee drifts inward as the landing is absorbed.',
    type: 'jump_landing',
    spec: { type: 'jump_landing', reps: 3, seed: 4102, leadOutSec: 0.6, params: { landingFlexion: 60, kneeValgusR: 18 } },
  },
  {
    id: 'stiff',
    label: 'Stiff landing',
    description: 'Three landings with little knee bend after touchdown, so each landing is absorbed abruptly.',
    type: 'jump_landing',
    spec: { type: 'jump_landing', reps: 3, seed: 4103, leadOutSec: 0.6, params: { landingFlexion: 22 } },
  },
  {
    id: 'fatigue',
    label: 'Squat with fatigue drift',
    description: 'Nine body-weight squats that get shallower while the knees drift inward over the set.',
    type: 'squat',
    spec: { type: 'squat', reps: 9, seed: 4104, leadOutSec: 0.6, params: { fatigueDrift: 1, kneeValgusL: 4, kneeValgusR: 4 } },
  },
];

export const DEMO_DATA_LABEL = 'Demonstration data: simulated movement, not a real person or a real assessment';
export const DEMO_SCORE_SOURCE = 'Development heuristic (not validated)';

export interface DemoSeries {
  /** Replay frame times (ms) */
  t: number[];
  /** Signed on-screen knee-in angle per replay frame (deg, + = inward), null when not computable */
  kneeInLeft: (number | null)[];
  kneeInRight: (number | null)[];
}

export interface DemoMeasurement {
  id: MetricId;
  label: string;
  left?: string;
  right?: string;
  value?: string;
  /** Short explanation of what the number means */
  note: string;
}

export interface DemoFinding {
  id: string;
  label: string;
  /** Sides the finding was produced for (empty when it concerns both or neither) */
  sides: Side[];
}

export interface DemoResult {
  scenario: DemoScenario;
  features: FeatureSet;
  risk: RiskResult;
  replay: ReplayData;
  /** Replay landmarks re-framed (uniform zoom around the body) for display only; measurements use `replay` */
  display: (number[] | null)[];
  /** A short list of key moments for the jump-to buttons */
  keyMoments: ReplayData['keyFrames'];
  /** Smoothed per-frame knee-in angles (display aid) */
  series: DemoSeries;
  /** Index of the replay frame where the strongest knee-in occurs (null when none) */
  peakKneeInFrame: number | null;
  measurements: DemoMeasurement[];
  findings: DemoFinding[];
}

const cache = new Map<DemoScenarioId, DemoResult>();

export function getScenario(id: DemoScenarioId): DemoScenario {
  return DEMO_SCENARIOS.find((s) => s.id === id) ?? DEMO_SCENARIOS[0]!;
}

/** Runs the full analysis for one scenario (memoised; the first call per scenario does the work). */
export function computeDemo(id: DemoScenarioId): DemoResult {
  const hit = cache.get(id);
  if (hit) return hit;
  const scenario = getScenario(id);
  const session = synthesizeSession(scenario.spec);
  const features = extractFeatures(session);
  const risk = scoreHeuristic(features);
  const replay = buildReplay(session, features);
  const series = kneeInSeries(replay);
  const framing = displayFraming(replay.landmarks, replay.video, 1);
  const result: DemoResult = {
    scenario,
    features,
    risk,
    replay,
    display: replay.landmarks.map((f) => (f ? applyFraming(f, framing) : null)),
    keyMoments: keyMoments(replay, scenario.type),
    series,
    peakKneeInFrame: peakFrame(series),
    measurements: measurementsFor(features),
    findings: findingsFor(risk),
  };
  cache.set(id, result);
  return result;
}

/** Landmark indices (MediaPipe): hips 23/24, knees 25/26, ankles 27/28 (left/right). */
export const LEG = {
  left: { hip: 23, knee: 25, ankle: 27, otherHip: 24 },
  right: { hip: 24, knee: 26, ankle: 28, otherHip: 23 },
} as const;

/**
 * Signed 2D knee-in angle in pixel space (docs/ANALYSIS_SPEC.md §7): the angle between thigh and shank,
 * positive when the knee sits medially of the hip–ankle line. Returns null for missing or low-visibility points.
 */
export function kneeInAngle(flat: readonly number[] | null, side: Side, width: number, height: number): number | null {
  if (!flat || flat.length < 132) return null;
  const leg = LEG[side];
  const p = (i: number) => ({ x: flat[i * 4]! * width, y: flat[i * 4 + 1]! * height, v: flat[i * 4 + 3]! });
  const H = p(leg.hip), K = p(leg.knee), A = p(leg.ankle), O = p(leg.otherHip);
  if (H.v < 0.5 || K.v < 0.5 || A.v < 0.5) return null;
  const t = { x: K.x - H.x, y: K.y - H.y };
  const s = { x: A.x - K.x, y: A.y - K.y };
  const lt = Math.hypot(t.x, t.y), ls = Math.hypot(s.x, s.y);
  if (lt < 1e-6 || ls < 1e-6) return null;
  const cos = Math.min(1, Math.max(-1, (t.x * s.x + t.y * s.y) / (lt * ls)));
  const theta = (Math.acos(cos) * 180) / Math.PI;
  // Perpendicular offset of K from the line H→A, projected on the medial direction (this hip → other hip).
  const ha = { x: A.x - H.x, y: A.y - H.y };
  const lha = Math.hypot(ha.x, ha.y);
  if (lha < 1e-6) return null;
  const proj = ((K.x - H.x) * ha.x + (K.y - H.y) * ha.y) / (lha * lha);
  const offset = { x: K.x - (H.x + proj * ha.x), y: K.y - (H.y + proj * ha.y) };
  const medial = { x: O.x - H.x, y: O.y - H.y };
  const sign = Math.sign(offset.x * medial.x + offset.y * medial.y) || 1;
  return sign * theta;
}

/** Centered moving average that skips missing values (window in samples, odd). */
export function smooth(values: readonly (number | null)[], window = 7): (number | null)[] {
  const half = Math.floor(window / 2);
  return values.map((v, i) => {
    if (v === null) return null;
    let sum = 0, n = 0;
    for (let j = Math.max(0, i - half); j <= Math.min(values.length - 1, i + half); j++) {
      const w = values[j];
      if (w !== null && w !== undefined) {
        sum += w;
        n++;
      }
    }
    return n > 0 ? sum / n : null;
  });
}

export function kneeInSeries(replay: ReplayData): DemoSeries {
  const { width, height } = replay.video;
  return {
    t: replay.t.slice(),
    kneeInLeft: smooth(replay.landmarks.map((f) => kneeInAngle(f, 'left', width, height))),
    kneeInRight: smooth(replay.landmarks.map((f) => kneeInAngle(f, 'right', width, height))),
  };
}

export interface Framing {
  cx: number;
  cy: number;
  k: number;
}

/**
 * Uniform zoom that fits the body (all visible landmarks over all frames) into a box of `boxAspect` drawn with
 * fit "cover". Uniform scaling of normalised coordinates preserves on-screen angles.
 */
export function displayFraming(frames: readonly (ArrayLike<number> | null)[], video: { width: number; height: number }, boxAspect: number, fill = 0.84): Framing {
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
  for (const f of frames) {
    if (!f) continue;
    for (let i = 0; i + 3 < f.length; i += 4) {
      if (f[i + 3]! < 0.3) continue; // include faint limbs (drawn dashed) so they stay inside the box
      const x = f[i]!, y = f[i + 1]!;
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
  }
  if (!Number.isFinite(minX)) return { cx: 0.5, cy: 0.5, k: 1 };
  const frameAspect = video.width / video.height;
  const visW = Math.min(1, boxAspect / frameAspect);
  const visH = Math.min(1, frameAspect / boxAspect);
  const k = Math.max(1, Math.min((fill * visH) / Math.max(1e-3, maxY - minY), (fill * visW) / Math.max(1e-3, maxX - minX), 3));
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, k };
}

export function applyFraming(flat: ArrayLike<number>, f: Framing): number[] {
  const out = Array.from(flat);
  for (let i = 0; i + 3 < out.length; i += 4) {
    out[i] = 0.5 + (out[i]! - f.cx) * f.k;
    out[i + 1] = 0.5 + (out[i + 1]! - f.cy) * f.k;
  }
  return out;
}

/** First landing's phases (or first and last squat bottoms) plus the peak knee-in moments. */
export function keyMoments(replay: ReplayData, type: AssessmentType): ReplayData['keyFrames'] {
  const kf = replay.keyFrames;
  const out: ReplayData['keyFrames'] = kf.filter((k) => k.kind === 'peak_knee_in');
  if (type === 'jump_landing') {
    const contact = kf.find((k) => k.kind === 'initial_contact');
    if (contact) {
      out.push(contact);
      const flex = kf.find((k) => k.kind === 'peak_flexion' && k.t >= contact.t);
      const settled = kf.find((k) => k.kind === 'stabilized' && k.t >= contact.t);
      if (flex) out.push(flex);
      if (settled) out.push(settled);
    }
  } else {
    const bottoms = kf.filter((k) => k.kind === 'bottom');
    if (bottoms[0]) out.push(bottoms[0]);
    if (bottoms.length > 1) out.push(bottoms[bottoms.length - 1]!);
  }
  return out.sort((a, b) => a.t - b.t);
}

function peakFrame(series: DemoSeries): number | null {
  let best = -Infinity, idx: number | null = null;
  for (let i = 0; i < series.t.length; i++) {
    const v = Math.max(series.kneeInLeft[i] ?? -Infinity, series.kneeInRight[i] ?? -Infinity);
    if (v > best) {
      best = v;
      idx = i;
    }
  }
  return idx;
}

/** Index of the replay frame closest to time `t` (ms). */
export function frameAt(replay: ReplayData, t: number): number {
  let best = 0, dist = Infinity;
  replay.t.forEach((ft, i) => {
    const d = Math.abs(ft - t);
    if (d < dist) {
      dist = d;
      best = i;
    }
  });
  return best;
}

export function metric(features: FeatureSet, id: MetricId, side?: Side): MetricValue | undefined {
  return features.metrics.find((m) => m.id === id && (side === undefined ? m.side === undefined : m.side === side));
}

export function metricText(features: FeatureSet, id: MetricId, side?: Side): string {
  const m = metric(features, id, side);
  return m ? formatMetricValue(m.value, m.unit) : 'Unavailable';
}

const NOTES: Partial<Record<MetricId, string>> = {
  knee_in_angle_peak: 'How far each knee moved inward of the hip–ankle line at its peak.',
  knee_flexion_initial_contact: 'Knee bend at the moment each foot touched down.',
  knee_flexion_excursion: 'Extra knee bend after touchdown. More bend absorbs the landing more gradually.',
  time_to_stabilize: 'Time from touchdown until the hips stopped moving.',
  squat_depth: 'How far the hips dropped, in leg lengths.',
  form_drift_knee_in: 'Change in peak knee-in between the first and last third of the set.',
  form_drift_depth: 'How much shallower the last third of the set was than the first.',
  movement_consistency: 'How similar the repetitions were to each other.',
};

function perSide(features: FeatureSet, id: MetricId): DemoMeasurement {
  return {
    id,
    label: metricLabel(id),
    left: metricText(features, id, 'left'),
    right: metricText(features, id, 'right'),
    note: NOTES[id] ?? '',
  };
}

function single(features: FeatureSet, id: MetricId): DemoMeasurement {
  return { id, label: metricLabel(id), value: metricText(features, id), note: NOTES[id] ?? '' };
}

function measurementsFor(features: FeatureSet): DemoMeasurement[] {
  if (features.assessmentType === 'jump_landing') {
    return [
      perSide(features, 'knee_flexion_initial_contact'),
      perSide(features, 'knee_flexion_excursion'),
      single(features, 'time_to_stabilize'),
    ];
  }
  return [
    single(features, 'squat_depth'),
    single(features, 'form_drift_depth'),
    single(features, 'form_drift_knee_in'),
    single(features, 'movement_consistency'),
  ];
}

function findingsFor(risk: RiskResult): DemoFinding[] {
  // One entry per tag; sides listed when the tag was produced for a specific side.
  const byId = new Map<string, Set<Side>>();
  for (const tag of risk.tags) {
    const sides = byId.get(tag.id) ?? new Set<Side>();
    if (tag.side) sides.add(tag.side);
    byId.set(tag.id, sides);
  }
  return [...byId.entries()].map(([id, sides]) => ({
    id,
    label: getErrorTag(id as RiskResult['tags'][number]['id']).label,
    sides: (['left', 'right'] as const).filter((s) => sides.has(s)),
  }));
}
