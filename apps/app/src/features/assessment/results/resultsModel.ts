/**
 * View model for the results page (no JSX): metric groups, unavailable reasons, severity wording,
 * confidence factors, retake explanations and baseline display. Plain, calm, non-diagnostic language.
 */
import {
  compareToBaseline,
  findThreshold,
  formatMetricValue,
  getErrorTag,
  getProtocol,
  metricLabel,
  type AssessmentRecord,
  type AssessmentType,
  type Baseline,
  type ErrorTagId,
  type FeatureSet,
  type MetricId,
  type MetricReason,
  type MetricUnit,
  type MetricValue,
  type MovementTag,
  type RepSegment,
  type RetakeReason,
  type Side,
  type TrackingSummary,
} from '@moveguard/core';

// ───────────────────────────── Labels ─────────────────────────────

export const ASSESSMENT_NAMES: Readonly<Record<AssessmentType, string>> = {
  jump_landing: 'Jump landing',
  squat: 'Squat',
  single_leg_squat: 'Single-leg squat',
  running: 'Running',
};

export const sideWord = (side: Side): string => (side === 'left' ? 'Left' : 'Right');

export const SIMULATION_BANNER = 'Developer tools: simulated movement, not a real assessment';

/** Records created by the developer simulation (QA only) carry a `sim-` session id. */
export function isSimulated(record: Pick<AssessmentRecord, 'clientSessionId'>): boolean {
  return record.clientSessionId.startsWith('sim-');
}

export function isRetake(record: Pick<AssessmentRecord, 'status' | 'risk'>): boolean {
  return record.status === 'retake_required' || record.risk.status !== 'scored';
}

export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(d);
}

export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(d);
}

// ───────────────────────────── Severity ─────────────────────────────

export type SeverityWord = 'Mild' | 'Clear' | 'Strong';

/** Wording for a tag's 0–1 concern (tags start at 0.5): below 0.65 mild, below 0.85 clear, otherwise strong. */
export function severityWord(concern: number): SeverityWord {
  if (concern >= 0.85) return 'Strong';
  if (concern >= 0.65) return 'Clear';
  return 'Mild';
}

// ───────────────────────────── Unavailable reasons ─────────────────────────────

export const REASON_TEXT: Readonly<Record<MetricReason, string>> = {
  insufficient_tracking: 'Your body was not tracked clearly enough',
  not_applicable_for_view: 'Not visible from this camera angle',
  not_detected: 'Not detected in this recording',
  insufficient_reps: 'Not enough repetitions',
};

export function reasonText(reason: MetricReason | undefined): string {
  return reason ? REASON_TEXT[reason] : 'Not available for this recording';
}

// ───────────────────────────── Metric help (tooltips) ─────────────────────────────

export const METRIC_HELP: Readonly<Record<MetricId, string>> = {
  knee_in_angle_peak: 'How far the knee moved inward from the line between hip and ankle, seen from the front. Larger values mean more inward movement.',
  knee_flexion_peak: 'The deepest knee bend you reached, measured from a straight leg (0°).',
  knee_flexion_initial_contact: 'How bent your knees were at the moment your feet touched down.',
  knee_flexion_excursion: 'How much further your knees bent after touchdown. More bend usually means a softer landing.',
  time_to_peak_flexion: 'Time from touchdown to your deepest knee bend.',
  knee_ankle_separation_ratio: 'The gap between your knees divided by the gap between your ankles at the deepest point. Below 1 means your knees were closer together than your ankles.',
  knee_medial_offset: 'How far the knee sat inside the hip-to-ankle line, as a share of leg length.',
  trunk_lateral_lean_peak: 'The largest sideways tilt of your upper body away from vertical.',
  trunk_forward_lean_peak: 'The largest forward tilt of your upper body away from vertical.',
  trunk_forward_lean_mean: 'Your average forward tilt from vertical while running.',
  lateral_weight_shift: 'How far your hips moved sideways over your feet at the deepest point, in hip widths.',
  landing_deceleration: 'How sharply your hips slowed after touchdown, relative to your torso length. Shown for reference only; it does not change the score.',
  time_to_stabilize: 'Time from touchdown until your hips came to rest.',
  landing_contact_asymmetry: 'Time between your left and right foot touching down.',
  squat_depth: 'How far your hips lowered, in leg lengths.',
  pelvic_drop_peak: 'How far the hip on your free-leg side dropped below level.',
  cadence: 'Steps per minute.',
  vertical_oscillation: 'How much your hips moved up and down with each stride, in leg lengths.',
  overstride: 'How far ahead of your hips your foot landed, in leg lengths.',
  knee_flexion_at_strike: 'How bent your knee was as your foot landed.',
  step_time_asymmetry: 'Difference between your left and right step times.',
  knee_in_angle_asymmetry: 'Difference in knee-in angle between your left and right sides.',
  knee_flexion_asymmetry: 'Difference in deepest knee bend between your left and right sides.',
  movement_consistency: 'How similar your repetitions were to each other. 100% means very consistent.',
  form_drift_knee_in: 'Change in knee-in angle from your first to your last repetitions.',
  form_drift_depth: 'Change in depth from your first to your last repetitions. Positive means shallower by the end.',
  form_drift_trunk: 'Change in trunk lean from your first to your last repetitions.',
  form_drift_overstride: 'Change in overstride from the start to the end of the run.',
};

