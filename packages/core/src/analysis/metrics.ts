/**
 * Per-type metrics and derived metrics (ANALYSIS_SPEC §7). Assessment value = median of the non-null per-rep values
 * across valid reps. Unavailable metrics are null with a reason; nothing is invented.
 */
import type { AssessmentType, BodyScale, CameraView, DetectedView, MetricId, MetricReason, MetricUnit, MetricValue, RepSegment, Side } from '../types';
import { SIDE_LANDMARKS } from '../pose/landmarks';
import {
  ANALYSIS_FPS,
  CONSISTENCY_CV_FULL,
  CONSISTENCY_MIN_REPS,
  DRIFT_BLOCK_MIN_SINGLE_LEG,
  DRIFT_MIN_REPS_JUMP,
  DRIFT_MIN_REPS_SINGLE_LEG,
  DRIFT_MIN_REPS_SQUAT,
  GRID_DT_S,
  JUMP_DECEL_WINDOW,
  JUMP_LANDING_WINDOW,
  JUMP_PEAK_FLEX_WINDOW,
  MIN_FINITE_RATIO,
  MIN_STRIKES_PER_SIDE,
  STABILIZE_DELAY,
  STABILIZE_HOLD,
  STABILIZE_SPEED_TL,
  STRIDE_TIME_MAX_RATIO,
  STRIDE_TIME_MIN_RATIO,
  STRIKE_PEAK_HALF,
} from './constants';
import type { AnalysisGrid } from './preprocess';
import {
  type StanceContext,
  type JumpRep,
  type SquatRep,
  depthSignal,
  detectFloorFlights,
  detectStrikes,
  runningDirection,
  segmentJump,
  segmentSquat,
  stanceSide,
  worldStanceContext,
} from './segment';
import { type MidPoints, kneeFlexionSeries, kneeInAt, kneeInSeries, midPoints, pelvicDropSeries, signedForwardLeanSeries, trunkLeanSeries } from './series';
import { type Series, gradient, hasCoverage, meanOf, medianOf, stdOf, valueAt, windowMax, windowMean, windowMin } from './signal';
import { viewAllows } from './view';

const SIDES: readonly Side[] = ['left', 'right'];
type PerRep = (number | null)[];
type Pair<T> = Record<Side, T>;
const pair = <T>(f: (s: Side) => T): Pair<T> => ({ left: f('left'), right: f('right') });
const cap = (s: Side) => (s === 'left' ? 'Left' : 'Right');

export interface MetricContext {
  type: AssessmentType;
  /** protocol (required) view = session.view */
  view: CameraView;
  detected: DetectedView;
  grid: AnalysisGrid;
  scale: BodyScale;
  hasWorld: boolean;
}

export interface MetricsResult {
  metrics: MetricValue[];
  reps: RepSegment[];
  validReps: number;
}

// ───────────────────────────── MetricValue builders ─────────────────────────────

interface BuildOpts {
  side?: Side;
  method?: '2d' | '3d';
  /** reason when every per-rep value is null (default insufficient_tracking) */
  emptyReason?: MetricReason;
}

function unavailable(id: MetricId, unit: MetricUnit, reason: MetricReason, side?: Side): MetricValue {
  const m: MetricValue = { id, value: null, unit, reason };
  if (side) m.side = side;
  return m;
}

/** Median of the non-null per-rep values; insufficient_reps when there are no reps. */
function fromPerRep(id: MetricId, unit: MetricUnit, perRep: PerRep, opts: BuildOpts = {}): MetricValue {
  if (perRep.length === 0) return unavailable(id, unit, 'insufficient_reps', opts.side);
  const vals = perRep.filter((v): v is number => v !== null);
  const m: MetricValue = { id, value: null, unit, perRep };
  if (opts.side) m.side = opts.side;
  if (vals.length === 0) {
    m.reason = opts.emptyReason ?? 'insufficient_tracking';
    return m;
  }
  m.value = medianOf(vals);
  if (opts.method) m.method = opts.method;
  return m;
}

function single(id: MetricId, unit: MetricUnit, value: number | null, reason: MetricReason = 'insufficient_tracking', opts: BuildOpts = {}): MetricValue {
  if (value === null || !Number.isFinite(value)) return unavailable(id, unit, reason, opts.side);
  const m: MetricValue = { id, value, unit };
  if (opts.side) m.side = opts.side;
  if (opts.method) m.method = opts.method;
  return m;
}

const find = (ms: MetricValue[], id: MetricId, side?: Side) => ms.find((m) => m.id === id && m.side === side);

/** Reason to carry when a derived metric's inputs are unavailable (most specific first). */
function inputReason(...inputs: (MetricValue | undefined)[]): MetricReason {
  const order: MetricReason[] = ['not_applicable_for_view', 'insufficient_reps', 'insufficient_tracking', 'not_detected'];
  const reasons = inputs.map((m) => m?.reason).filter((r): r is MetricReason => !!r);
  return order.find((r) => reasons.includes(r)) ?? 'insufficient_tracking';
}

// ───────────────────────────── Shared per-rep helpers ─────────────────────────────

interface Series2 {
  mids: MidPoints;
  lean: Series;
  kneeIn: Pair<Series>;
  flex: Pair<Series> | null;
  flexMethod: '2d' | '3d' | null;
  frontal: boolean;
  sagittal: boolean;
}

