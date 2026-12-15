/**
 * Static enums and labels for the AI functions. The functions are self-contained (they deploy without the
 * workspace packages), so these mirror @moveguard/core. A type-level test (src/services/ai/api-sync.test.ts)
 * fails if they drift from the core unions, labels or value formatting.
 */

export const ASSESSMENT_TYPES = ['jump_landing', 'squat', 'single_leg_squat', 'running'] as const;
export type AssessmentTypeWire = (typeof ASSESSMENT_TYPES)[number];

export const ASSESSMENT_LABELS: Readonly<Record<AssessmentTypeWire, string>> = {
  jump_landing: 'Jump landing',
  squat: 'Squat',
  single_leg_squat: 'Single-leg squat',
  running: 'Running',
};

export const CAMERA_VIEWS = ['frontal', 'sagittal'] as const;
export const SIDES = ['left', 'right'] as const;
export const RECORD_STATUSES = ['completed', 'retake_required'] as const;
export const RISK_STATUSES = ['scored', 'retake_required', 'unavailable'] as const;
export const RISK_CATEGORIES = ['low', 'moderate', 'elevated'] as const;
export const CONFIDENCE_LEVELS = ['high', 'medium', 'low'] as const;
export const RISK_SOURCES = ['model', 'heuristic-dev'] as const;

export const ERROR_TAG_IDS = [
  'knee_valgus',
  'stiff_landing',
  'slow_stabilization',
  'trunk_lean',
  'asymmetry',
  'limited_range',
  'form_drift',
  'inconsistent_movement',
  'pelvic_drop',
  'overstride',
  'low_cadence',
  'vertical_oscillation',
] as const;
export type ErrorTagIdWire = (typeof ERROR_TAG_IDS)[number];

export const METRIC_UNITS = ['deg', 'ratio', 'percent', 's', 'spm', 'tl_per_s2', 'll', 'hw'] as const;
export type MetricUnitWire = (typeof METRIC_UNITS)[number];

/** Generous but finite bounds per unit (input validation only; real values are far inside them). */
export const UNIT_BOUNDS: Readonly<Record<MetricUnitWire, readonly [number, number]>> = {
  deg: [-360, 360],
  ratio: [-100, 100],
  percent: [-1000, 1000],
  s: [-600, 600],
  spm: [0, 400],
  tl_per_s2: [-10000, 10000],
  ll: [-100, 100],
  hw: [-100, 100],
};

export const METRIC_LABELS = {
  knee_in_angle_peak: 'Knee-in angle (peak)',
  knee_flexion_peak: 'Knee bend (peak)',
  knee_flexion_initial_contact: 'Knee bend at initial contact',
  knee_flexion_excursion: 'Knee bend after contact',
  time_to_peak_flexion: 'Time to deepest knee bend',
  knee_ankle_separation_ratio: 'Knee-to-ankle width ratio',
  knee_medial_offset: 'Knee inward offset',
  trunk_lateral_lean_peak: 'Sideways trunk lean (peak)',
  trunk_forward_lean_peak: 'Forward trunk lean (peak)',
  trunk_forward_lean_mean: 'Forward trunk lean (average)',
  lateral_weight_shift: 'Sideways weight shift',
  landing_deceleration: 'Landing deceleration',
  time_to_stabilize: 'Time to settle after landing',
  landing_contact_asymmetry: 'Left-right landing timing difference',
  squat_depth: 'Squat depth',
  pelvic_drop_peak: 'Pelvic drop (peak)',
  cadence: 'Cadence',
  vertical_oscillation: 'Vertical bounce',
  overstride: 'Overstride',
  knee_flexion_at_strike: 'Knee bend at foot strike',
  step_time_asymmetry: 'Step timing difference',
  knee_in_angle_asymmetry: 'Knee-in difference between sides',
  knee_flexion_asymmetry: 'Knee bend difference between sides',
  movement_consistency: 'Movement consistency',
  form_drift_knee_in: 'Knee-in change over the set',
  form_drift_depth: 'Depth change over the set',
  form_drift_trunk: 'Trunk lean change over the set',
  form_drift_overstride: 'Overstride change over the run',
} as const;
export type MetricIdWire = keyof typeof METRIC_LABELS;
export const METRIC_IDS = Object.keys(METRIC_LABELS) as MetricIdWire[];

const fixed = (v: number, d: number): string => {
  const s = v.toFixed(d);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
};

/** Same display format as core formatMetricValue, so the coach quotes exactly what the results page shows. */
export function formatMetricValue(value: number | null, unit: MetricUnitWire): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return 'Not measured';
  switch (unit) {
    case 'deg':
      return `${fixed(value, 0)}°`;
    case 's':
      return `${fixed(value, 2)} s`;
    case 'percent':
      return `${fixed(value, 0)}%`;
    case 'spm':
      return `${fixed(value, 0)} spm`;
    case 'ratio':
      return fixed(value, 2);
    case 'll':
      return `${fixed(value, 2)} leg lengths`;
    case 'hw':
      return `${fixed(value, 2)} hip widths`;
    case 'tl_per_s2':
      return `${fixed(value, 2)} torso lengths/s²`;
    default:
      return fixed(value, 2);
  }
}

export function includesValue<T extends string>(list: readonly T[], value: unknown): value is T {
  return typeof value === 'string' && (list as readonly string[]).includes(value);
}
