/**
 * Stage timing for the scroll-driven transformation. Progress p runs 0..1 over the pinned section.
 * Every boundary used by the scene, the copy column and the pipeline row lives here.
 */

export type StageIndex = 0 | 1 | 2 | 3;

export interface StageDef {
  index: StageIndex;
  id: 'camera' | 'exploded' | 'intelligence' | 'connected';
  from: number;
  to: number;
  /** A representative progress value: used for the reduced-motion stills and for tests. */
  keyP: number;
}

export const STAGES: readonly StageDef[] = [
  { index: 0, id: 'camera', from: 0, to: 0.18, keyP: 0.12 },
  { index: 1, id: 'exploded', from: 0.18, to: 0.45, keyP: 0.42 },
  { index: 2, id: 'intelligence', from: 0.45, to: 0.75, keyP: 0.73 },
  { index: 3, id: 'connected', from: 0.75, to: 1, keyP: 1 },
];

/** Stage containing p (boundaries belong to the later stage; p is clamped to [0, 1]). */
export function stageAt(p: number): StageIndex {
  const q = Math.min(1, Math.max(0, Number.isFinite(p) ? p : 0));
  for (let i = STAGES.length - 1; i >= 0; i--) if (q >= STAGES[i]!.from) return STAGES[i]!.index;
  return 0;
}

/** 0..1 progress inside the stage containing p. */
export function stageProgress(p: number): number {
  const s = STAGES[stageAt(p)]!;
  const q = Math.min(1, Math.max(0, p));
  return s.to > s.from ? Math.min(1, (q - s.from) / (s.to - s.from)) : 0;
}

/**
 * Progress at which each pipeline step becomes active:
 * Camera input, Human pose tracking, 33 landmarks, Movement features, Risk model, Explanation.
 */
export const PIPELINE_AT: readonly number[] = [0.47, 0.53, 0.59, 0.63, 0.67, 0.71];

/** Number of active pipeline steps at p (0..6). */
export function pipelineCount(p: number): number {
  let n = 0;
  for (const at of PIPELINE_AT) if (p >= at) n++;
  return n;
}

/** Opacity of the pipeline row: visible through stage 3, gone before stage 4 settles. */
export function pipelineOpacityAt(p: number): number {
  const a = PIPELINE_AT[0]! - 0.03;
  const b = PIPELINE_AT[0]!;
  const fadeIn = Math.min(1, Math.max(0, (p - a) / (b - a)));
  const fadeOut = Math.min(1, Math.max(0, (p - 0.755) / 0.03));
  const i = fadeIn * fadeIn * (3 - 2 * fadeIn);
  const o = fadeOut * fadeOut * (3 - 2 * fadeOut);
  return Math.min(i, 1 - o);
}

/** Timing of the main beats (kept together so the scene, labels and tests agree). */
export const BEATS = {
  turn: [0, 0.18] as const,
  explode: [0.2, 0.37] as const,
  labels: [0.25, 0.3, 0.44, 0.47] as const,
  rays: [0.455, 0.49, 0.535, 0.56] as const,
  sensorGlow: [0.47, 0.51, 0.57, 0.6] as const,
  lift: [0.505, 0.6] as const,
  reassemble: [0.53, 0.645] as const,
  bones: [0.57, 0.615] as const,
  socFly: [0.595, 0.655] as const,
  features: [0.615, 0.665] as const,
  boardOut: [0.56, 0.64] as const,
  boardMorph: [0.62, 0.68] as const,
  batteryOut: [0.6, 0.67] as const,
  batteryMorph: [0.655, 0.715] as const,
  landmarksLabel: [0.585, 0.615, 0.74, 0.77] as const,
  readouts: [0.635, 0.67, 0.74, 0.77] as const,
  settle: [0.76, 0.9] as const,
  cardsOut: [0.77, 0.88] as const,
  /** The flex cables sit just under the display: they drop behind the device, then move out sideways. */
  flexBack: [0.755, 0.8] as const,
  flexOut: [0.79, 0.88] as const,
  cardsMorph: [0.82, 0.9] as const,
  exerciseSwap: [0.8, 0.86] as const,
  connectors: [0.88, 0.95] as const,
  /** Stage-4 measurement chip: in once the composition has settled, then kept to the end. */
  measures: [0.86, 0.92] as const,
} as const;
