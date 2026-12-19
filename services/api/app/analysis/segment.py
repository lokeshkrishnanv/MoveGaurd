"""Segmentation (ANALYSIS_SPEC §6) on resampled, smoothed pixel data. Indices refer to the 30 Hz grid.
Mirrors packages/core/src/analysis/segment.ts.
"""

from __future__ import annotations

import math
from collections.abc import Sequence
from dataclasses import dataclass

import numpy as np

from app.analysis.constants import (
    FLOOR_FLIGHT_MARGIN,
    FLOOR_FLIGHT_MAX_SAMPLES,
    FLOOR_WINDOW,
    JUMP_AIRBORNE_LL,
    JUMP_CONTACT_LL,
    JUMP_FLIGHT_MIN_SAMPLES,
    JUMP_FLOOR_PERCENTILE,
    JUMP_MIN_POST_IC,
    JUMP_POST_IC,
    JUMP_PRE_FLIGHT,
    REP_MAX_SEC,
    REP_MIN_SEC,
    SINGLE_LEG_VALID_PEAK_D,
    SQUAT_BASELINE_PERCENTILE,
    SQUAT_END_D,
    SQUAT_REFINE_D,
    SQUAT_START_D,
    SQUAT_VALID_PEAK_D,
    STANCE_DIFF_LL,
    STRIKE_CONTACT_LL,
    STRIKE_MIN_SEPARATION,
    STRIKE_PEAK_HALF,
    STRIKE_PROMINENCE_HALF,
    STRIKE_PROMINENCE_LL,
    STRIKE_REFINE_MAX,
)
from app.analysis.preprocess import Grid
from app.analysis.signal import (
    Series,
    has_coverage,
    js_hypot,
    mean_of,
    median_of,
    percentile,
    run_bounds,
    sliding_extreme,
)

# ---------------------------------------------------------------------------- squat / single-leg squat


@dataclass
class SquatRep:
    start: int
    end: int
    bottom: int
    peak_d: float
    valid: bool
    invalid_reason: str | None = None
    side: str | None = None
    """single-leg stance side"""


@dataclass(frozen=True)
class FlightRun:
    """A period with both feet off the floor: grid samples start…end (inclusive)."""

    start: int
    end: int


def _height_above_floor(y: Series, leg_length_px: float) -> Series:
    """(floor − Y_k) / LL, where the floor at k is the lower (smaller Y) of the highest image positions (max Y over
    finite samples) in [k − 30, k − 1] and in [k + 1, k + 30]; the one available side at the edges; −∞ with neither."""
    n = y.size
    if n == 0:
        return np.zeros(0)
    z = np.where(np.isfinite(y), y, -np.inf)
    pad = np.full(FLOOR_WINDOW, -np.inf)
    before = np.lib.stride_tricks.sliding_window_view(np.concatenate((pad, z)), FLOOR_WINDOW)[:n].max(axis=1)
    after = np.lib.stride_tricks.sliding_window_view(np.concatenate((z, pad))[1:], FLOOR_WINDOW)[:n].max(axis=1)
    floor = np.where(before == -np.inf, after, np.where(after == -np.inf, before, np.minimum(before, after)))
    with np.errstate(invalid="ignore"):
        return (floor - y) / leg_length_px


def detect_floor_flights(ankle_yl: Series, ankle_yr: Series, leg_length_px: float) -> list[FlightRun]:
    """Squat-family floor contact (v3): flights with both feet off the floor.

    Both floors around a jump are the ground, while a person who steps forward or back has the new level on one side
    only, so shifting position never reads as leaving the floor. Airborne: both ankles more than 0.06 LL above their
    floor. A flight is an airborne run of 3 to 24 samples (0.1–0.8 s); longer runs are not jumps.
    """
    n = min(ankle_yl.size, ankle_yr.size)
    left = _height_above_floor(ankle_yl[:n], leg_length_px)
    right = _height_above_floor(ankle_yr[:n], leg_length_px)
    with np.errstate(invalid="ignore"):
        airborne = (left > JUMP_AIRBORNE_LL) & (right > JUMP_AIRBORNE_LL)
    runs: list[FlightRun] = []
    for start, end in run_bounds(airborne):
        if JUMP_FLIGHT_MIN_SAMPLES <= end - start + 1 <= FLOOR_FLIGHT_MAX_SAMPLES:
            runs.append(FlightRun(start, end))
    return runs