/** Help that depends on the assessment: landings, strides, or each leg of the single-leg squat (ANALYSIS_SPEC §7). */
const TYPE_HELP: Readonly<Partial<Record<AssessmentType, Readonly<Partial<Record<MetricId, string>>>>>> = {
  jump_landing: {
    movement_consistency: 'How similar your landings were to each other, from how far your knees bent. 100% means very consistent.',
    form_drift_knee_in:
      'Change in knee-in angle from your first landing to your last. Because it compares two single landings, it also reflects ordinary differences between landings.',
    form_drift_trunk: 'Change in sideways trunk lean from your first landing to your last.',
  },
  single_leg_squat: {
    movement_consistency: 'How similar your repetitions on each leg were to each other, from knee bend and depth. 100% means very consistent.',
    form_drift_knee_in: 'Change in knee-in angle on each leg, from your first repetitions on that leg to your last. Positive means more inward by the end.',
    form_drift_depth: 'Change in depth on each leg, from your first repetitions on that leg to your last. Positive means shallower by the end.',
    form_drift_trunk: 'Change in sideways trunk lean on each leg, from your first repetitions on that leg to your last.',
  },
  running: {
    movement_consistency: 'How similar your strides were to each other, from knee bend and stride timing. 100% means very consistent.',
  },
};

export function metricHelp(id: MetricId, type: AssessmentType): string {
  return TYPE_HELP[type]?.[id] ?? METRIC_HELP[id];
}

/** Measured, shown for context, never scored (ANALYSIS_SPEC §7). */
const REPORTED_ONLY = new Set<MetricId>(['landing_deceleration']);

/**
 * Consistency and drift count toward the score only where thresholds.json scores them for the type (ANALYSIS_SPEC §9);
 * the others (for example the single-leg squat's per-leg values) are reported and compared with the baseline only.
 */
function isReportedOnly(id: MetricId, group: MetricGroupId, type: AssessmentType): boolean {
  return REPORTED_ONLY.has(id) || (group === 'consistency' && !findThreshold(id, type));
}

// ───────────────────────────── Metric groups ─────────────────────────────

export type MetricGroupId = 'running' | 'knee' | 'landing' | 'symmetry' | 'trunk' | 'range' | 'consistency';

export interface MetricCell {
  side?: Side;
  value: number | null;
  /** Formatted value, or "Not measured" */
  text: string;
  /** Why the value is missing (plain language) */
  reason?: string;
  flagged: boolean;
}

export interface MetricRow {
  id: MetricId;
  label: string;
  help: string;
  unit: MetricUnit;
  cells: MetricCell[];
  available: boolean;
  flagged: boolean;
  reportedOnly: boolean;
  /** what a measured value most likely reflects, when the recording rather than the movement explains it */
  note?: string;
}

export interface MetricGroup {
  id: MetricGroupId;
  title: string;
  intro: string;
  rows: MetricRow[];
}