function buildSeries(ctx: MetricContext): Series2 {
  const g = ctx.grid;
  const frontal = viewAllows('frontal', ctx.view, ctx.detected);
  const sagittal = viewAllows('sagittal', ctx.view, ctx.detected);
  const flexMethod: '2d' | '3d' | null = ctx.hasWorld ? '3d' : sagittal ? '2d' : null;
  return {
    mids: midPoints(g),
    lean: trunkLeanSeries(midPoints(g)),
    kneeIn: pair((s) => kneeInSeries(g, s)),
    flex: flexMethod ? pair((s) => kneeFlexionSeries(g, s, flexMethod)) : null,
    flexMethod,
    frontal,
    sagittal,
  };
}

/** knee_ankle_separation_ratio at sample k: horizontal knee separation / horizontal ankle separation. */
function separationAt(g: AnalysisGrid, k: number): number | null {
  const kn = Math.abs(g.X[25]![k]! - g.X[26]![k]!);
  const an = Math.abs(g.X[27]![k]! - g.X[28]![k]!);
  if (!Number.isFinite(kn) || !Number.isFinite(an) || an === 0) return null;
  return kn / an;
}

/** lateral_weight_shift at sample k (|midHip.X − midAnkle.X| / HW) with the direction toward the left or right hip. */
function weightShiftAt(g: AnalysisGrid, m: MidPoints, k: number, hw: number): { value: number; dir: Side | null } | null {
  const dx = m.hipX[k]! - m.ankleX[k]!;
  const leftward = g.X[23]![k]! - g.X[24]![k]!;
  if (!Number.isFinite(dx) || !Number.isFinite(leftward)) return null;
  const s = Math.sign(dx * leftward);
  return { value: Math.abs(dx) / hw, dir: s > 0 ? 'left' : s < 0 ? 'right' : null };
}

function majoritySide(dirs: (Side | null)[]): Side | undefined {
  const l = dirs.filter((d) => d === 'left').length;
  const r = dirs.filter((d) => d === 'right').length;
  return l > r ? 'left' : r > l ? 'right' : undefined;
}

const tAt = (g: AnalysisGrid, k: number) => g.t[k]!;
const offsetAt = (g: AnalysisGrid, s: Side, k: number): number | null => {
  const o = kneeInAt(g, s, k).offset;
  return Number.isFinite(o) ? o : null;
};

// ───────────────────────────── Squat and single-leg squat ─────────────────────────────