def depth_signal(hip_y: Series, leg_length_px: float, flights: Sequence[FlightRun] = ()) -> Series:
    """d(t) = (hipY − s0) / LL with s0 = 10th percentile of hipY over the samples farther than 9 samples (0.3 s) from
    every flight, the take-off and landing included (v3)."""
    grounded = hip_y.copy()
    for f in flights:
        grounded[max(0, f.start - FLOOR_FLIGHT_MARGIN) : min(hip_y.size - 1, f.end + FLOOR_FLIGHT_MARGIN) + 1] = np.nan
    s0 = percentile(grounded, SQUAT_BASELINE_PERCENTILE)
    return (hip_y - s0) / leg_length_px


def segment_squat(d: Series, grid_t: Series, single_leg: bool, flights: Sequence[FlightRun] = ()) -> list[SquatRep]:
    """A rep starts at the first sample with d > 0.10 and ends at the next sample with d < 0.04 (NaN samples never
    trigger either). The start is refined back to the last sample with d < 0.03, searching no earlier than the sample
    after the previous rep's end (or index 0); if none is found the start is that lower bound. A rep still open at the
    end of the data ends at the last sample and is invalid ('incomplete'). v3: a complete rep is invalid
    ('left_floor') when a flight overlaps [start − 9, end + 9] (0.3 s): it was a jump rather than a squat."""
    values = d.tolist()
    n = len(values)
    reps: list[SquatRep] = []
    lower = 0
    k = 0
    while k < n:
        if not values[k] > SQUAT_START_D:
            k += 1
            continue
        trigger = k
        m = trigger + 1
        while m < n and not values[m] < SQUAT_END_D:
            m += 1
        complete = m < n
        end = m if complete else n - 1
        start = lower
        for j in range(trigger - 1, lower - 1, -1):
            if values[j] < SQUAT_REFINE_D:
                start = j
                break
        bottom = start
        peak = -math.inf
        for j in range(start, end + 1):
            v = values[j]
            if math.isfinite(v) and v > peak:
                peak = v
                bottom = j
        duration = (grid_t[end] - grid_t[start]) / 1000
        min_peak = SINGLE_LEG_VALID_PEAK_D if single_leg else SQUAT_VALID_PEAK_D
        left_floor = any(
            f.start <= end + FLOOR_FLIGHT_MARGIN and f.end >= start - FLOOR_FLIGHT_MARGIN for f in flights
        )
        reason: str | None = None
        if not complete:
            reason = "incomplete"
        elif left_floor:
            reason = "left_floor"
        elif not peak >= min_peak:
            reason = "too_shallow"
        elif duration < REP_MIN_SEC:
            reason = "too_fast"
        elif duration > REP_MAX_SEC:
            reason = "too_slow"
        reps.append(SquatRep(start, end, bottom, peak, reason is None, reason))
        lower = end + 1
        k = end + 1
    return reps


@dataclass(frozen=True)
class StanceContext:
    grid: Grid
    leg_length_px: float
    up: tuple[float, float, float] | None
    """world-space "up" unit vector (hip-mid → shoulder-mid while standing) or None"""
    leg_length_m: float
    """world leg length in metres or NaN"""