const GROUPS: readonly { id: MetricGroupId; title: string; intro: string; metrics: readonly MetricId[] }[] = [
  {
    id: 'running',
    title: 'Running mechanics',
    intro: 'How your feet land and how you move with each stride.',
    metrics: ['cadence', 'overstride', 'knee_flexion_at_strike', 'vertical_oscillation'],
  },
  {
    id: 'knee',
    title: 'Knee alignment',
    intro: 'How your knees lined up over your feet, seen from the front.',
    metrics: ['knee_in_angle_peak', 'knee_ankle_separation_ratio', 'knee_medial_offset'],
  },
  {
    id: 'landing',
    title: 'Landing mechanics',
    intro: 'How you absorbed and settled each landing.',
    metrics: [
      'knee_flexion_initial_contact',
      'knee_flexion_excursion',
      'time_to_peak_flexion',
      'time_to_stabilize',
      'landing_contact_asymmetry',
      'landing_deceleration',
    ],
  },
  {
    id: 'symmetry',
    title: 'Left and right',
    intro: 'Differences between your two sides.',
    metrics: ['knee_in_angle_asymmetry', 'knee_flexion_asymmetry', 'lateral_weight_shift', 'step_time_asymmetry'],
  },
  {
    id: 'trunk',
    title: 'Trunk and hips',
    intro: 'How upright and level your upper body and hips stayed.',
    metrics: ['trunk_lateral_lean_peak', 'trunk_forward_lean_peak', 'trunk_forward_lean_mean', 'pelvic_drop_peak'],
  },
  {
    id: 'range',
    title: 'Range of movement',
    intro: 'How far your knees bent and how deep you moved.',
    metrics: ['knee_flexion_peak', 'squat_depth'],
  },
  {
    id: 'consistency',
    title: 'Consistency over the set',
    intro: 'Whether your movement stayed the same from the first repetition to the last.',
    metrics: ['movement_consistency', 'form_drift_knee_in', 'form_drift_depth', 'form_drift_trunk', 'form_drift_overstride'],
  },
];

/** Group wording that depends on the assessment. */
const TYPE_GROUP_TEXT: Readonly<Partial<Record<AssessmentType, Readonly<Partial<Record<MetricGroupId, { title?: string; intro: string }>>>>>> = {
  jump_landing: { consistency: { intro: 'How similar your landings were, and whether they changed from the first landing to the last.' } },
  single_leg_squat: { consistency: { intro: 'Whether your movement stayed the same from the first repetition to the last, shown for each leg.' } },
  running: {
    consistency: { title: 'Consistency over the run', intro: 'How similar your strides were, and whether your running changed from the start of the run to the end.' },
  },
};

const sideOrder = (m: MetricValue): number => (m.side === 'left' ? 0 : m.side === 'right' ? 1 : 2);

function isFlagged(tags: readonly MovementTag[], id: MetricId, side?: Side): boolean {
  return tags.some((t) => t.metricIds.includes(id) && (!t.side || !side || t.side === side));
}

function cellText(m: MetricValue): string {
  if (m.value === null || !Number.isFinite(m.value)) return 'Not measured';
  const text = formatMetricValue(m.value, m.unit);
  // Weight shift carries the direction as its side; it is not a per-side measurement.
  if (m.id === 'lateral_weight_shift' && m.side) return `${text} toward your ${m.side}`;
  return text;
}

function toCell(m: MetricValue, tags: readonly MovementTag[]): MetricCell {
  const available = m.value !== null && Number.isFinite(m.value);
  const cell: MetricCell = { value: available ? m.value : null, text: cellText(m), flagged: available && isFlagged(tags, m.id, m.side) };
  if (m.side && m.id !== 'lateral_weight_shift') cell.side = m.side;
  if (!available) cell.reason = reasonText(m.reason);
  return cell;
}

/**
 * Running stride consistency below this many percent (a mean stride-to-stride variation above 12.5 %) reflects how
 * the recording went far more often than the runner (ANALYSIS_SPEC §15 note 8): stops, changes of pace, running in
 * place, or side-on feet that tracking mixed up.
 */
const LOW_STRIDE_CONSISTENCY = 50;
export const IRREGULAR_STRIDES_NOTE =
  'Your strides varied a lot in this recording. Stopping or changing pace, running in place, or feet that were hard to see from the side can all cause this. Running at a steady pace on a treadmill for the whole recording gives a steadier measure.';
export const NO_SETTLING_REASON = 'You jumped again before you could settle';

/**
 * Valid landings followed by another take-off within 1 s, which leaves no room to measure settling (time_to_stabilize
 * needs 0.5 s of stillness from 0.2 s after touchdown, inside a landing that ends 0.3 s before the next take-off).
 */
