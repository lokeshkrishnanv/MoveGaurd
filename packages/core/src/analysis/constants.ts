/**
 * Numeric constants of docs/ANALYSIS_SPEC.md (v3). Durations on the 30 Hz analysis grid are expressed in
 * samples (`round(seconds · 30)`) exactly as the spec states them, so the Python mirror can use the same integers.
 */

export const ANALYSIS_FPS = 30;
/** Grid step in ms: t_k = t_0 + k · GRID_DT_MS (1000 / 30, computed in double precision). */
export const GRID_DT_MS = 1000 / 30;
/** Grid step in seconds (Δt for numpy.gradient semantics). */
export const GRID_DT_S = 1 / 30;

// §3.1 usable landmark
export const USABLE_VISIBILITY = 0.5;
export const USABLE_MIN = -0.05;
export const USABLE_MAX = 1.05;

// §3.2 body scale
export const MIN_SCALE_FRAMES = 10;

// §3.3 glitch removal
export const GLITCH_MAX_DT_MS = 100;
export const GLITCH_JUMP_TL = 0.5;
export const GLITCH_NEIGHBOUR_TL = 0.15;

// §3.4 resampling
export const RESAMPLE_MAX_GAP_MS = 200;

// §3.5 smoothing: Savitzky–Golay window 7, polyorder 2 (SciPy savgol_filter(x, 7, 2, mode='nearest'))
export const SG_WINDOW = 7;
export const SG_HALF = 3;
export const SG_COEFFS: readonly number[] = [-2, 3, 6, 7, 6, 3, -2].map((c) => c / 21);

// §3.7 window coverage
export const MIN_FINITE_RATIO = 0.7;

// §4 confidence
export const CONF_W_VALID = 0.4;
export const CONF_W_LOWER_LIMB = 0.25;
export const CONF_W_VIEW = 0.15;
export const CONF_W_JITTER = 0.1;
export const CONF_W_REPS = 0.1;
export const JITTER_FULL_PENALTY = 0.03;
export const CONFIDENCE_HIGH = 0.8;
export const CONFIDENCE_MEDIUM = 0.6;

// §5 view detection
export const VIEW_WINDOW_MS = 1500;
export const VIEW_FRONTAL_SWR = 0.5;
/** Real side views often project the shoulders slightly apart; 0.4 matches the live quality gate. */
export const VIEW_SAGITTAL_SWR = 0.4;

// §6 squat / single-leg segmentation
export const SQUAT_BASELINE_PERCENTILE = 10;
export const SQUAT_START_D = 0.1;
export const SQUAT_END_D = 0.04;
export const SQUAT_REFINE_D = 0.03;
export const SQUAT_VALID_PEAK_D = 0.12;
export const SINGLE_LEG_VALID_PEAK_D = 0.08;
export const REP_MIN_SEC = 0.8;
export const REP_MAX_SEC = 8;
export const STANCE_DIFF_LL = 0.05;
/**
 * v3 floor contact (squat family). The floor of each ankle at sample k is the lower of its highest image positions
 * (max Y) in the second before and the second after k, so slowly shifting position never reads as leaving the floor.
 */
export const FLOOR_WINDOW = 30;
/** a squat-family flight (both ankles > 0.06 LL above their floor) lasts 3 to 24 samples (0.1–0.8 s) */
export const FLOOR_FLIGHT_MAX_SAMPLES = 24;
/** a squat rep is invalid (`left_floor`) when a flight overlaps [start − 0.3 s, end + 0.3 s] */
export const FLOOR_FLIGHT_MARGIN = 9;

// §6 jump landing segmentation (samples at 30 Hz)
export const JUMP_FLOOR_PERCENTILE = 90;
export const JUMP_AIRBORNE_LL = 0.06;
export const JUMP_FLIGHT_MIN_SAMPLES = 3;
export const JUMP_CONTACT_LL = 0.03;
/** W = [IC, IC + 0.5 s] */
export const JUMP_LANDING_WINDOW = 15;
/** peak-flexion search [IC, IC + 0.6 s] */
export const JUMP_PEAK_FLEX_WINDOW = 18;
/** rep start = flightStart − 0.3 s; end = min(IC + 2.0 s, nextFlightStart − 0.3 s) */
export const JUMP_PRE_FLIGHT = 9;
export const JUMP_POST_IC = 60;
/**
 * v3: valid if ≥ 0.5 s of data follows IC (IC + 15 ≤ n − 1) and the next flight, if any, starts after IC + 15, so the
 * whole landing window W is on the ground. A landing followed straight away by another jump (jumps in place) counts
 * when it holds W; v2 also required the next flight to start ≥ 0.8 s after IC.
 */
export const JUMP_MIN_POST_IC = 15;
/** landing_deceleration window [IC, IC + 0.3 s] */
export const JUMP_DECEL_WINDOW = 9;
/** time_to_stabilize: first t ≥ IC + 0.2 s with speed < 0.25 TL/s for all of [t, t + 0.5 s] */
export const STABILIZE_DELAY = 6;
export const STABILIZE_HOLD = 15;
export const STABILIZE_SPEED_TL = 0.25;

// §6 running (samples at 30 Hz)
export const STRIKE_PEAK_HALF = 4;
export const STRIKE_PROMINENCE_HALF = 9;
export const STRIKE_PROMINENCE_LL = 0.03;
/** kept strikes are at least 8 samples (0.25 s) apart: a candidate with |Δk| < 8 to a kept one is dropped */
export const STRIKE_MIN_SEPARATION = 8;
/**
 * Spec note (§6 running, step 4): each kept peak moves back to the first sample of its contact plateau, i.e. the
 * earliest sample of the contiguous run ending at the peak whose ankle Y is within 0.02 LL of the peak value,
 * looking back at most 8 samples. The planted foot keeps ankle Y nearly flat, so the raw argmax is arbitrary.
 */
export const STRIKE_CONTACT_LL = 0.02;
export const STRIKE_REFINE_MAX = 8;
export const MIN_STRIKES_PER_SIDE = 8;

// §7 derived metrics
export const CONSISTENCY_CV_FULL = 0.25;
/** movement_consistency: minimum valid reps (single-leg squat: per leg); a series also needs this many values */
export const CONSISTENCY_MIN_REPS = 3;
/** running stride consistency: stride times outside [0.5, 1.5] × that foot's median are missed or extra strikes (§15 note 8) */
export const STRIDE_TIME_MIN_RATIO = 0.5;
export const STRIDE_TIME_MAX_RATIO = 1.5;
export const DRIFT_MIN_REPS_SQUAT = 6;
/** v2: the protocol's three landings; each third holds one landing (§15 note 9) */
export const DRIFT_MIN_REPS_JUMP = 3;
/** single-leg squat drift per leg: ≥ 4 valid reps on that leg, blocks of max(2, floor(n/3)) reps (§15 note 10) */
export const DRIFT_MIN_REPS_SINGLE_LEG = 4;
export const DRIFT_BLOCK_MIN_SINGLE_LEG = 2;