def world_stance_context(g: Grid, d: Series) -> tuple[tuple[float, float, float] | None, float]:
    """World "up" = normalised component-wise median of (midShoulder − midHip) over standing samples (d < 0.03), and
    the world leg length (median over samples of the mean of both sides' |hip − knee| + |knee − ankle|)."""

    def length(a: int, b: int) -> np.ndarray:
        return js_hypot(g.WX[a] - g.WX[b], g.WY[a] - g.WY[b], g.WZ[a] - g.WZ[b])

    leg = (length(23, 25) + length(25, 27) + length(24, 26) + length(26, 28)) / 2
    vx = (g.WX[11] + g.WX[12]) / 2 - (g.WX[23] + g.WX[24]) / 2
    vy = (g.WY[11] + g.WY[12]) / 2 - (g.WY[23] + g.WY[24]) / 2
    vz = (g.WZ[11] + g.WZ[12]) / 2 - (g.WZ[23] + g.WZ[24]) / 2
    with np.errstate(invalid="ignore"):
        standing = (d < SQUAT_REFINE_D) & np.isfinite(vx + vy + vz)
    mx, my, mz = median_of(vx[standing]), median_of(vy[standing]), median_of(vz[standing])
    norm = float(js_hypot(mx, my, mz))
    up = (mx / norm, my / norm, mz / norm) if norm > 0 else None
    return up, median_of(leg)


def stance_side(ctx: StanceContext, start: int, end: int) -> str | None:
    """Stance side of a single-leg rep: the side whose ankle is lower by more than 0.05 LL on average during the rep.
    With world landmarks (≥ 70 % coverage in the rep) "lower" is measured along the world up vector in units of the
    world leg length (§15 note 3); otherwise in image Y (pixels / LL). None if unclear."""
    g = ctx.grid
    if ctx.up is not None and ctx.leg_length_m > 0:
        ux, uy, uz = ctx.up
        sl = slice(start, end + 1)
        # (A_R − A_L) · up: positive when the right ankle is higher, i.e. the left foot is the planted one.
        delta = (
            (g.WX[28, sl] - g.WX[27, sl]) * ux + (g.WY[28, sl] - g.WY[27, sl]) * uy + (g.WZ[28, sl] - g.WZ[27, sl]) * uz
        )
        if has_coverage(delta, 0, delta.size - 1):
            m = mean_of(delta) / ctx.leg_length_m
            if m > STANCE_DIFF_LL:
                return "left"
            if m < -STANCE_DIFF_LL:
                return "right"
            return None
    diff = g.Y[27, start : end + 1] - g.Y[28, start : end + 1]
    if not has_coverage(diff, 0, diff.size - 1):
        return None
    m = mean_of(diff) / ctx.leg_length_px
    if m > STANCE_DIFF_LL:
        return "left"
    if m < -STANCE_DIFF_LL:
        return "right"
    return None


# ---------------------------------------------------------------------------------------- jump landing


@dataclass
class JumpRep:
    flight_start: int
    ic_left: int | None
    ic_right: int | None
    ic: int | None
    """min(ic_left, ic_right), or the one that exists"""
    start: int
    end: int
    valid: bool
    invalid_reason: str | None = None