function squatFamily(ctx: MetricContext, singleLeg: boolean): MetricsResult {
  const g = ctx.grid;
  const S = buildSeries(ctx);
  const LL = ctx.scale.legLengthPx;
  // v3: periods with both feet off the floor neither set the standing level nor belong to a valid rep.
  const flights = detectFloorFlights(g.Y[27]!, g.Y[28]!, LL);
  const d = depthSignal(S.mids.hipY, LL, flights);
  const raw = segmentSquat(d, g.t, singleLeg, flights);
  if (singleLeg) {
    const world = ctx.hasWorld ? worldStanceContext(g, d) : { up: null, legLengthM: Number.NaN };
    const sctx: StanceContext = { grid: g, legLengthPx: LL, up: world.up, legLengthM: world.legLengthM };
    for (const r of raw) {
      if (!r.valid) continue;
      const side = stanceSide(sctx, r.start, r.end);
      if (side) r.side = side;
      else {
        r.valid = false;
        r.invalidReason = 'stance_side_unclear';
      }
    }
  }
  const valid = raw.filter((r) => r.valid);

  // Per-rep values (squat: both sides; single-leg: stance side only).
  const kneeIn = valid.map((r) => pair((s) => (singleLeg && r.side !== s ? null : windowMax(S.kneeIn[s], r.start, r.end))));
  const flex = valid.map((r) => pair((s) => (!S.flex || (singleLeg && r.side !== s) ? null : windowMax(S.flex[s], r.start, r.end))));
  const medial = valid.map((r, i) => pair((s) => (kneeIn[i]![s] ? offsetAt(g, s, kneeIn[i]![s]!.index) : null)));
  const lean = valid.map((r) => windowMax(S.lean, r.start, r.end)?.value ?? null);
  const depth = valid.map((r) => windowMax(d, r.start, r.end)?.value ?? null);

  const reps: RepSegment[] = raw.map((r, idx) => {
    const seg: RepSegment = { index: idx, startT: tAt(g, r.start), endT: tAt(g, r.end), events: { bottomT: tAt(g, r.bottom) }, valid: r.valid };
    if (r.side) seg.side = r.side;
    if (r.invalidReason) seg.invalidReason = r.invalidReason;
    const vi = valid.indexOf(r);
    if (vi >= 0) {
      for (const s of SIDES) {
        const ki = kneeIn[vi]![s];
        if (ki && S.frontal) seg.events[`peakKneeIn${cap(s)}T`] = tAt(g, ki.index);
        const fx = flex[vi]![s];
        if (fx) seg.events[`peakFlexion${cap(s)}T`] = tAt(g, fx.index);
      }
    }
    return seg;
  });

  const metrics: MetricValue[] = [];
  const perSide = (s: Side, arr: Pair<{ value: number } | null>[]) =>
    valid.filter((r) => !singleLeg || r.side === s).map((r) => arr[valid.indexOf(r)]![s]?.value ?? null);
  const perSideNum = (s: Side, arr: Pair<number | null>[]) => valid.filter((r) => !singleLeg || r.side === s).map((r) => arr[valid.indexOf(r)]![s]);

  for (const s of SIDES) {
    metrics.push(S.frontal ? fromPerRep('knee_in_angle_peak', 'deg', perSide(s, kneeIn), { side: s }) : unavailable('knee_in_angle_peak', 'deg', 'not_applicable_for_view', s));
  }
  for (const s of SIDES) {
    metrics.push(
      S.flex ? fromPerRep('knee_flexion_peak', 'deg', perSide(s, flex), { side: s, method: S.flexMethod! }) : unavailable('knee_flexion_peak', 'deg', 'not_applicable_for_view', s),
    );
  }
  if (!singleLeg) {
    const sep = valid.map((r, i) => {
      const fl = flex[i]!.left, fr = flex[i]!.right;
      return fl && fr ? separationAt(g, Math.floor((fl.index + fr.index) / 2)) : null;
    });
    metrics.push(S.frontal && S.flex ? fromPerRep('knee_ankle_separation_ratio', 'ratio', sep) : unavailable('knee_ankle_separation_ratio', 'ratio', 'not_applicable_for_view'));
  }
  for (const s of SIDES) {
    metrics.push(S.frontal ? fromPerRep('knee_medial_offset', 'ratio', perSideNum(s, medial), { side: s }) : unavailable('knee_medial_offset', 'ratio', 'not_applicable_for_view', s));
  }
  metrics.push(S.frontal ? fromPerRep('trunk_lateral_lean_peak', 'deg', lean) : unavailable('trunk_lateral_lean_peak', 'deg', 'not_applicable_for_view'));
  if (!singleLeg) {
    metrics.push(S.sagittal ? fromPerRep('trunk_forward_lean_peak', 'deg', lean) : unavailable('trunk_forward_lean_peak', 'deg', 'not_applicable_for_view'));
    const shifts = valid.map((r) => weightShiftAt(g, S.mids, r.bottom, ctx.scale.hipWidthPx));
    if (S.frontal) {
      const m = fromPerRep('lateral_weight_shift', 'hw', shifts.map((x) => x?.value ?? null));
      const side = majoritySide(shifts.map((x) => x?.dir ?? null));
      if (m.value !== null && side) m.side = side;
      metrics.push(m);
    } else metrics.push(unavailable('lateral_weight_shift', 'hw', 'not_applicable_for_view'));
  }
  metrics.push(fromPerRep('squat_depth', 'll', depth));
  if (singleLeg) {
    const drop = pair((s) => pelvicDropSeries(g, s));
    for (const s of SIDES) {
      const per = valid.filter((r) => r.side === s).map((r) => windowMax(drop[s], r.start, r.end)?.value ?? null);
      metrics.push(S.frontal ? fromPerRep('pelvic_drop_peak', 'deg', per, { side: s }) : unavailable('pelvic_drop_peak', 'deg', 'not_applicable_for_view', s));
    }
  }

  // Derived (§7)
  if (!singleLeg) metrics.push(asymmetry(metrics, 'knee_in_angle_peak', 'knee_in_angle_asymmetry', true));
  metrics.push(asymmetry(metrics, 'knee_flexion_peak', 'knee_flexion_asymmetry', !singleLeg));
  if (!singleLeg) {
    const n = valid.length;
    metrics.push(consistency(metrics, n, ['squat_depth']));
    metrics.push(driftKneeIn(metrics, n, DRIFT_MIN_REPS_SQUAT));
    metrics.push(driftOf(find(metrics, 'squat_depth'), 'form_drift_depth', 'll', n, DRIFT_MIN_REPS_SQUAT, 'first_minus_last'));
    metrics.push(driftOf(find(metrics, S.sagittal ? 'trunk_forward_lean_peak' : 'trunk_lateral_lean_peak'), 'form_drift_trunk', 'deg', n, DRIFT_MIN_REPS_SQUAT, 'last_minus_first'));
  } else {
    // Per leg (§7, §15 note 10): each stance side's valid reps in time order.
    const onLeg = (s: Side, arr: PerRep): PerRep => valid.flatMap((r, i) => (r.side === s ? [arr[i]!] : []));
    for (const s of SIDES) {
      const flexOnLeg = find(metrics, 'knee_flexion_peak', s)?.perRep ?? [];
      metrics.push(consistencyOf([flexOnLeg, onLeg(s, depth)], valid.filter((r) => r.side === s).length, s));
    }
    for (const s of SIDES) metrics.push(legDrift('form_drift_knee_in', 'deg', perSide(s, kneeIn), 'last_minus_first', s, S.frontal));
    for (const s of SIDES) metrics.push(legDrift('form_drift_depth', 'll', onLeg(s, depth), 'first_minus_last', s, true));
    for (const s of SIDES) metrics.push(legDrift('form_drift_trunk', 'deg', onLeg(s, lean), 'last_minus_first', s, S.frontal));
  }
  return { metrics, reps, validReps: valid.length };
}

// ───────────────────────────── Jump landing ─────────────────────────────