export function landingsWithoutTimeToSettle(reps: readonly RepSegment[]): { valid: number; rebounds: number } {
  let valid = 0;
  let rebounds = 0;
  reps.forEach((r, i) => {
    const ic = r.events.initialContactT;
    if (!r.valid || ic === undefined) return;
    valid++;
    const next = reps.slice(i + 1).find((x) => x.events.flightStartT !== undefined)?.events.flightStartT;
    if (next !== undefined && next - ic < 1000) rebounds++;
  });
  return { valid, rebounds };
}

function rowNote(id: MetricId, type: AssessmentType, values: readonly MetricValue[]): string | undefined {
  const v = values[0]?.value;
  if (type === 'running' && id === 'movement_consistency' && v !== null && v !== undefined && v < LOW_STRIDE_CONSISTENCY) return IRREGULAR_STRIDES_NOTE;
  return undefined;
}

/** Measurements grouped for display. Only metrics the analysis produced for this assessment type appear. */
export function buildMetricGroups(
  features: Pick<FeatureSet, 'metrics' | 'assessmentType'> & Partial<Pick<FeatureSet, 'reps'>>,
  tags: readonly MovementTag[] = [],
): MetricGroup[] {
  const type = features.assessmentType;
  const order = type === 'running' ? GROUPS : GROUPS.filter((g) => g.id !== 'running').concat(GROUPS.filter((g) => g.id === 'running'));
  // Jumps in place: settling cannot be measured when every landing went straight into the next jump.
  const settle = type === 'jump_landing' ? landingsWithoutTimeToSettle(features.reps ?? []) : null;
  const noTimeToSettle = !!settle && settle.valid > 0 && settle.rebounds === settle.valid;
  const groups: MetricGroup[] = [];
  for (const g of order) {
    const rows: MetricRow[] = [];
    for (const id of g.metrics) {
      const values = features.metrics.filter((m) => m.id === id).sort((a, b) => sideOrder(a) - sideOrder(b));
      if (!values.length) continue;
      const cells = values.map((m) => {
        const cell = toCell(m, tags);
        if (id === 'time_to_stabilize' && cell.value === null && m.reason === 'not_detected' && noTimeToSettle) cell.reason = NO_SETTLING_REASON;
        return cell;
      });
      const row: MetricRow = {
        id,
        label: metricLabel(id),
        help: metricHelp(id, type),
        unit: values[0]!.unit,
        cells,
        available: cells.some((c) => c.value !== null),
        flagged: cells.some((c) => c.flagged),
        reportedOnly: isReportedOnly(id, g.id, type),
      };
      const note = rowNote(id, type, values);
      if (note) row.note = note;
      rows.push(row);
    }
    const text = TYPE_GROUP_TEXT[type]?.[g.id];
    if (rows.length) groups.push({ id: g.id, title: text?.title ?? g.title, intro: text?.intro ?? g.intro, rows });
  }
  return groups;
}

// ───────────────────────────── Left/right bars ─────────────────────────────

export interface SymmetryItem {
  id: MetricId;
  label: string;
  unit: MetricUnit;
  left: number | null;
  right: number | null;
}

const SYMMETRY_METRICS: readonly MetricId[] = ['knee_in_angle_peak', 'knee_flexion_peak', 'knee_flexion_excursion', 'overstride', 'knee_flexion_at_strike'];

/**
 * Rounds a value to the precision formatMetricValue shows (whole degrees, percent and spm; 2 decimals otherwise), so
 * a difference computed from the rounded values always matches the two numbers on screen (42° vs 42° is "No difference").
 */