def segment_jump(ankle_yl: Series, ankle_yr: Series, leg_length_px: float) -> list[JumpRep]:
    """Floor F_s = 90th percentile of ankle Y_s. Airborne when both (F_s − Y_s)/LL > 0.06; a flight is an airborne run
    of ≥ 3 samples. IC_s = first sample after the flight start (before the next flight start) with
    (F_s − Y_s)/LL ≤ 0.03. start = max(0, flightStart − 9); end = min(IC + 60, nextFlightStart − 9, n − 1). Without IC
    the rep ends at min(nextFlightStart − 9, n − 1).

    Valid (v3) when both IC_s exist, the next flight (if any) starts after IC + 15 and IC + 15 ≤ n − 1: the whole
    landing window W = [IC, IC + 0.5 s] is recorded and on the ground. Otherwise 'no_contact', 'next_jump_too_soon'
    (jumped again within 0.5 s of landing) or 'too_short_after_contact' (the recording ended within 0.5 s of landing).
    """
    n = ankle_yl.size
    floor_l = percentile(ankle_yl, JUMP_FLOOR_PERCENTILE)
    floor_r = percentile(ankle_yr, JUMP_FLOOR_PERCENTILE)
    h_left = ((floor_l - ankle_yl) / leg_length_px).tolist()
    h_right = ((floor_r - ankle_yr) / leg_length_px).tolist()
    airborne = [a > JUMP_AIRBORNE_LL and b > JUMP_AIRBORNE_LL for a, b in zip(h_left, h_right, strict=True)]
    flights: list[int] = []
    k = 0
    while k < n:
        if airborne[k]:
            m = k
            while m + 1 < n and airborne[m + 1]:
                m += 1
            if m - k + 1 >= JUMP_FLIGHT_MIN_SAMPLES:
                flights.append(k)
            k = m + 1
        else:
            k += 1
    reps: list[JumpRep] = []
    for i, fs in enumerate(flights):
        nxt = flights[i + 1] if i + 1 < len(flights) else None
        search_end = nxt if nxt is not None else n

        def find(h: list[float], fs: int = fs, search_end: int = search_end) -> int | None:
            for j in range(fs + 1, search_end):
                if h[j] <= JUMP_CONTACT_LL:
                    return j
            return None

        ic_left = find(h_left)
        ic_right = find(h_right)
        if ic_left is not None and ic_right is not None:
            ic: int | None = min(ic_left, ic_right)
        else:
            ic = ic_left if ic_left is not None else ic_right
        start = max(0, fs - JUMP_PRE_FLIGHT)
        cap = min(nxt - JUMP_PRE_FLIGHT if nxt is not None else n - 1, n - 1)
        end = max(start, min(ic + JUMP_POST_IC, cap) if ic is not None else cap)
        reason: str | None = None
        if ic_left is None or ic_right is None or ic is None:
            reason = "no_contact"
        elif nxt is not None and nxt <= ic + JUMP_MIN_POST_IC:
            reason = "next_jump_too_soon"
        elif ic + JUMP_MIN_POST_IC > n - 1:
            reason = "too_short_after_contact"
        reps.append(JumpRep(fs, ic_left, ic_right, ic, start, end, reason is None, reason))
    return reps


# --------------------------------------------------------------------------------------------- running


def detect_strikes(ankle_y: Series, leg_length_px: float) -> list[int]:
    """Foot strikes = peaks of ankle Y (§6 running, §15 note 1).

    (1) Y_k equals the max over [k−4, k+4] (`maximum_filter1d(size=9, mode='nearest')`); (2) Y_k − min(Y[k−9 … k+9])
    ≥ 0.03 LL (`minimum_filter1d(size=19, mode='nearest')`); (3) greedy by height (ties: lower index first), dropping
    candidates closer than 8 samples to a kept peak. Windows ignore NaN samples; candidates must be finite and have
    their full ±4 window inside the data (4 ≤ k ≤ n − 5). (4) Each kept peak k moves back to the first sample of its
    contact plateau: the smallest j ≥ k − 8 with every Y[j … k] finite and ≥ Y_k − 0.02 LL. Returns sorted indices.
    """
    n = ankle_y.size
    mx = sliding_extreme(ankle_y, STRIKE_PEAK_HALF, "max")
    mn = sliding_extreme(ankle_y, STRIKE_PROMINENCE_HALF, "min")
    lo, hi = STRIKE_PEAK_HALF, n - STRIKE_PEAK_HALF
    candidates: list[int] = []
    if hi > lo:
        k = np.arange(lo, hi)
        y = ankle_y[lo:hi]
        with np.errstate(invalid="ignore"):
            ok = np.isfinite(y) & (y == mx[lo:hi]) & (y - mn[lo:hi] >= STRIKE_PROMINENCE_LL * leg_length_px)
        candidates = k[ok].tolist()
    values = ankle_y.tolist()
    candidates.sort(key=lambda c: (-values[c], c))
    kept: list[int] = []
    for c in candidates:
        if all(abs(c - q) >= STRIKE_MIN_SEPARATION for q in kept):
            kept.append(c)
    floor = STRIKE_CONTACT_LL * leg_length_px
    refined: list[int] = []
    for k in kept:
        j = k
        while j - 1 >= max(0, k - STRIKE_REFINE_MAX) and values[j - 1] >= values[k] - floor:
            j -= 1
        refined.append(j)
    return sorted(refined)


def running_direction(nose_x: Series, ear_x: Series) -> float:
    """Running direction: sign(median(nose.X − midEar.X)); 0 when unknown."""
    m = median_of(nose_x - ear_x)
    return float(np.sign(m)) if math.isfinite(m) else 0.0