function jumpMetrics(ctx: MetricContext): MetricsResult {
  const g = ctx.grid;
  const S = buildSeries(ctx);
  const LL = ctx.scale.legLengthPx;
  const TL = ctx.scale.torsoLengthPx;
  const raw: JumpRep[] = segmentJump(g.Y[27]!, g.Y[28]!, LL);
  const valid = raw.filter((r) => r.valid);
  const last = g.n - 1;
  const acc = gradient(gradient(S.mids.hipY, GRID_DT_S), GRID_DT_S);
  const vx = gradient(S.mids.hipX, GRID_DT_S);
  const vy = gradient(S.mids.hipY, GRID_DT_S);
  const speed = new Float64Array(g.n);
  for (let k = 0; k < g.n; k++) speed[k] = Math.hypot(vx[k]!, vy[k]!) / TL;

  interface Calc {
    kneeIn: Pair<{ value: number; index: number } | null>;
    peak: Pair<{ value: number; index: number } | null>;
    atIC: Pair<number | null>;
    exc: Pair<number | null>;
    ttp: Pair<number | null>;
    peakK: number | null;
    sep: number | null;
    medial: Pair<number | null>;
    lean: number | null;
    shift: { value: number; dir: Side | null } | null;
    decel: number | null;
    stab: { value: number | null; reason?: MetricReason; index?: number };
    contact: number;
  }
  const calcs: Calc[] = valid.map((r) => {
    const ic = r.ic!;
    const icS: Pair<number> = { left: r.icLeft!, right: r.icRight! };
    const kneeIn = pair((s) => windowMax(S.kneeIn[s], ic, Math.min(ic + JUMP_LANDING_WINDOW, last)));
    const peak = pair((s) => (S.flex ? windowMax(S.flex[s], ic, Math.min(ic + JUMP_PEAK_FLEX_WINDOW, last)) : null));
    const atIC = pair((s) => (S.flex ? valueAt(S.flex[s], icS[s]) : null));
    const exc = pair((s) => (peak[s] && atIC[s] !== null ? peak[s]!.value - atIC[s]! : null));
    const ttp = pair((s) => (peak[s] ? (peak[s]!.index - icS[s]) * GRID_DT_S : null));
    const peakK = peak.left && peak.right ? Math.floor((peak.left.index + peak.right.index) / 2) : null;
    const decelMax = windowMax(acc.map((a) => -a), ic, ic + JUMP_DECEL_WINDOW);
    let stab: Calc['stab'];
    if (!hasCoverage(speed, ic, r.end)) stab = { value: null, reason: 'insufficient_tracking' };
    else {
      stab = { value: null, reason: 'not_detected' };
      for (let k = ic + STABILIZE_DELAY; k + STABILIZE_HOLD <= r.end; k++) {
        let ok = true;
        for (let q = k; q <= k + STABILIZE_HOLD; q++) {
          if (!(speed[q]! < STABILIZE_SPEED_TL)) {
            ok = false;
            break;
          }
        }
        if (ok) {
          stab = { value: (k - ic) * GRID_DT_S, index: k };
          break;
        }
      }
    }
    return {
      kneeIn,
      peak,
      atIC,
      exc,
      ttp,
      peakK,
      sep: peakK !== null ? separationAt(g, peakK) : null,
      medial: pair((s) => (kneeIn[s] ? offsetAt(g, s, kneeIn[s]!.index) : null)),
      lean: windowMax(S.lean, r.start, r.end)?.value ?? null,
      shift: peakK !== null ? weightShiftAt(g, S.mids, peakK, ctx.scale.hipWidthPx) : null,
      decel: decelMax ? decelMax.value / TL : null,
      stab,
      contact: Math.abs(r.icLeft! - r.icRight!) * GRID_DT_S,
    };
  });

  const reps: RepSegment[] = raw.map((r, idx) => {
    const seg: RepSegment = { index: idx, startT: tAt(g, r.start), endT: tAt(g, r.end), events: { flightStartT: tAt(g, r.flightStart) }, valid: r.valid };
    if (r.invalidReason) seg.invalidReason = r.invalidReason;
    if (r.ic !== null) seg.events.initialContactT = tAt(g, r.ic);
    if (r.icLeft !== null) seg.events.initialContactLeftT = tAt(g, r.icLeft);
    if (r.icRight !== null) seg.events.initialContactRightT = tAt(g, r.icRight);
    const vi = valid.indexOf(r);
    if (vi >= 0) {
      const c = calcs[vi]!;
      for (const s of SIDES) {
        if (c.peak[s]) seg.events[`peakFlexion${cap(s)}T`] = tAt(g, c.peak[s]!.index);
        if (c.kneeIn[s] && S.frontal) seg.events[`peakKneeIn${cap(s)}T`] = tAt(g, c.kneeIn[s]!.index);
      }
      if (c.peakK !== null) seg.events.peakFlexionT = tAt(g, c.peakK);
      if (c.stab.index !== undefined) seg.events.stabilizedT = tAt(g, c.stab.index);
    }
    return seg;
  });

  const metrics: MetricValue[] = [];
  const m = S.flexMethod ?? undefined;
  const flexOrNA = (id: MetricId, unit: MetricUnit, s: Side, per: PerRep) =>
    S.flex ? fromPerRep(id, unit, per, { side: s, method: m }) : unavailable(id, unit, 'not_applicable_for_view', s);
  for (const s of SIDES) metrics.push(S.frontal ? fromPerRep('knee_in_angle_peak', 'deg', calcs.map((c) => c.kneeIn[s]?.value ?? null), { side: s }) : unavailable('knee_in_angle_peak', 'deg', 'not_applicable_for_view', s));
  for (const s of SIDES) metrics.push(flexOrNA('knee_flexion_peak', 'deg', s, calcs.map((c) => c.peak[s]?.value ?? null)));
  for (const s of SIDES) metrics.push(flexOrNA('knee_flexion_initial_contact', 'deg', s, calcs.map((c) => c.atIC[s])));
  for (const s of SIDES) metrics.push(flexOrNA('knee_flexion_excursion', 'deg', s, calcs.map((c) => c.exc[s])));
  for (const s of SIDES) metrics.push(flexOrNA('time_to_peak_flexion', 's', s, calcs.map((c) => c.ttp[s])));
  metrics.push(S.frontal && S.flex ? fromPerRep('knee_ankle_separation_ratio', 'ratio', calcs.map((c) => c.sep)) : unavailable('knee_ankle_separation_ratio', 'ratio', 'not_applicable_for_view'));
  for (const s of SIDES) metrics.push(S.frontal ? fromPerRep('knee_medial_offset', 'ratio', calcs.map((c) => c.medial[s]), { side: s }) : unavailable('knee_medial_offset', 'ratio', 'not_applicable_for_view', s));
  metrics.push(S.frontal ? fromPerRep('trunk_lateral_lean_peak', 'deg', calcs.map((c) => c.lean)) : unavailable('trunk_lateral_lean_peak', 'deg', 'not_applicable_for_view'));
  if (S.frontal && S.flex) {
    const ws = fromPerRep('lateral_weight_shift', 'hw', calcs.map((c) => c.shift?.value ?? null));
    const side = majoritySide(calcs.map((c) => c.shift?.dir ?? null));
    if (ws.value !== null && side) ws.side = side;
    metrics.push(ws);
  } else metrics.push(unavailable('lateral_weight_shift', 'hw', 'not_applicable_for_view'));
  metrics.push(fromPerRep('landing_deceleration', 'tl_per_s2', calcs.map((c) => c.decel)));
  const stabReason: MetricReason = calcs.some((c) => c.stab.reason === 'not_detected') ? 'not_detected' : 'insufficient_tracking';
  metrics.push(fromPerRep('time_to_stabilize', 's', calcs.map((c) => c.stab.value), { emptyReason: stabReason }));
  metrics.push(fromPerRep('landing_contact_asymmetry', 's', calcs.map((c) => c.contact)));

  metrics.push(asymmetry(metrics, 'knee_in_angle_peak', 'knee_in_angle_asymmetry', true));
  metrics.push(asymmetry(metrics, 'knee_flexion_peak', 'knee_flexion_asymmetry', true));
  const n = valid.length;
  metrics.push(consistency(metrics, n, ['knee_flexion_excursion']));
  metrics.push(driftKneeIn(metrics, n, DRIFT_MIN_REPS_JUMP));
  metrics.push(driftOf(find(metrics, 'trunk_lateral_lean_peak'), 'form_drift_trunk', 'deg', n, DRIFT_MIN_REPS_JUMP, 'last_minus_first'));
  return { metrics, reps, validReps: valid.length };
}

