/** Offline analysis entry points: extractFeatures and summarizeTracking (ANALYSIS_SPEC §3–§7). */
import type { AssessmentType, CameraView, FeatureSet, PoseFrame, RecordedSession, TrackingSummary, VideoGeometry } from '../types';
import { getProtocol } from '../protocols/index';
import { type MetricContext, METRIC_LAYOUT, computeMetrics, nullMetrics } from './metrics';
import { type PreparedSession, prepareFrames } from './preprocess';
import { computeTrackingSummary } from './tracking';
import { detectView } from './view';

/**
 * Bumped with ANALYSIS_SPEC: v2 adds consistency and form drift for every assessment type; v3 accepts jump landings
 * followed by another jump once the landing window passed, and rejects squat reps in which the feet left the floor.
 */
export const ANALYSIS_VERSION = 'analysis-v3';

const FAILURE_MESSAGES = {
  insufficient_tracking: 'Your body was not tracked clearly enough to analyse this recording.',
  no_valid_reps: 'No complete repetitions were detected in this recording.',
} as const;

/** Frames with finite, strictly increasing timestamps (others are dropped, never reordered). */
export function sanitizeFrames(frames: readonly PoseFrame[] | undefined | null): PoseFrame[] {
  const out: PoseFrame[] = [];
  if (!Array.isArray(frames)) return out;
  let prev = -Infinity;
  for (const f of frames) {
    if (!f || !Number.isFinite(f.t) || f.t <= prev) continue;
    prev = f.t;
    out.push({
      t: f.t,
      landmarks: Array.isArray(f.landmarks) && f.landmarks.length >= 33 ? f.landmarks : null,
      world: Array.isArray(f.world) && f.world.length >= 33 ? f.world : null,
    });
  }
  return out;
}

const validVideo = (v: VideoGeometry | undefined): v is VideoGeometry =>
  !!v && Number.isFinite(v.width) && Number.isFinite(v.height) && v.width > 0 && v.height > 0;

function requiredRepsFor(type: AssessmentType): number {
  try {
    return getProtocol(type).requiredReps;
  } catch {
    return 0;
  }
}

interface Analysed {
  features: FeatureSet;
  prep: PreparedSession | null;
}

function analyse(session: RecordedSession): Analysed {
  const type = session.type;
  const known = !!METRIC_LAYOUT[type];
  const view: CameraView = session.view === 'sagittal' ? 'sagittal' : 'frontal';
  const requiredReps = requiredRepsFor(type);
  const frames = sanitizeFrames(session.frames);
  const video: VideoGeometry = validVideo(session.video) ? session.video : { width: 1, height: 1, mirrored: false };
  const prep = prepareFrames(frames, video);
  const detected = detectView(frames, prep.mask, video, prep.scale?.torsoLengthPx ?? null);
  const base = { analysisVersion: ANALYSIS_VERSION, assessmentType: type, view };

  if (!known || !validVideo(session.video) || !prep.scale || !prep.grid) {
    const tracking = computeTrackingSummary(prep, detected, view, 0, requiredReps);
    return {
      prep,
      features: {
        ...base,
        metrics: known ? nullMetrics(type, 'insufficient_tracking') : [],
        reps: [],
        tracking,
        scale: prep.scale,
        failure: { reason: 'insufficient_tracking', message: FAILURE_MESSAGES.insufficient_tracking },
      },
    };
  }
  const ctx: MetricContext = { type, view, detected: detected.view, grid: prep.grid, scale: prep.scale, hasWorld: prep.hasWorld };
  const result = computeMetrics(ctx);
  const tracking = computeTrackingSummary(prep, detected, view, result.validReps, requiredReps);
  const features: FeatureSet = { ...base, metrics: result.metrics, reps: result.reps, tracking, scale: prep.scale };
  if (result.validReps === 0) features.failure = { reason: 'no_valid_reps', message: FAILURE_MESSAGES.no_valid_reps };
  return { features, prep };
}

/** Full offline analysis of a recorded session. Never throws and never invents values: unavailable metrics are null with a reason. */
export function extractFeatures(session: RecordedSession): FeatureSet {
  try {
    return analyse(session).features;
  } catch {
    // Defensive: malformed input that slipped past validation still yields an honest failure.
    const type = session?.type;
    return {
      analysisVersion: ANALYSIS_VERSION,
      assessmentType: type,
      view: session?.view === 'sagittal' ? 'sagittal' : 'frontal',
      metrics: type && METRIC_LAYOUT[type] ? nullMetrics(type, 'insufficient_tracking') : [],
      reps: [],
      tracking: emptyTracking(type),
      scale: null,
      failure: { reason: 'insufficient_tracking', message: FAILURE_MESSAGES.insufficient_tracking },
    };
  }
}

function emptyTracking(type: AssessmentType | undefined): TrackingSummary {
  return {
    frameCount: 0,
    durationMs: 0,
    validFrameRatio: 0,
    meanVisibility: 0,
    lowerLimbVisibility: 0,
    longestGapMs: 0,
    jitter: 0,
    detectedView: 'ambiguous',
    viewScore: 0.5,
    validReps: 0,
    requiredReps: type ? requiredRepsFor(type) : 0,
    confidence: 0,
    confidenceLevel: 'low',
  };
}

/** Tracking summary only (also used by the live UI after recording). `validReps` comes from the caller. */
export function summarizeTracking(session: RecordedSession, validReps: number): TrackingSummary {
  try {
    const frames = sanitizeFrames(session.frames);
    const video: VideoGeometry = validVideo(session.video) ? session.video : { width: 1, height: 1, mirrored: false };
    const view: CameraView = session.view === 'sagittal' ? 'sagittal' : 'frontal';
    const prep = prepareFrames(frames, video);
    const detected = detectView(frames, prep.mask, video, prep.scale?.torsoLengthPx ?? null);
    return computeTrackingSummary(prep, detected, view, Math.max(0, Math.floor(validReps) || 0), requiredRepsFor(session.type));
  } catch {
    return emptyTracking(session?.type);
  }
}
