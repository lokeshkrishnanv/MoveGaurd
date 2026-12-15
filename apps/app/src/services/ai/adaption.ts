/**
 * Client helper for MoveGuard's experimental movement-quality model trained with Adaption (owned by the
 * adaption-train agent). See docs/ml/ADAPTION_MODEL.md.
 *
 * The model was trained on UI-PRMD Vicon motion capture. A phone-camera squat (MediaPipe) only provides a
 * "camera-compatible" subset of its features, which the model was also trained on. Mapping (approximations
 * are deliberate and documented; they are the sensor domain gap, not hidden):
 *   duration_s           <- median duration of the valid reps (RepSegment endT - startT, ms -> s)
 *   knee_flex_range_l/r  <- knee_flexion_peak (left/right). Assumes ~0 deg standing flexion; MediaPipe reads
 *                           5-15 deg when standing, so this slightly over-states the range. Vicon side: tibia x range.
 *   pelvis_drop_ll       <- squat_depth (peak hip drop / leg length in the image) vs. pelvis-marker drop / ASIS-ankle length.
 *   knee_asym_pct        <- 100 |L - R| / max(mean(L, R), 10 deg) of the two knee values (same formula as training).
 *   front view only: knee_ankle_sep_ratio <- knee_ankle_separation_ratio (joint centres; training used lateral skin markers).
 *   side view only:  trunk_incl_peak      <- trunk_forward_lean_peak (2D image angle; training used a 3D angle).
 * Returns null whenever the model is unavailable (not configured, local preview, offline, error), so the UI can
 * simply hide the block.
 */
import type { AssessmentRecord, MetricId, Side } from '@moveguard/core';
import type { QualityModelResult } from './types';

export const QUALITY_MODEL_ENDPOINT = '/api/quality-model';
const ASYM_FLOOR_DEG = 10;
const LABELS = new Set(['likely_correct', 'likely_incorrect', 'uncertain']);

/**
 * Plain-language text for each label. The training labels are "performed correctly" vs "performed deliberately
 * non-optimally" by healthy volunteers, so the wording is about resemblance, never about injury or diagnosis.
 */
export const QUALITY_LABEL_TEXT: Readonly<Record<string, string>> = {
  likely_correct: 'Resembles the correctly performed deep squats the model learned from',
  likely_incorrect: 'Resembles the deliberately faulty deep squats the model learned from',
  uncertain: 'Not recognised as a deep squat, so no form label is given',
};

export interface QualityModelRequest {
  view: 'frontal' | 'sagittal';
  features: Record<string, number | null>;
}

function metric(record: AssessmentRecord, id: MetricId, side?: Side): number | null {
  const m = record.features.metrics.find((x) => x.id === id && (side === undefined || x.side === side));
  return m && typeof m.value === 'number' && Number.isFinite(m.value) ? m.value : null;
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

const inRange = (x: number | null, lo: number, hi: number): number | null => (x !== null && x >= lo && x <= hi ? x : null);

/** Builds the numbers-only request for a completed squat, or null when the record cannot be classified. */
export function toQualityModelRequest(record: AssessmentRecord): QualityModelRequest | null {
  if (record.type !== 'squat' || record.status !== 'completed') return null;
  const kneeL = inRange(metric(record, 'knee_flexion_peak', 'left'), 0, 180);
  const kneeR = inRange(metric(record, 'knee_flexion_peak', 'right'), 0, 180);
  const depth = inRange(metric(record, 'squat_depth'), 0, 2);
  if ((kneeL === null && kneeR === null) || depth === null) return null;
  const durations = record.features.reps
    .filter((r) => r.valid && r.endT > r.startT)
    .map((r) => (r.endT - r.startT) / 1000);
  const asym =
    kneeL !== null && kneeR !== null ? (100 * Math.abs(kneeL - kneeR)) / Math.max((kneeL + kneeR) / 2, ASYM_FLOOR_DEG) : null;
  const features: Record<string, number | null> = {
    duration_s: inRange(median(durations), 0.2, 20),
    knee_flex_range_l: kneeL,
    knee_flex_range_r: kneeR,
    pelvis_drop_ll: depth,
    knee_asym_pct: inRange(asym, 0, 1000),
  };
  if (record.view === 'frontal') features.knee_ankle_sep_ratio = inRange(metric(record, 'knee_ankle_separation_ratio'), 0, 10);
  else features.trunk_incl_peak = inRange(metric(record, 'trunk_forward_lean_peak'), 0, 180);
  return { view: record.view, features };
}

function isResult(x: unknown): x is QualityModelResult {
  if (!x || typeof x !== 'object') return false;
  const r = x as Record<string, unknown>;
  return typeof r.label === 'string' && LABELS.has(r.label) && typeof r.modelLabel === 'string' && typeof r.caveat === 'string';
}

/**
 * Asks the Adaption-trained model whether this squat looks like correct or incorrect form.
 * Resolves to null when unavailable; never throws.
 */
export async function classifySquatQuality(
  record: AssessmentRecord,
  opts: { fetchImpl?: typeof fetch; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<QualityModelResult | null> {
  const request = toQualityModelRequest(record);
  if (!request) return null;
  const controller = new AbortController();
  const onAbort = () => controller.abort();
  opts.signal?.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), opts.timeoutMs ?? 20_000);
  try {
    const res = await (opts.fetchImpl ?? fetch)(QUALITY_MODEL_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(request),
      signal: controller.signal,
    });
    if (!res.ok) return null;
    const body: unknown = await res.json();
    return isResult(body) ? { label: body.label, modelLabel: body.modelLabel, caveat: body.caveat } : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
    opts.signal?.removeEventListener('abort', onAbort);
  }
}