// ───────────────────────────── Running ─────────────────────────────

/**
 * Inputs of running stride consistency for one foot (§7, §15 note 8), per stride [k0, k1] (sample indices of two
 * consecutive strikes of that foot): its knee_flexion_peak (`flexPeak`, aligned with `spans`) and its time in seconds.
 * A stride counts only when it was tracked throughout, including each strike's ±4-sample detection window: the foot's
 * ankle Y and (when available) knee flexion are finite on every sample, so strikes found at the edge of a tracking gap
 * do not count. Its time also needs 0.5–1.5 × the median stride of that foot (a missed or extra strike otherwise),
 * checked on whole sample counts so both implementations decide boundary cases identically.
 */
export function strideSeries(spans: readonly (readonly [number, number])[], ankleY: Series, flex: Series | null, flexPeak: PerRep): { flex: PerRep; time: PerRep } {
  const med = medianOf(spans.map(([k0, k1]) => k1 - k0));
  const out: { flex: PerRep; time: PerRep } = { flex: [], time: [] };
  spans.forEach(([k0, k1], i) => {
    let tracked = true;
    const hi = Math.min(ankleY.length - 1, k1 + STRIKE_PEAK_HALF);
    for (let k = Math.max(0, k0 - STRIKE_PEAK_HALF); k <= hi && tracked; k++) {
      tracked = Number.isFinite(ankleY[k]!) && (!flex || Number.isFinite(flex[k]!));
    }
    const d = k1 - k0;
    out.flex.push(tracked ? (flexPeak[i] ?? null) : null);
    out.time.push(tracked && d >= STRIDE_TIME_MIN_RATIO * med && d <= STRIDE_TIME_MAX_RATIO * med ? d / ANALYSIS_FPS : null);
  });
  return out;
}

