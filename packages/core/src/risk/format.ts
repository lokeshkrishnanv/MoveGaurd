/** Human labels and value formatting for metrics (UI, reports, template explanations). */
import type { MetricId, MetricUnit } from '../types';

const LABELS: Readonly<Record<MetricId, string>> = {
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
};

export function metricLabel(id: MetricId): string {
  return LABELS[id] ?? String(id).replace(/_/g, ' ');
}

/** Short phrase placed before a value in observations, e.g. "peak" → "(peak 14°)". */
const VALUE_PHRASES: Readonly<Partial<Record<MetricId, string>>> = {
  knee_in_angle_peak: 'peak',
  knee_ankle_separation_ratio: 'knee-to-ankle width ratio',
  knee_flexion_excursion: 'knee bend after contact',
  knee_flexion_initial_contact: 'knee bend at contact',
  time_to_stabilize: 'time to settle',
  trunk_lateral_lean_peak: 'peak sideways lean',
  trunk_forward_lean_peak: 'peak forward lean',
  trunk_forward_lean_mean: 'average forward lean',
  knee_in_angle_asymmetry: 'knee-in difference',
  knee_flexion_asymmetry: 'knee bend difference',
  landing_contact_asymmetry: 'landing timing difference',
  lateral_weight_shift: 'shift',
  squat_depth: 'depth',
  form_drift_knee_in: 'knee-in change',
  form_drift_depth: 'depth change',
  movement_consistency: 'consistency',
  pelvic_drop_peak: 'peak drop',
  overstride: 'foot ahead of hips',
  cadence: 'cadence',
  vertical_oscillation: 'bounce',
  step_time_asymmetry: 'step timing difference',
  form_drift_overstride: 'overstride change',
};

export function metricValuePhrase(id: MetricId): string {
  return VALUE_PHRASES[id] ?? metricLabel(id).toLowerCase();
}

const fixed = (v: number, d: number): string => {
  const s = v.toFixed(d);
  return /^-0(\.0+)?$/.test(s) ? s.slice(1) : s;
};

/** deg → "14°"; s → "0.45 s"; percent → "72%"; spm → "168 spm"; ratios and LL/HW/TL units → 2 decimals; null → "Not measured". */
export function formatMetricValue(value: number | null, unit: MetricUnit): string {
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
