"""Numeric constants of docs/ANALYSIS_SPEC.md, mirrored from packages/core/src/analysis/constants.ts and
packages/core/src/pose/landmarks.ts. Durations on the 30 Hz analysis grid are in samples (`round(seconds · 30)`),
exactly the integers the TypeScript implementation uses.
"""

from __future__ import annotations

from typing import Final

ANALYSIS_VERSION: Final = "analysis-v3"
"""Bumped with ANALYSIS_SPEC: v2 adds consistency and form drift for every assessment type; v3 accepts jump landings
followed by another jump once the landing window passed, and rejects squat reps in which the feet left the floor."""

ANALYSIS_FPS: Final = 30
GRID_DT_MS: Final = 1000 / 30
"""Grid step in ms: t_k = t_0 + k · GRID_DT_MS (1000 / 30 in double precision)."""
GRID_DT_S: Final = 1 / 30
"""Grid step in seconds (Δt for numpy.gradient)."""

# §3.1 usable landmark
USABLE_VISIBILITY: Final = 0.5
USABLE_MIN: Final = -0.05
USABLE_MAX: Final = 1.05

# §3.2 body scale
MIN_SCALE_FRAMES: Final = 10

# §3.3 glitch removal
GLITCH_MAX_DT_MS: Final = 100
GLITCH_JUMP_TL: Final = 0.5
GLITCH_NEIGHBOUR_TL: Final = 0.15

# §3.4 resampling
RESAMPLE_MAX_GAP_MS: Final = 200

# §3.5 smoothing: Savitzky–Golay window 7, polyorder 2 (SciPy savgol_filter(x, 7, 2, mode='nearest'))
SG_WINDOW: Final = 7
SG_POLYORDER: Final = 2
SG_HALF: Final = 3
SG_COEFFS: Final = tuple(c / 21 for c in (-2, 3, 6, 7, 6, 3, -2))

# §3.7 window coverage
MIN_FINITE_RATIO: Final = 0.7

# §4 confidence
CONF_W_VALID: Final = 0.4
CONF_W_LOWER_LIMB: Final = 0.25
CONF_W_VIEW: Final = 0.15
CONF_W_JITTER: Final = 0.1
CONF_W_REPS: Final = 0.1
JITTER_FULL_PENALTY: Final = 0.03
CONFIDENCE_HIGH: Final = 0.8
CONFIDENCE_MEDIUM: Final = 0.6

# §5 view detection
VIEW_WINDOW_MS: Final = 1500
VIEW_FRONTAL_SWR: Final = 0.5
VIEW_SAGITTAL_SWR: Final = 0.4
"""Real side views often project the shoulders slightly apart; 0.4 matches the live quality gate (TS constants.ts)."""

# §6 squat / single-leg segmentation
SQUAT_BASELINE_PERCENTILE: Final = 10
SQUAT_START_D: Final = 0.1
SQUAT_END_D: Final = 0.04
SQUAT_REFINE_D: Final = 0.03
SQUAT_VALID_PEAK_D: Final = 0.12
SINGLE_LEG_VALID_PEAK_D: Final = 0.08
REP_MIN_SEC: Final = 0.8
REP_MAX_SEC: Final = 8
STANCE_DIFF_LL: Final = 0.05
FLOOR_WINDOW: Final = 30
"""v3 floor contact (squat family): the floor of each ankle at sample k is the lower of its highest image positions
(max Y) in the second before and the second after k, so slowly shifting position never reads as leaving the floor."""
FLOOR_FLIGHT_MAX_SAMPLES: Final = 24
"""a squat-family flight (both ankles > 0.06 LL above their floor) lasts 3 to 24 samples (0.1–0.8 s)"""
FLOOR_FLIGHT_MARGIN: Final = 9
"""a squat rep is invalid ('left_floor') when a flight overlaps [start − 0.3 s, end + 0.3 s]"""