function runningMetrics(ctx: MetricContext): MetricsResult {
  const g = ctx.grid;
  const S = buildSeries(ctx);
  const LL = ctx.scale.legLengthPx;
  const strikes = pair((s) => detectStrikes(g.Y[SIDE_LANDMARKS[s].ankle]!, LL));
  const ok = strikes.left.length >= MIN_STRIKES_PER_SIDE && strikes.right.length >= MIN_STRIKES_PER_SIDE;
  const merged = [...strikes.left.map((k) => ({ k, side: 'left' as Side })), ...strikes.right.map((k) => ({ k, side: 'right' as Side }))].sort(
    (a, b) => a.k - b.k || (a.side === 'left' ? -1 : 1),
  );
  const reps: RepSegment[] = merged.map((s, i) => {
    const seg: RepSegment = { index: i, startT: tAt(g, s.k), endT: tAt(g, s.k), events: { strikeT: tAt(g, s.k) }, side: s.side, valid: ok };
    if (!ok) seg.invalidReason = 'too_few_strikes';
    return seg;
  });
  const dir = runningDirection(g.X[0]!, S.mids.earX);
  const metrics: MetricValue[] = [];
  const none = (id: MetricId, unit: MetricUnit, side?: Side, view?: CameraView) =>
    unavailable(id, unit, view && !viewAllows(view, ctx.view, ctx.detected) ? 'not_applicable_for_view' : 'insufficient_reps', side);

  if (!ok) {
    for (const s of SIDES) metrics.push(S.flex ? none('knee_flexion_peak', 'deg', s) : unavailable('knee_flexion_peak', 'deg', 'not_applicable_for_view', s));
    metrics.push(none('trunk_forward_lean_mean', 'deg', undefined, 'sagittal'));
    metrics.push(none('cadence', 'spm'));
    metrics.push(none('vertical_oscillation', 'll'));
    for (const s of SIDES) metrics.push(none('overstride', 'll', s, 'sagittal'));
    for (const s of SIDES) metrics.push(S.flex ? none('knee_flexion_at_strike', 'deg', s) : unavailable('knee_flexion_at_strike', 'deg', 'not_applicable_for_view', s));
    metrics.push(none('step_time_asymmetry', 'percent'));
    metrics.push(asymmetry(metrics, 'knee_flexion_peak', 'knee_flexion_asymmetry', false));
    metrics.push(none('movement_consistency', 'percent'));
    metrics.push(none('form_drift_overstride', 'll', undefined, 'sagittal'));
    return { metrics, reps, validReps: 0 };
  }

  const strides = (s: Side) => strikes[s].slice(0, -1).map((k, i) => [k, strikes[s][i + 1]!] as const);
  for (const s of SIDES) {
    metrics.push(
      S.flex
        ? fromPerRep('knee_flexion_peak', 'deg', strides(s).map(([a, b]) => windowMax(S.flex![s], a, b)?.value ?? null), { side: s, method: S.flexMethod! })
        : unavailable('knee_flexion_peak', 'deg', 'not_applicable_for_view', s),
    );
  }
  if (!S.sagittal) metrics.push(unavailable('trunk_forward_lean_mean', 'deg', 'not_applicable_for_view'));
  else if (dir === 0) metrics.push(unavailable('trunk_forward_lean_mean', 'deg', 'not_detected'));
  else metrics.push(single('trunk_forward_lean_mean', 'deg', windowMean(signedForwardLeanSeries(S.mids, dir), 0, g.n - 1)));

  const first = merged[0]!.k, lastK = merged[merged.length - 1]!.k;
  metrics.push(single('cadence', 'spm', lastK > first ? (60 * (merged.length - 1)) / ((lastK - first) * GRID_DT_S) : null));

  const allStrides = SIDES.flatMap((s) => strides(s)).sort((a, b) => a[0] - b[0]);
  const vo = allStrides.map(([a, b]) => {
    const hi = windowMax(S.mids.hipY, a, b);
    const lo = windowMin(S.mids.hipY, a, b);
    return hi && lo !== null ? (hi.value - lo) / LL : null;
  });
  metrics.push(fromPerRep('vertical_oscillation', 'll', vo));

  const overAt = (s: Side, k: number): number | null => {
    const v = dir * (g.X[SIDE_LANDMARKS[s].ankle]![k]! - S.mids.hipX[k]!);
    return Number.isFinite(v) ? Math.max(0, v) / LL : null;
  };
  for (const s of SIDES) {
    if (!S.sagittal) metrics.push(unavailable('overstride', 'll', 'not_applicable_for_view', s));
    else if (dir === 0) metrics.push(unavailable('overstride', 'll', 'not_detected', s));
    else metrics.push(fromPerRep('overstride', 'll', strikes[s].map((k) => overAt(s, k)), { side: s }));
  }
  for (const s of SIDES) {
    metrics.push(
      S.flex
        ? fromPerRep('knee_flexion_at_strike', 'deg', strikes[s].map((k) => valueAt(S.flex![s], k)), { side: s, method: S.flexMethod! })
        : unavailable('knee_flexion_at_strike', 'deg', 'not_applicable_for_view', s),
    );
  }
  const lr: number[] = [], rl: number[] = [];
  for (let i = 1; i < merged.length; i++) {
    const a = merged[i - 1]!, b = merged[i]!;
    if (a.side === 'left' && b.side === 'right') lr.push((b.k - a.k) * GRID_DT_S);
    else if (a.side === 'right' && b.side === 'left') rl.push((b.k - a.k) * GRID_DT_S);
  }
  const a = meanOf(lr), b = meanOf(rl);
  metrics.push(single('step_time_asymmetry', 'percent', Number.isFinite(a) && Number.isFinite(b) && a + b > 0 ? (100 * Math.abs(a - b)) / ((a + b) / 2) : null));
  metrics.push(asymmetry(metrics, 'knee_flexion_peak', 'knee_flexion_asymmetry', false));

  // Stride consistency (§7, §15 note 8)
  const strideOf = (s: Side) => strideSeries(strides(s), g.Y[SIDE_LANDMARKS[s].ankle]!, S.flex?.[s] ?? null, find(metrics, 'knee_flexion_peak', s)?.perRep ?? []);
  const L = strideOf('left');
  const R = strideOf('right');
  metrics.push(consistencyOf([L.flex, R.flex, L.time, R.time], merged.length));

  if (!S.sagittal) metrics.push(unavailable('form_drift_overstride', 'll', 'not_applicable_for_view'));
  else if (dir === 0) metrics.push(unavailable('form_drift_overstride', 'll', 'not_detected'));
  else {
    const per = merged.map((s) => overAt(s.side, s.k));
    const q = Math.floor(per.length / 4);
    const block = (arr: PerRep) => (arr.filter((v) => v !== null).length / arr.length >= MIN_FINITE_RATIO ? meanOf(arr.filter((v): v is number => v !== null)) : Number.NaN);
    const v = q > 0 ? block(per.slice(per.length - q)) - block(per.slice(0, q)) : Number.NaN;
    metrics.push(single('form_drift_overstride', 'll', Number.isFinite(v) ? v : null));
  }
  return { metrics, reps, validReps: merged.length };
}