export function roundForDisplay(value: number | null, unit: MetricUnit): number | null {
  if (value === null || !Number.isFinite(value)) return null;
  const digits = unit === 'deg' || unit === 'percent' || unit === 'spm' ? 0 : 2;
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/** Per-side measurements shown as left/right bars (values mode; no invented load distribution). */
export function buildSymmetryItems(features: Pick<FeatureSet, 'metrics'>): SymmetryItem[] {
  const out: SymmetryItem[] = [];
  for (const id of SYMMETRY_METRICS) {
    const l = features.metrics.find((m) => m.id === id && m.side === 'left');
    const r = features.metrics.find((m) => m.id === id && m.side === 'right');
    if (!l || !r) continue;
    if (l.value === null && r.value === null) continue;
    out.push({ id, label: metricLabel(id), unit: l.unit, left: roundForDisplay(l.value, l.unit), right: roundForDisplay(r.value, r.unit) });
  }
  return out.slice(0, 3);
}

// ───────────────────────────── Movement patterns ─────────────────────────────

export interface PatternItem {
  key: string;
  id: ErrorTagId;
  label: string;
  side?: Side;
  /** e.g. "Left side", "Both sides" */
  sideText: string;
  severity: SeverityWord;
  concern: number;
  observation: string;
  context: string;
  metrics: { id: MetricId; label: string; text: string }[];
}

export function buildPatterns(record: Pick<AssessmentRecord, 'risk' | 'explanation' | 'features'>): PatternItem[] {
  if (record.risk.status !== 'scored') return [];
  return record.risk.tags.map((tag, i) => {
    const def = getErrorTag(tag.id);
    const obs =
      record.explanation.observations.find((o) => o.tagId === tag.id && o.side === tag.side) ??
      record.explanation.observations.find((o) => o.tagId === tag.id);
    const metrics: PatternItem['metrics'] = [];
    for (const id of tag.metricIds) {
      const m =
        record.features.metrics.find((x) => x.id === id && x.side === tag.side && x.value !== null) ??
        record.features.metrics.find((x) => x.id === id && x.value !== null && (!x.side || !tag.side));
      if (!m || m.value === null) continue;
      const sideLabel = m.side && m.id !== 'lateral_weight_shift' ? ` (${m.side})` : '';
      metrics.push({ id, label: `${metricLabel(id)}${sideLabel}`, text: cellText(m) });
    }
    const item: PatternItem = {
      key: `${tag.id}-${tag.side ?? 'both'}-${i}`,
      id: tag.id,
      label: def.label,
      sideText: tag.side ? `${sideWord(tag.side)} side` : 'Both sides',
      severity: severityWord(tag.severity),
      concern: tag.severity,
      observation: obs?.text ?? def.context,
      context: def.context,
      metrics,
    };
    if (tag.side) item.side = tag.side;
    return item;
  });
}

// ───────────────────────────── Confidence ─────────────────────────────

const pct = (v: number) => `${Math.round(v * 100)}%`;

// ───────────────────────────── Movements that were not counted ─────────────────────────────

interface RepReasonText {
  /** what the analysis saw, for `n` movements with this reason */
  seen: (n: number) => string;
  /** how to do it next time, or null when nothing needs to change */
  fix: string | null;
}

const count = (n: number, one: string, many: string) => (n === 1 ? one : many.replace('{n}', String(n)));

const SQUAT_PACE: Readonly<Record<string, RepReasonText>> = {
  too_fast: {
    seen: (n) => count(n, 'One repetition was quicker than 0.8 seconds, too quick to measure.', '{n} repetitions were quicker than 0.8 seconds, too quick to measure.'),
    fix: 'Move at a steady, controlled pace, about two to three seconds for each repetition.',
  },
  too_shallow: {
    seen: (n) => count(n, 'One repetition did not go low enough to measure.', '{n} repetitions did not go low enough to measure.'),
    fix: 'Bend a little lower each time, as far as is comfortable.',
  },
  too_slow: {
    seen: (n) => count(n, 'One repetition took longer than 8 seconds.', '{n} repetitions took longer than 8 seconds.'),
    fix: 'Keep each repetition under 8 seconds.',
  },
  incomplete: { seen: () => 'The recording ended part-way through a repetition.', fix: null },
};

/** Plain wording for the analysis' invalid-rep reasons (ANALYSIS_SPEC §6), by assessment type, most telling first. */
const REP_REASON_TEXT: Readonly<Record<AssessmentType, Readonly<Record<string, RepReasonText>>>> = {
  jump_landing: {
    next_jump_too_soon: {
      seen: (n) =>
        count(
          n,
          'One landing went straight into another jump within half a second, so it could not be measured.',
          '{n} landings went straight into another jump within half a second, so they could not be measured.',
        ),
      fix: 'Land on both feet and hold the landing for about two seconds before the next jump.',
    },
    no_contact: {
      seen: (n) => count(n, 'In one jump we could not see both feet land.', 'In {n} jumps we could not see both feet land.'),
      fix: 'Land on both feet, with your feet in view the whole time.',
    },
    too_short_after_contact: { seen: () => 'The recording ended less than half a second after a landing.', fix: 'Hold your last landing until the assessment finishes.' },
  },
  squat: {
    left_floor: {
      seen: (n) =>
        count(
          n,
          'Your feet left the floor during one movement, as in a jump, so it was not counted as a squat.',
          'Your feet left the floor during {n} movements, as in a jump, so they were not counted as squats.',
        ),
      fix: 'Keep your heels on the floor and squat without jumping. This assessment measures squats.',
    },
    ...SQUAT_PACE,
  },
  single_leg_squat: {
    left_floor: {
      seen: (n) =>
        count(n, 'Both feet left the floor during one movement, as in a hop, so it was not counted.', 'Both feet left the floor during {n} movements, as in a hop, so they were not counted.'),
      fix: 'Keep your standing foot on the floor, and touch the support if you need to.',
    },
    stance_side_unclear: {
      seen: (n) => count(n, 'In one repetition we could not tell which leg you were standing on.', 'In {n} repetitions we could not tell which leg you were standing on.'),
      fix: 'Lift your other foot clearly off the floor in each repetition.',
    },
    ...SQUAT_PACE,
  },
  running: {
    too_few_strikes: { seen: () => 'Fewer than eight clear foot strikes were detected for each foot.', fix: 'Run at a steady pace for the whole recording, side-on to the camera, with both feet in view.' },
  },
};

export interface RepFindings {
  /** what happened to the movements that were not counted */
  seen: string[];
  /** what to change next time */
  fixes: string[];
}

/** Why movements the analysis found were not counted, from its invalid-rep reasons. Empty when every one counted. */
export function repFindings(type: AssessmentType, reps: readonly RepSegment[] | undefined): RepFindings {
  const texts = REP_REASON_TEXT[type] ?? {};
  const counts = new Map<string, number>();
  for (const r of reps ?? []) if (!r.valid && r.invalidReason) counts.set(r.invalidReason, (counts.get(r.invalidReason) ?? 0) + 1);
  const out: RepFindings = { seen: [], fixes: [] };
  for (const [reason, text] of Object.entries(texts)) {
    const n = counts.get(reason);
    if (!n) continue;
    out.seen.push(text.seen(n));
    if (text.fix && !out.fixes.includes(text.fix)) out.fixes.push(text.fix);
  }
  return out;
}

/**
 * Plain explanations of what lowered tracking confidence (empty when nothing notable did). With the analysed reps,
 * a shortfall of complete repetitions also says why the others were not counted.
 */
export function confidenceFactors(tracking: TrackingSummary, type: AssessmentType, view: 'frontal' | 'sagittal', reps?: readonly RepSegment[]): string[] {
  const out: string[] = [];
  if (tracking.frameCount === 0) return ['No body positions were recorded.'];
  if (tracking.validFrameRatio < 0.9) out.push(`Your whole body was clearly tracked in ${pct(tracking.validFrameRatio)} of the recording.`);
  if (tracking.lowerLimbVisibility < 0.8) out.push('Your legs and feet were sometimes hard to see.');
  if (tracking.longestGapMs >= 500) out.push(`Tracking dropped out for up to ${(tracking.longestGapMs / 1000).toFixed(1)} s at a time.`);
  if (tracking.viewScore === 0) {
    out.push(`The camera angle did not match this assessment, which needs the camera ${view === 'sagittal' ? 'side-on to you' : 'directly in front of you'}.`);
  } else if (tracking.viewScore < 1) {
    out.push(`The camera angle was hard to confirm. Place the camera ${view === 'sagittal' ? 'side-on to you' : 'directly in front of you'}.`);
  }
  if (tracking.jitter > 0.015) out.push('The tracked points were unsteady, which camera movement or low light can cause.');
  if (tracking.requiredReps > 0 && tracking.validReps < tracking.requiredReps) {
    out.push(
      type === 'running'
        ? 'Fewer complete strides were detected than this assessment asks for.'
        : `${tracking.validReps} of ${tracking.requiredReps} requested ${type === 'jump_landing' ? 'landings' : 'repetitions'} were complete enough to measure.`,
    );
    out.push(...repFindings(type, reps).seen);
  }
  return out;
}

export function confidenceSummary(tracking: TrackingSummary): string {
  switch (tracking.confidenceLevel) {
    case 'high':
      return 'Your body was tracked clearly, so these measurements are as reliable as a single camera allows.';
    case 'medium':
      return 'Tracking was good enough for a result, but some measurements may be less precise.';
    default:
      return 'Tracking was not clear enough for a reliable result.';
  }
}

// ───────────────────────────── Retake ─────────────────────────────

export interface RetakeExplanation {
  reasons: { id: RetakeReason; title: string; detail: string }[];
  /** What lowered confidence, from the tracking summary */
  factors: string[];
  /** Reason-specific fixes, then the camera setup for this assessment */
  fixes: string[];
  /** the fixes start with how to do the movement (some movements were not counted), not only the setup */
  movementFirst: boolean;
  cameraSetup: string[];
}

/** What a complete repetition needs, in the assessment's own terms (ANALYSIS_SPEC §6). */
function completeRepDetail(type: AssessmentType): { title: string; detail: string } {
  switch (type) {
    case 'jump_landing':
      return { title: 'Not enough complete landings', detail: 'Each landing needs both feet to touch down and stay on the floor for at least half a second to be measured.' };
    case 'running':
      return { title: 'Not enough foot strikes', detail: 'Running needs at least eight clear foot strikes from each foot to be measured.' };
    default:
      return { title: 'Not enough complete repetitions', detail: 'Each repetition needs a clear start, lowest point and finish, with both feet on the floor, to be measured.' };
  }
}

function retakeDetail(reason: RetakeReason, view: 'frontal' | 'sagittal', type: AssessmentType): { title: string; detail: string } {
  switch (reason) {
    case 'low_confidence':
      return { title: 'Tracking confidence was too low', detail: 'MoveGuard only gives a score when your body is tracked clearly enough to measure reliably.' };
    case 'insufficient_metrics':
      return { title: 'Too few measurements could be taken', detail: 'Fewer than three of the measurements this assessment scores could be taken from the recording.' };
    case 'insufficient_tracking':
      return { title: 'Your body was not tracked clearly enough', detail: 'Parts of your body were hidden or out of the frame for much of the recording.' };
    case 'no_valid_reps':
      return completeRepDetail(type);
    case 'view_mismatch':
      return {
        title: 'The camera angle did not match',
        detail: `This assessment needs the camera ${view === 'sagittal' ? 'side-on to you' : 'directly in front of you'}.`,
      };
  }
}

const GENERIC_RETAKE_STEP = 'Record the assessment again when you are ready.';

export function buildRetake(record: Pick<AssessmentRecord, 'status' | 'risk' | 'features' | 'explanation' | 'type' | 'view'>): RetakeExplanation | null {
  if (!isRetake(record)) return null;
  const reasons = (record.risk.retakeReasons?.length ? record.risk.retakeReasons : ['insufficient_tracking' as const]).map((id) => ({
    id,
    ...retakeDetail(id, record.view, record.type),
  }));
  // What went wrong with the movements comes first: it is usually the one thing to change.
  const movement = repFindings(record.type, record.features.reps).fixes;
  const steps = record.explanation.nextSteps.filter((s) => s !== GENERIC_RETAKE_STEP && !/healthcare professional|No exercise routine/i.test(s));
  const fixes = [...movement, ...steps.filter((s) => !movement.includes(s))];
  let cameraSetup: string[] = [];
  try {
    cameraSetup = getProtocol(record.type).cameraSetup.instructions;
  } catch {
    cameraSetup = [];
  }
  return {
    reasons,
    factors: confidenceFactors(record.features.tracking, record.type, record.view, record.features.reps),
    fixes,
    movementFirst: movement.length > 0,
    cameraSetup,
  };
}

// ───────────────────────────── Baseline ─────────────────────────────

export interface BaselineRow {
  id: string;
  label: string;
  side?: Side;
  baseline: number;
  current: number;
  delta: number;
  direction: 'improved' | 'worsened' | 'stable';
  formatValue: (v: number) => string;
}

export type BaselineView =
  | { kind: 'unavailable' }
  | { kind: 'is_baseline' }
  | { kind: 'comparison'; baselineDate: string; rows: BaselineRow[]; scoreDelta?: number }
  /** No comparison: offer to set this assessment as the baseline (replacing `hasOther` when true), and say why */
  | { kind: 'can_set'; hasOther: boolean; reason?: BaselineGap };

/** Why this assessment is not compared with the current baseline. */
export type BaselineGap = 'baseline_later' | 'different_view' | 'baseline_not_scored' | 'nothing_in_common' | 'baseline_unavailable';

export function buildBaselineView(
  record: Pick<AssessmentRecord, 'id' | 'type' | 'status' | 'risk' | 'baselineComparison' | 'view' | 'createdAt' | 'features'>,
  baselines: readonly Baseline[],
  baselineRecord: Pick<AssessmentRecord, 'id' | 'status' | 'risk' | 'view' | 'createdAt' | 'features'> | null = null,
): BaselineView {
  if (isRetake(record)) return { kind: 'unavailable' };
  const current = baselines.find((b) => b.type === record.type);
  if (current?.assessmentId === record.id) return { kind: 'is_baseline' };
  let cmp = record.baselineComparison;
  let gap: BaselineGap | undefined;
  if (current && !cmp?.items.length) {
    // No comparison was stored with this assessment (it was recorded before the baseline was set): compare here.
    if (!baselineRecord || baselineRecord.id !== current.assessmentId) gap = 'baseline_unavailable';
    else if (baselineRecord.createdAt > record.createdAt) gap = 'baseline_later';
    else if (isRetake(baselineRecord)) gap = 'baseline_not_scored';
    else if (baselineRecord.view !== record.view) gap = 'different_view';
    else {
      const computed = compareToBaseline(record.features, record.risk.score, {
        assessmentId: baselineRecord.id,
        date: baselineRecord.createdAt,
        features: baselineRecord.features,
        score: baselineRecord.risk.score,
      });
      if (computed.items.length) cmp = computed;
      else gap = 'nothing_in_common';
    }
  }
  if (cmp && cmp.items.length) {
    const rows: BaselineRow[] = cmp.items.map((it) => {
      // Shown values and the change are derived from display-rounded numbers so "5° → 4°" never reads as "0°"; the
      // improved/worsened/stable direction still comes from the unrounded comparison (minimal detectable change).
      const baseline = roundForDisplay(it.baseline, it.unit) ?? it.baseline;
      const current = roundForDisplay(it.current, it.unit) ?? it.current;
      const row: BaselineRow = {
        id: `${it.metricId}-${it.side ?? 'both'}`,
        label: metricLabel(it.metricId),
        baseline,
        current,
        delta: roundForDisplay(current - baseline, it.unit) ?? it.delta,
        direction: it.direction,
        formatValue: (v: number) => formatMetricValue(v, it.unit),
      };
      if (it.side) row.side = it.side;
      return row;
    });
    const view: BaselineView = { kind: 'comparison', baselineDate: cmp.baselineDate, rows };
    if (typeof cmp.scoreDelta === 'number') view.scoreDelta = cmp.scoreDelta;
    return view;
  }
  const view: BaselineView = { kind: 'can_set', hasOther: !!current };
  if (current && gap) view.reason = gap;
  return view;
}

/** The sentence BaselineSection shows when this assessment is not compared with the current baseline. */
export function baselineGapText(reason: BaselineGap | undefined, name: string): string {
  switch (reason) {
    case 'baseline_later':
      return `Your current ${name} baseline was recorded after this assessment, so this one is not compared with it.`;
    case 'different_view':
      return `Your ${name} baseline was recorded from a different camera angle, so the measurements cannot be compared.`;
    case 'baseline_not_scored':
      return `Your ${name} baseline could not be scored, so there is nothing to compare this assessment with.`;
    case 'nothing_in_common':
      return `This assessment and your ${name} baseline have no measurements in common to compare.`;
    default:
      return `This assessment could not be compared with your current ${name} baseline.`;
  }
}

/** Heading of a clinician review: the API's label ("Your physiotherapist" only for a verified profession), else generic. */
export function reviewedByText(reviewerLabel: string | undefined): string {
  const label = reviewerLabel?.trim();
  if (!label) return 'Reviewed by your clinician';
  return `Reviewed by ${/^Your\b/.test(label) ? `y${label.slice(1)}` : label}`;
}

export function scoreDeltaText(delta: number): string {
  if (delta === 0) return 'Your score is the same as your baseline.';
  const n = Math.abs(delta);
  return delta < 0
    ? `Your score is ${n} ${n === 1 ? 'point' : 'points'} lower than your baseline (lower means fewer patterns of concern).`
    : `Your score is ${n} ${n === 1 ? 'point' : 'points'} higher than your baseline (higher means more patterns of concern).`;
}