# §6 jump landing segmentation (samples at 30 Hz)
JUMP_FLOOR_PERCENTILE: Final = 90
JUMP_AIRBORNE_LL: Final = 0.06
JUMP_FLIGHT_MIN_SAMPLES: Final = 3
JUMP_CONTACT_LL: Final = 0.03
JUMP_LANDING_WINDOW: Final = 15
"""W = [IC, IC + 0.5 s]"""
JUMP_PEAK_FLEX_WINDOW: Final = 18
"""peak-flexion search [IC, IC + 0.6 s]"""
JUMP_PRE_FLIGHT: Final = 9
JUMP_POST_IC: Final = 60
JUMP_MIN_POST_IC: Final = 15
"""v3: valid if ≥ 0.5 s of data follows IC (IC + 15 ≤ n − 1) and the next flight, if any, starts after IC + 15."""
JUMP_DECEL_WINDOW: Final = 9
STABILIZE_DELAY: Final = 6
STABILIZE_HOLD: Final = 15
STABILIZE_SPEED_TL: Final = 0.25

# §6 running (samples at 30 Hz)
STRIKE_PEAK_HALF: Final = 4
STRIKE_PROMINENCE_HALF: Final = 9
STRIKE_PROMINENCE_LL: Final = 0.03
STRIKE_MIN_SEPARATION: Final = 8
STRIKE_CONTACT_LL: Final = 0.02
"""Spec note 1: each kept peak moves back to the first sample of its contact plateau (within 0.02 LL of the peak)."""
STRIKE_REFINE_MAX: Final = 8
MIN_STRIKES_PER_SIDE: Final = 8

# §7 derived metrics
CONSISTENCY_CV_FULL: Final = 0.25
CONSISTENCY_MIN_REPS: Final = 3
STRIDE_TIME_MIN_RATIO: Final = 0.5
STRIDE_TIME_MAX_RATIO: Final = 1.5
DRIFT_MIN_REPS_SQUAT: Final = 6
DRIFT_MIN_REPS_JUMP: Final = 3
"""v2: the protocol's three landings; each third holds one landing (§15 note 9)."""
DRIFT_MIN_REPS_SINGLE_LEG: Final = 4
DRIFT_BLOCK_MIN_SINGLE_LEG: Final = 2

# ------------------------------------------------------------------------------------ landmarks (pose/landmarks.ts)

LANDMARK_COUNT: Final = 33
NUMBERS_PER_FRAME: Final = LANDMARK_COUNT * 4

POSE_CONNECTIONS: Final[tuple[tuple[int, int], ...]] = (
    (0, 1), (1, 2), (2, 3), (3, 7), (0, 4), (4, 5), (5, 6), (6, 8), (9, 10),
    (11, 12), (11, 13), (13, 15), (15, 17), (15, 19), (15, 21), (17, 19),
    (12, 14), (14, 16), (16, 18), (16, 20), (16, 22), (18, 20),
    (11, 23), (12, 24), (23, 24),
    (23, 25), (24, 26), (25, 27), (26, 28), (27, 29), (28, 30), (29, 31), (30, 32), (27, 31), (28, 32),
)  # fmt: skip


def _neighbours() -> tuple[tuple[int, ...], ...]:
    lists: list[list[int]] = [[] for _ in range(LANDMARK_COUNT)]
    for a, b in POSE_CONNECTIONS:
        lists[a].append(b)
        lists[b].append(a)
    return tuple(tuple(n) for n in lists)


LANDMARK_NEIGHBOURS: Final = _neighbours()
"""Neighbour lists derived from POSE_CONNECTIONS in the same order as the TypeScript module (glitch detection)."""

LOWER_LIMB: Final = (23, 24, 25, 26, 27, 28, 29, 30, 31, 32)
TRUNK: Final = (11, 12, 23, 24)
REQUIRED_FOR_ANALYSIS: Final = (11, 12, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32)

SIDES: Final = ("left", "right")
SIDE_LANDMARKS: Final = {
    "left": {"shoulder": 11, "hip": 23, "knee": 25, "ankle": 27, "heel": 29, "foot_index": 31, "ear": 7},
    "right": {"shoulder": 12, "hip": 24, "knee": 26, "ankle": 28, "heel": 30, "foot_index": 32, "ear": 8},
}

# ------------------------------------------------------------------------------------ protocols (protocols/index.ts)

REQUIRED_REPS: Final = {"jump_landing": 3, "squat": 8, "single_leg_squat": 10, "running": 16}
"""`requiredReps` of each assessment protocol (repCoverage in the confidence, §4)."""