// ───────────────────────────── Derived metrics ─────────────────────────────

/** |L − R| of a per-side metric; per-rep |L_i − R_i| when the per-rep arrays are aligned (bilateral types). */
function asymmetry(ms: MetricValue[], base: MetricId, id: MetricId, aligned: boolean): MetricValue {
  const L = find(ms, base, 'left');
  const R = find(ms, base, 'right');
  if (!L || !R || L.value === null || R.value === null) return unavailable(id, 'deg', inputReason(L, R));
  const m: MetricValue = { id, value: Math.abs(L.value - R.value), unit: 'deg' };
  if (aligned && L.perRep && R.perRep && L.perRep.length === R.perRep.length) {
    m.perRep = L.perRep.map((l, i) => (l !== null && R.perRep![i] !== null ? Math.abs(l - R.perRep![i]!) : null));
  }
  if (L.method) m.method = L.method;
  return m;
}

/**
 * movement_consistency from per-rep series (§7): 100 · (1 − min(1, meanCV / 0.25)), meanCV = mean of std/|mean| over
 * the series with ≥ 3 values and a non-zero mean. `reps` is the count the minimum applies to (single-leg: that leg).
 */
function consistencyOf(series: readonly PerRep[], reps: number, side?: Side): MetricValue {
  if (reps < CONSISTENCY_MIN_REPS) return unavailable('movement_consistency', 'percent', 'insufficient_reps', side);
  const cvs: number[] = [];
  for (const per of series) {
    const vals = per.filter((v): v is number => v !== null);
    if (vals.length < CONSISTENCY_MIN_REPS) continue;
    const mu = meanOf(vals);
    if (!(Math.abs(mu) > 0)) continue;
    cvs.push(stdOf(vals) / Math.abs(mu));
  }
  if (cvs.length === 0) return unavailable('movement_consistency', 'percent', 'insufficient_tracking', side);
  const m: MetricValue = { id: 'movement_consistency', value: 100 * (1 - Math.min(1, meanOf(cvs) / CONSISTENCY_CV_FULL)), unit: 'percent' };
  if (side) m.side = side;
  return m;
}

/** movement_consistency over knee_flexion_peak L/R and the type's metrics (both sides of a per-side metric). */
function consistency(ms: MetricValue[], validReps: number, extra: MetricId[]): MetricValue {
  const series: (MetricValue | undefined)[] = [find(ms, 'knee_flexion_peak', 'left'), find(ms, 'knee_flexion_peak', 'right')];
  for (const id of extra) {
    const sided = ms.filter((m) => m.id === id && m.side);
    if (sided.length) series.push(...sided);
    else series.push(find(ms, id));
  }
  return consistencyOf(series.map((m) => m?.perRep ?? []), validReps);
}

/** Means of the first and the last `size` per-rep values (non-null values only); null when a block has no value. */
function blockMeans(per: PerRep, size: number): { first: number; last: number } | null {
  if (size < 1 || per.length < size) return null;
  const mean = (arr: PerRep) => meanOf(arr.filter((v): v is number => v !== null));
  const first = mean(per.slice(0, size));
  const last = mean(per.slice(per.length - size));
  return Number.isFinite(first) && Number.isFinite(last) ? { first, last } : null;
}

type DriftMode = 'first_minus_last' | 'last_minus_first';

/** A form_drift value from blocks of `size` reps; insufficient_tracking when a block has no value. */
function driftFrom(id: MetricId, unit: MetricUnit, per: PerRep, size: number, mode: DriftMode, side?: Side): MetricValue {
  const b = blockMeans(per, size);
  if (!b) return unavailable(id, unit, 'insufficient_tracking', side);
  const m: MetricValue = { id, value: mode === 'first_minus_last' ? b.first - b.last : b.last - b.first, unit };
  if (side) m.side = side;
  return m;
}

/** First and last third of the reps (floor(n / 3) reps each). */
const driftThirds = (id: MetricId, unit: MetricUnit, per: PerRep, mode: DriftMode) => driftFrom(id, unit, per, Math.floor(per.length / 3), mode);

/** form_drift_knee_in: per-rep max(L, R) knee-in, last third minus first third. */
function driftKneeIn(ms: MetricValue[], validReps: number, minReps: number): MetricValue {
  const L = find(ms, 'knee_in_angle_peak', 'left');
  const R = find(ms, 'knee_in_angle_peak', 'right');
  if (L?.reason === 'not_applicable_for_view') return unavailable('form_drift_knee_in', 'deg', 'not_applicable_for_view');
  if (validReps < minReps) return unavailable('form_drift_knee_in', 'deg', 'insufficient_reps');
  const per: PerRep = (L?.perRep ?? []).map((l, i) => {
    const r = R?.perRep?.[i] ?? null;
    return l === null ? r : r === null ? l : Math.max(l, r);
  });
  return driftThirds('form_drift_knee_in', 'deg', per, 'last_minus_first');
}

function driftOf(base: MetricValue | undefined, id: MetricId, unit: MetricUnit, validReps: number, minReps: number, mode: DriftMode): MetricValue {
  if (base?.reason === 'not_applicable_for_view') return unavailable(id, unit, 'not_applicable_for_view');
  if (validReps < minReps) return unavailable(id, unit, 'insufficient_reps');
  return driftThirds(id, unit, base?.perRep ?? [], mode);
}

/**
 * Single-leg squat drift for one leg (§7, §15 note 10): that leg's per-rep values in time order, blocks of
 * max(2, floor(n / 3)) reps, at least 4 valid reps on the leg.
 */
function legDrift(id: MetricId, unit: MetricUnit, per: PerRep, mode: DriftMode, side: Side, viewOk: boolean): MetricValue {
  if (!viewOk) return unavailable(id, unit, 'not_applicable_for_view', side);
  if (per.length < DRIFT_MIN_REPS_SINGLE_LEG) return unavailable(id, unit, 'insufficient_reps', side);
  return driftFrom(id, unit, per, Math.max(DRIFT_BLOCK_MIN_SINGLE_LEG, Math.floor(per.length / 3)), mode, side);
}

// ───────────────────────────── Entry points ─────────────────────────────

/** Metric ids (with sides) produced for each type, in output order. */
export const METRIC_LAYOUT: Readonly<Record<AssessmentType, readonly (readonly [MetricId, MetricUnit, boolean])[]>> = {
  squat: [
    ['knee_in_angle_peak', 'deg', true], ['knee_flexion_peak', 'deg', true], ['knee_ankle_separation_ratio', 'ratio', false],
    ['knee_medial_offset', 'ratio', true], ['trunk_lateral_lean_peak', 'deg', false], ['trunk_forward_lean_peak', 'deg', false],
    ['lateral_weight_shift', 'hw', false], ['squat_depth', 'll', false], ['knee_in_angle_asymmetry', 'deg', false],
    ['knee_flexion_asymmetry', 'deg', false], ['movement_consistency', 'percent', false], ['form_drift_knee_in', 'deg', false],
    ['form_drift_depth', 'll', false], ['form_drift_trunk', 'deg', false],
  ],
  jump_landing: [
    ['knee_in_angle_peak', 'deg', true], ['knee_flexion_peak', 'deg', true], ['knee_flexion_initial_contact', 'deg', true],
    ['knee_flexion_excursion', 'deg', true], ['time_to_peak_flexion', 's', true], ['knee_ankle_separation_ratio', 'ratio', false],
    ['knee_medial_offset', 'ratio', true], ['trunk_lateral_lean_peak', 'deg', false], ['lateral_weight_shift', 'hw', false],
    ['landing_deceleration', 'tl_per_s2', false], ['time_to_stabilize', 's', false], ['landing_contact_asymmetry', 's', false],
    ['knee_in_angle_asymmetry', 'deg', false], ['knee_flexion_asymmetry', 'deg', false], ['movement_consistency', 'percent', false],
    ['form_drift_knee_in', 'deg', false], ['form_drift_trunk', 'deg', false],
  ],
  single_leg_squat: [
    ['knee_in_angle_peak', 'deg', true], ['knee_flexion_peak', 'deg', true], ['knee_medial_offset', 'ratio', true],
    ['trunk_lateral_lean_peak', 'deg', false], ['squat_depth', 'll', false], ['pelvic_drop_peak', 'deg', true],
    ['knee_flexion_asymmetry', 'deg', false], ['movement_consistency', 'percent', true], ['form_drift_knee_in', 'deg', true],
    ['form_drift_depth', 'll', true], ['form_drift_trunk', 'deg', true],
  ],
  running: [
    ['knee_flexion_peak', 'deg', true], ['trunk_forward_lean_mean', 'deg', false], ['cadence', 'spm', false],
    ['vertical_oscillation', 'll', false], ['overstride', 'll', true], ['knee_flexion_at_strike', 'deg', true],
    ['step_time_asymmetry', 'percent', false], ['knee_flexion_asymmetry', 'deg', false], ['movement_consistency', 'percent', false],
    ['form_drift_overstride', 'll', false],
  ],
};

/** Every metric of a type as null with one reason (analysis could not run). */
export function nullMetrics(type: AssessmentType, reason: MetricReason): MetricValue[] {
  const out: MetricValue[] = [];
  for (const [id, unit, sided] of METRIC_LAYOUT[type] ?? []) {
    if (sided) for (const s of SIDES) out.push(unavailable(id, unit, reason, s));
    else out.push(unavailable(id, unit, reason));
  }
  return out;
}

/** Segment the session and compute all metrics of its type. */
export function computeMetrics(ctx: MetricContext): MetricsResult {
  switch (ctx.type) {
    case 'squat':
      return squatFamily(ctx, false);
    case 'single_leg_squat':
      return squatFamily(ctx, true);
    case 'jump_landing':
      return jumpMetrics(ctx);
    case 'running':
      return runningMetrics(ctx);
    default:
      return { metrics: [], reps: [], validReps: 0 };
  }
}

export type { SquatRep, JumpRep };
