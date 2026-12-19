"""Per-type metrics and derived metrics (ANALYSIS_SPEC §7). Mirrors packages/core/src/analysis/metrics.ts.

Assessment value = median of the non-null per-rep values across valid reps. Unavailable metrics are `null` with a
reason; nothing is invented. Metric dicts use the core `MetricValue` shape (camelCase, absent keys omitted).
"""

from __future__ import annotations

import math
from collections.abc import Callable, Sequence
from dataclasses import dataclass
from typing import Any

import numpy as np

from app.analysis.constants import (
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
    SIDE_LANDMARKS,
    SIDES,
    STABILIZE_DELAY,
    STABILIZE_HOLD,
    STABILIZE_SPEED_TL,
    STRIDE_TIME_MAX_RATIO,
    STRIDE_TIME_MIN_RATIO,
    STRIKE_PEAK_HALF,
)
from app.analysis.preprocess import BodyScale, Grid
from app.analysis.segment import (
    JumpRep,
    SquatRep,
    StanceContext,
    depth_signal,
    detect_floor_flights,
    detect_strikes,
    running_direction,
    segment_jump,
    segment_squat,
    stance_side,
    world_stance_context,
)
from app.analysis.series import (
    MidPoints,
    knee_flexion,
    knee_in,
    mid_points,
    pelvic_drop,
    signed_forward_lean,
    trunk_lean,
)
from app.analysis.signal import (
    Series,
    gradient,
    has_coverage,
    js_hypot,
    mean_of,
    median_of,
    std_of,
    value_at,
    window_max,
    window_mean,
    window_min,
)
from app.analysis.view import view_allows

Metric = dict[str, Any]
PerRep = list[float | None]
Peak = tuple[float, int] | None
"""`(value, index)` from window_max, or None"""

_REASON_ORDER = ("not_applicable_for_view", "insufficient_reps", "insufficient_tracking", "not_detected")


def _cap(side: str) -> str:
    return "Left" if side == "left" else "Right"


@dataclass(frozen=True)
class MetricContext:
    type: str
    view: str
    """protocol (required) view"""
    detected: str
    grid: Grid
    scale: BodyScale
    has_world: bool


@dataclass(frozen=True)
class MetricsResult:
    metrics: list[Metric]
    reps: list[dict[str, Any]]
    valid_reps: int


# ------------------------------------------------------------------------------- MetricValue builders


def unavailable(metric_id: str, unit: str, reason: str, side: str | None = None) -> Metric:
    m: Metric = {"id": metric_id, "value": None, "unit": unit, "reason": reason}
    if side:
        m["side"] = side
    return m


def _from_per_rep(
    metric_id: str,
    unit: str,
    per_rep: Sequence[float | None],
    *,
    side: str | None = None,
    method: str | None = None,
    empty_reason: str | None = None,
) -> Metric:
    """Median of the non-null per-rep values; insufficient_reps when there are no reps."""
    if len(per_rep) == 0:
        return unavailable(metric_id, unit, "insufficient_reps", side)
    values = [v for v in per_rep if v is not None]
    m: Metric = {"id": metric_id, "value": None, "unit": unit, "perRep": list(per_rep)}
    if side:
        m["side"] = side
    if not values:
        m["reason"] = empty_reason or "insufficient_tracking"
        return m
    m["value"] = median_of(values)
    if method:
        m["method"] = method
    return m


def _single(metric_id: str, unit: str, value: float | None, reason: str = "insufficient_tracking") -> Metric:
    if value is None or not math.isfinite(value):
        return unavailable(metric_id, unit, reason)
    return {"id": metric_id, "value": float(value), "unit": unit}


def _find(ms: Sequence[Metric], metric_id: str, side: str | None = None) -> Metric | None:
    return next((m for m in ms if m["id"] == metric_id and m.get("side") == side), None)


def _input_reason(*inputs: Metric | None) -> str:
    """Reason to carry when a derived metric's inputs are unavailable (most specific first)."""
    reasons = {m.get("reason") for m in inputs if m is not None and m.get("reason")}
    return next((r for r in _REASON_ORDER if r in reasons), "insufficient_tracking")


def _value(peak: Peak) -> float | None:
    return peak[0] if peak is not None else None


# ------------------------------------------------------------------------------ shared per-rep helpers


@dataclass(frozen=True)
class _Series:
    mids: MidPoints
    lean: Series
    knee_in: dict[str, Series]
    medial_offset: dict[str, Series]
    flex: dict[str, Series] | None
    flex_method: str | None
    frontal: bool
    sagittal: bool


def _build_series(ctx: MetricContext) -> _Series:
    g = ctx.grid
    frontal = view_allows("frontal", ctx.view, ctx.detected)
    sagittal = view_allows("sagittal", ctx.view, ctx.detected)
    flex_method = "3d" if ctx.has_world else "2d" if sagittal else None
    mids = mid_points(g)
    angles = {s: knee_in(g, s) for s in SIDES}
    return _Series(
        mids=mids,
        lean=trunk_lean(mids),
        knee_in={s: angles[s][0] for s in SIDES},
        medial_offset={s: angles[s][1] for s in SIDES},
        flex={s: knee_flexion(g, s, flex_method) for s in SIDES} if flex_method else None,
        flex_method=flex_method,
        frontal=frontal,
        sagittal=sagittal,
    )


def _separation_at(g: Grid, k: int) -> float | None:
    """knee_ankle_separation_ratio at sample k: horizontal knee separation / horizontal ankle separation."""
    knees = abs(g.X[25, k] - g.X[26, k])
    ankles = abs(g.X[27, k] - g.X[28, k])
    if not math.isfinite(knees) or not math.isfinite(ankles) or ankles == 0:
        return None
    return float(knees / ankles)


def _weight_shift_at(g: Grid, m: MidPoints, k: int, hip_width: float) -> tuple[float, str | None] | None:
    """lateral_weight_shift at sample k (|midHip.X − midAnkle.X| / HW) with the direction toward the left or right
    hip."""
    dx = m.hip_x[k] - m.ankle_x[k]
    leftward = g.X[23, k] - g.X[24, k]
    if not math.isfinite(dx) or not math.isfinite(leftward):
        return None
    s = np.sign(dx * leftward)
    return float(abs(dx) / hip_width), "left" if s > 0 else "right" if s < 0 else None


def _majority_side(dirs: Sequence[str | None]) -> str | None:
    left = sum(1 for d in dirs if d == "left")
    right = sum(1 for d in dirs if d == "right")
    return "left" if left > right else "right" if right > left else None


def _offset_at(series: _Series, side: str, k: int) -> float | None:
    return value_at(series.medial_offset[side], k)


# -------------------------------------------------------------------------- squat and single-leg squat


def _squat_family(ctx: MetricContext, single_leg: bool) -> MetricsResult:
    g = ctx.grid
    ser = _build_series(ctx)
    leg_length = ctx.scale.leg_length_px
    # v3: periods with both feet off the floor neither set the standing level nor belong to a valid rep.
    flights = detect_floor_flights(g.Y[27], g.Y[28], leg_length)
    d = depth_signal(ser.mids.hip_y, leg_length, flights)
    raw = segment_squat(d, g.t, single_leg, flights)
    if single_leg:
        up, leg_m = world_stance_context(g, d) if ctx.has_world else (None, math.nan)
        sctx = StanceContext(g, leg_length, up, leg_m)
        for r in raw:
            if not r.valid:
                continue
            side = stance_side(sctx, r.start, r.end)
            if side:
                r.side = side
            else:
                r.valid = False
                r.invalid_reason = "stance_side_unclear"
    valid: list[SquatRep] = [r for r in raw if r.valid]
    position = {id(r): i for i, r in enumerate(valid)}

    # Per-rep values (squat: both sides; single-leg: stance side only).
    knee_in_peaks: list[dict[str, Peak]] = [
        {s: None if single_leg and r.side != s else window_max(ser.knee_in[s], r.start, r.end) for s in SIDES}
        for r in valid
    ]
    flex_peaks: list[dict[str, Peak]] = [
        {
            s: None if ser.flex is None or (single_leg and r.side != s) else window_max(ser.flex[s], r.start, r.end)
            for s in SIDES
        }
        for r in valid
    ]
    medial: list[dict[str, float | None]] = [
        {s: _offset_at(ser, s, peaks[s][1]) if peaks[s] else None for s in SIDES} for peaks in knee_in_peaks
    ]
    lean: PerRep = [_value(window_max(ser.lean, r.start, r.end)) for r in valid]
    depth: PerRep = [_value(window_max(d, r.start, r.end)) for r in valid]

    reps: list[dict[str, Any]] = []
    for index, r in enumerate(raw):
        seg: dict[str, Any] = {
            "index": index,
            "startT": float(g.t[r.start]),
            "endT": float(g.t[r.end]),
            "events": {"bottomT": float(g.t[r.bottom])},
            "valid": r.valid,
        }
        if r.side:
            seg["side"] = r.side
        if r.invalid_reason:
            seg["invalidReason"] = r.invalid_reason
        vi = position.get(id(r))
        if vi is not None:
            for s in SIDES:
                ki = knee_in_peaks[vi][s]
                if ki and ser.frontal:
                    seg["events"][f"peakKneeIn{_cap(s)}T"] = float(g.t[ki[1]])
                fx = flex_peaks[vi][s]
                if fx:
                    seg["events"][f"peakFlexion{_cap(s)}T"] = float(g.t[fx[1]])
        reps.append(seg)

    def on_side(s: str) -> list[int]:
        return [i for i, r in enumerate(valid) if not single_leg or r.side == s]

    def per_side(s: str, arr: list[dict[str, Peak]]) -> PerRep:
        return [_value(arr[i][s]) for i in on_side(s)]

    def per_side_num(s: str, arr: list[dict[str, float | None]]) -> PerRep:
        return [arr[i][s] for i in on_side(s)]

    metrics: list[Metric] = []
    for s in SIDES:
        metrics.append(
            _from_per_rep("knee_in_angle_peak", "deg", per_side(s, knee_in_peaks), side=s)
            if ser.frontal
            else unavailable("knee_in_angle_peak", "deg", "not_applicable_for_view", s)
        )
    for s in SIDES:
        metrics.append(
            _from_per_rep("knee_flexion_peak", "deg", per_side(s, flex_peaks), side=s, method=ser.flex_method)
            if ser.flex is not None
            else unavailable("knee_flexion_peak", "deg", "not_applicable_for_view", s)
        )
    if not single_leg:
        separation: PerRep = []
        for peaks in flex_peaks:
            fl, fr = peaks["left"], peaks["right"]
            separation.append(_separation_at(g, (fl[1] + fr[1]) // 2) if fl and fr else None)
        metrics.append(
            _from_per_rep("knee_ankle_separation_ratio", "ratio", separation)
            if ser.frontal and ser.flex is not None
            else unavailable("knee_ankle_separation_ratio", "ratio", "not_applicable_for_view")
        )
    for s in SIDES:
        metrics.append(
            _from_per_rep("knee_medial_offset", "ratio", per_side_num(s, medial), side=s)
            if ser.frontal
            else unavailable("knee_medial_offset", "ratio", "not_applicable_for_view", s)
        )
    metrics.append(
        _from_per_rep("trunk_lateral_lean_peak", "deg", lean)
        if ser.frontal
        else unavailable("trunk_lateral_lean_peak", "deg", "not_applicable_for_view")
    )
    if not single_leg:
        metrics.append(
            _from_per_rep("trunk_forward_lean_peak", "deg", lean)
            if ser.sagittal
            else unavailable("trunk_forward_lean_peak", "deg", "not_applicable_for_view")
        )
        shifts = [_weight_shift_at(g, ser.mids, r.bottom, ctx.scale.hip_width_px) for r in valid]
        if ser.frontal:
            ws = _from_per_rep("lateral_weight_shift", "hw", [x[0] if x else None for x in shifts])
            side = _majority_side([x[1] if x else None for x in shifts])
            if ws["value"] is not None and side:
                ws["side"] = side
            metrics.append(ws)
        else:
            metrics.append(unavailable("lateral_weight_shift", "hw", "not_applicable_for_view"))
    metrics.append(_from_per_rep("squat_depth", "ll", depth))
    if single_leg:
        drop = {s: pelvic_drop(g, s) for s in SIDES}
        for s in SIDES:
            per = [_value(window_max(drop[s], r.start, r.end)) for r in valid if r.side == s]
            metrics.append(
                _from_per_rep("pelvic_drop_peak", "deg", per, side=s)
                if ser.frontal
                else unavailable("pelvic_drop_peak", "deg", "not_applicable_for_view", s)
            )

    # Derived (§7)
    if not single_leg:
        metrics.append(_asymmetry(metrics, "knee_in_angle_peak", "knee_in_angle_asymmetry", True))
    metrics.append(_asymmetry(metrics, "knee_flexion_peak", "knee_flexion_asymmetry", not single_leg))
    if not single_leg:
        n = len(valid)
        metrics.append(_consistency(metrics, n, ["squat_depth"]))
        metrics.append(_drift_knee_in(metrics, n, DRIFT_MIN_REPS_SQUAT))
        depth_metric = _find(metrics, "squat_depth")
        metrics.append(_drift_of(depth_metric, "form_drift_depth", "ll", n, DRIFT_MIN_REPS_SQUAT, "first_minus_last"))
        trunk_metric = _find(metrics, "trunk_forward_lean_peak" if ser.sagittal else "trunk_lateral_lean_peak")
        metrics.append(_drift_of(trunk_metric, "form_drift_trunk", "deg", n, DRIFT_MIN_REPS_SQUAT, "last_minus_first"))
    else:
        # Per leg (§7, §15 note 10): each stance side's valid reps in time order.
        def on_leg(s: str, arr: PerRep) -> PerRep:
            return [arr[i] for i, r in enumerate(valid) if r.side == s]

        for s in SIDES:
            flex_metric = _find(metrics, "knee_flexion_peak", s)
            flex_on_leg = (flex_metric or {}).get("perRep") or []
            reps_on_leg = sum(1 for r in valid if r.side == s)
            metrics.append(_consistency_of([flex_on_leg, on_leg(s, depth)], reps_on_leg, s))
        for s in SIDES:
            knee_on_leg = per_side(s, knee_in_peaks)
            metrics.append(_leg_drift("form_drift_knee_in", "deg", knee_on_leg, "last_minus_first", s, ser.frontal))
        for s in SIDES:
            metrics.append(_leg_drift("form_drift_depth", "ll", on_leg(s, depth), "first_minus_last", s, True))
        for s in SIDES:
            metrics.append(_leg_drift("form_drift_trunk", "deg", on_leg(s, lean), "last_minus_first", s, ser.frontal))
    return MetricsResult(metrics, reps, len(valid))


# ---------------------------------------------------------------------------------------- jump landing


@dataclass(frozen=True)
class _Landing:
    knee_in: dict[str, Peak]
    peak: dict[str, Peak]
    at_ic: dict[str, float | None]
    excursion: dict[str, float | None]
    time_to_peak: dict[str, float | None]
    peak_k: int | None
    separation: float | None
    medial: dict[str, float | None]
    lean: float | None
    shift: tuple[float, str | None] | None
    deceleration: float | None
    stabilize: tuple[float | None, str | None, int | None]
    """(value, reason, index)"""
    contact: float


def _jump_metrics(ctx: MetricContext) -> MetricsResult:
    g = ctx.grid
    ser = _build_series(ctx)
    leg_length = ctx.scale.leg_length_px
    torso = ctx.scale.torso_length_px
    raw = segment_jump(g.Y[27], g.Y[28], leg_length)
    valid = [r for r in raw if r.valid]
    position = {id(r): i for i, r in enumerate(valid)}
    last = g.n - 1
    deceleration_series = -gradient(gradient(ser.mids.hip_y, GRID_DT_S), GRID_DT_S)
    speed = js_hypot(gradient(ser.mids.hip_x, GRID_DT_S), gradient(ser.mids.hip_y, GRID_DT_S)) / torso
    with np.errstate(invalid="ignore"):
        slow = speed < STABILIZE_SPEED_TL

    def landing(r: JumpRep) -> _Landing:
        # A valid landing has both initial contacts (segment_jump marks the others 'no_contact').
        ic_left, ic_right = int(r.ic_left or 0), int(r.ic_right or 0)
        ic = min(ic_left, ic_right)
        ic_side = {"left": ic_left, "right": ic_right}
        knee_peaks = {s: window_max(ser.knee_in[s], ic, min(ic + JUMP_LANDING_WINDOW, last)) for s in SIDES}
        peak: dict[str, Peak] = {s: None for s in SIDES}
        at_ic: dict[str, float | None] = {s: None for s in SIDES}
        excursion: dict[str, float | None] = {s: None for s in SIDES}
        time_to_peak: dict[str, float | None] = {s: None for s in SIDES}
        if ser.flex is not None:
            for s in SIDES:
                p = window_max(ser.flex[s], ic, min(ic + JUMP_PEAK_FLEX_WINDOW, last))
                at = value_at(ser.flex[s], ic_side[s])
                peak[s], at_ic[s] = p, at
                excursion[s] = p[0] - at if p is not None and at is not None else None
                time_to_peak[s] = (p[1] - ic_side[s]) * GRID_DT_S if p is not None else None
        left_peak, right_peak = peak["left"], peak["right"]
        peak_k = (left_peak[1] + right_peak[1]) // 2 if left_peak and right_peak else None
        decel = window_max(deceleration_series, ic, ic + JUMP_DECEL_WINDOW)
        stabilize: tuple[float | None, str | None, int | None] = (None, "insufficient_tracking", None)
        if has_coverage(speed, ic, r.end):
            stabilize = (None, "not_detected", None)
            k = ic + STABILIZE_DELAY
            while k + STABILIZE_HOLD <= r.end:
                if bool(slow[k : k + STABILIZE_HOLD + 1].all()):
                    stabilize = ((k - ic) * GRID_DT_S, None, k)
                    break
                k += 1
        return _Landing(
            knee_in=knee_peaks,
            peak=peak,
            at_ic=at_ic,
            excursion=excursion,
            time_to_peak=time_to_peak,
            peak_k=peak_k,
            separation=_separation_at(g, peak_k) if peak_k is not None else None,
            medial={s: _offset_at(ser, s, kp[1]) if (kp := knee_peaks[s]) else None for s in SIDES},
            lean=_value(window_max(ser.lean, r.start, r.end)),
            shift=_weight_shift_at(g, ser.mids, peak_k, ctx.scale.hip_width_px) if peak_k is not None else None,
            deceleration=decel[0] / torso if decel else None,
            stabilize=stabilize,
            contact=abs(ic_left - ic_right) * GRID_DT_S,
        )

    landings = [landing(r) for r in valid]

    reps: list[dict[str, Any]] = []
    for index, r in enumerate(raw):
        seg: dict[str, Any] = {
            "index": index,
            "startT": float(g.t[r.start]),
            "endT": float(g.t[r.end]),
            "events": {"flightStartT": float(g.t[r.flight_start])},
            "valid": r.valid,
        }
        if r.invalid_reason:
            seg["invalidReason"] = r.invalid_reason
        events = seg["events"]
        if r.ic is not None:
            events["initialContactT"] = float(g.t[r.ic])
        if r.ic_left is not None:
            events["initialContactLeftT"] = float(g.t[r.ic_left])
        if r.ic_right is not None:
            events["initialContactRightT"] = float(g.t[r.ic_right])
        vi = position.get(id(r))
        if vi is not None:
            c = landings[vi]
            for s in SIDES:
                flex_peak, knee_peak = c.peak[s], c.knee_in[s]
                if flex_peak:
                    events[f"peakFlexion{_cap(s)}T"] = float(g.t[flex_peak[1]])
                if knee_peak and ser.frontal:
                    events[f"peakKneeIn{_cap(s)}T"] = float(g.t[knee_peak[1]])
            if c.peak_k is not None:
                events["peakFlexionT"] = float(g.t[c.peak_k])
            if c.stabilize[2] is not None:
                events["stabilizedT"] = float(g.t[c.stabilize[2]])
        reps.append(seg)

    metrics: list[Metric] = []

    def flex_or_na(metric_id: str, unit: str, s: str, per: PerRep) -> Metric:
        if ser.flex is None:
            return unavailable(metric_id, unit, "not_applicable_for_view", s)
        return _from_per_rep(metric_id, unit, per, side=s, method=ser.flex_method)

    for s in SIDES:
        metrics.append(
            _from_per_rep("knee_in_angle_peak", "deg", [_value(c.knee_in[s]) for c in landings], side=s)
            if ser.frontal
            else unavailable("knee_in_angle_peak", "deg", "not_applicable_for_view", s)
        )
    for s in SIDES:
        metrics.append(flex_or_na("knee_flexion_peak", "deg", s, [_value(c.peak[s]) for c in landings]))
    for s in SIDES:
        metrics.append(flex_or_na("knee_flexion_initial_contact", "deg", s, [c.at_ic[s] for c in landings]))
    for s in SIDES:
        metrics.append(flex_or_na("knee_flexion_excursion", "deg", s, [c.excursion[s] for c in landings]))
    for s in SIDES:
        metrics.append(flex_or_na("time_to_peak_flexion", "s", s, [c.time_to_peak[s] for c in landings]))
    metrics.append(
        _from_per_rep("knee_ankle_separation_ratio", "ratio", [c.separation for c in landings])
        if ser.frontal and ser.flex is not None
        else unavailable("knee_ankle_separation_ratio", "ratio", "not_applicable_for_view")
    )
    for s in SIDES:
        metrics.append(
            _from_per_rep("knee_medial_offset", "ratio", [c.medial[s] for c in landings], side=s)
            if ser.frontal
            else unavailable("knee_medial_offset", "ratio", "not_applicable_for_view", s)
        )
    metrics.append(
        _from_per_rep("trunk_lateral_lean_peak", "deg", [c.lean for c in landings])
        if ser.frontal
        else unavailable("trunk_lateral_lean_peak", "deg", "not_applicable_for_view")
    )
    if ser.frontal and ser.flex is not None:
        ws = _from_per_rep("lateral_weight_shift", "hw", [c.shift[0] if c.shift else None for c in landings])
        side = _majority_side([c.shift[1] if c.shift else None for c in landings])
        if ws["value"] is not None and side:
            ws["side"] = side
        metrics.append(ws)
    else:
        metrics.append(unavailable("lateral_weight_shift", "hw", "not_applicable_for_view"))
    metrics.append(_from_per_rep("landing_deceleration", "tl_per_s2", [c.deceleration for c in landings]))
    stabilize_reason = (
        "not_detected" if any(c.stabilize[1] == "not_detected" for c in landings) else "insufficient_tracking"
    )
    metrics.append(
        _from_per_rep("time_to_stabilize", "s", [c.stabilize[0] for c in landings], empty_reason=stabilize_reason)
    )
    metrics.append(_from_per_rep("landing_contact_asymmetry", "s", [c.contact for c in landings]))

    metrics.append(_asymmetry(metrics, "knee_in_angle_peak", "knee_in_angle_asymmetry", True))
    metrics.append(_asymmetry(metrics, "knee_flexion_peak", "knee_flexion_asymmetry", True))
    n = len(valid)
    metrics.append(_consistency(metrics, n, ["knee_flexion_excursion"]))
    metrics.append(_drift_knee_in(metrics, n, DRIFT_MIN_REPS_JUMP))
    trunk_metric = _find(metrics, "trunk_lateral_lean_peak")
    metrics.append(_drift_of(trunk_metric, "form_drift_trunk", "deg", n, DRIFT_MIN_REPS_JUMP, "last_minus_first"))
    return MetricsResult(metrics, reps, len(valid))


# --------------------------------------------------------------------------------------------- running


def stride_series(
    spans: Sequence[tuple[int, int]], ankle_y: Series, flex: Series | None, flex_peak: Sequence[float | None]
) -> tuple[PerRep, PerRep]:
    """Inputs of running stride consistency for one foot (§7, §15 note 8), per stride [k0, k1] (two consecutive
    strikes of that foot): its knee_flexion_peak (aligned with `spans`) and its time in seconds.

    A stride counts only when it was tracked throughout, including each strike's ±4-sample detection window: the
    foot's ankle Y and (when available) knee flexion are finite on every sample. Its time also needs 0.5–1.5 × the
    median stride of that foot (a missed or extra strike otherwise), checked on whole sample counts.
    """
    med = median_of([k1 - k0 for k0, k1 in spans])
    tracked_ok = np.isfinite(ankle_y)
    if flex is not None:
        tracked_ok = tracked_ok & np.isfinite(flex)
    flex_out: PerRep = []
    time_out: PerRep = []
    for i, (k0, k1) in enumerate(spans):
        lo = max(0, k0 - STRIKE_PEAK_HALF)
        hi = min(ankle_y.size - 1, k1 + STRIKE_PEAK_HALF)
        tracked = bool(tracked_ok[lo : hi + 1].all())
        d = k1 - k0
        flex_out.append((flex_peak[i] if i < len(flex_peak) else None) if tracked else None)
        in_range = STRIDE_TIME_MIN_RATIO * med <= d <= STRIDE_TIME_MAX_RATIO * med
        time_out.append(d / ANALYSIS_FPS if tracked and in_range else None)
    return flex_out, time_out


def _running_metrics(ctx: MetricContext) -> MetricsResult:
    g = ctx.grid
    ser = _build_series(ctx)
    leg_length = ctx.scale.leg_length_px
    strikes = {s: detect_strikes(g.Y[SIDE_LANDMARKS[s]["ankle"]], leg_length) for s in SIDES}
    ok = len(strikes["left"]) >= MIN_STRIKES_PER_SIDE and len(strikes["right"]) >= MIN_STRIKES_PER_SIDE
    merged = sorted(
        [(k, "left") for k in strikes["left"]] + [(k, "right") for k in strikes["right"]],
        key=lambda item: (item[0], 0 if item[1] == "left" else 1),
    )
    reps: list[dict[str, Any]] = []
    for i, (k, side) in enumerate(merged):
        t = float(g.t[k])
        seg: dict[str, Any] = {"index": i, "startT": t, "endT": t, "events": {"strikeT": t}, "side": side, "valid": ok}
        if not ok:
            seg["invalidReason"] = "too_few_strikes"
        reps.append(seg)
    direction = running_direction(g.X[0], ser.mids.ear_x)
    metrics: list[Metric] = []

    def none(metric_id: str, unit: str, side: str | None = None, view: str | None = None) -> Metric:
        blocked = view is not None and not view_allows(view, ctx.view, ctx.detected)
        return unavailable(metric_id, unit, "not_applicable_for_view" if blocked else "insufficient_reps", side)

    if not ok:
        for s in SIDES:
            metrics.append(
                none("knee_flexion_peak", "deg", s)
                if ser.flex is not None
                else unavailable("knee_flexion_peak", "deg", "not_applicable_for_view", s)
            )
        metrics.append(none("trunk_forward_lean_mean", "deg", None, "sagittal"))
        metrics.append(none("cadence", "spm"))
        metrics.append(none("vertical_oscillation", "ll"))
        for s in SIDES:
            metrics.append(none("overstride", "ll", s, "sagittal"))
        for s in SIDES:
            metrics.append(
                none("knee_flexion_at_strike", "deg", s)
                if ser.flex is not None
                else unavailable("knee_flexion_at_strike", "deg", "not_applicable_for_view", s)
            )
        metrics.append(none("step_time_asymmetry", "percent"))
        metrics.append(_asymmetry(metrics, "knee_flexion_peak", "knee_flexion_asymmetry", False))
        metrics.append(none("movement_consistency", "percent"))
        metrics.append(none("form_drift_overstride", "ll", None, "sagittal"))
        return MetricsResult(metrics, reps, 0)

    def strides(s: str) -> list[tuple[int, int]]:
        ks = strikes[s]
        return [(ks[i], ks[i + 1]) for i in range(len(ks) - 1)]

    for s in SIDES:
        if ser.flex is not None:
            per = [_value(window_max(ser.flex[s], a, b)) for a, b in strides(s)]
            metrics.append(_from_per_rep("knee_flexion_peak", "deg", per, side=s, method=ser.flex_method))
        else:
            metrics.append(unavailable("knee_flexion_peak", "deg", "not_applicable_for_view", s))
    if not ser.sagittal:
        metrics.append(unavailable("trunk_forward_lean_mean", "deg", "not_applicable_for_view"))
    elif direction == 0:
        metrics.append(unavailable("trunk_forward_lean_mean", "deg", "not_detected"))
    else:
        mean_lean = window_mean(signed_forward_lean(ser.mids, direction), 0, g.n - 1)
        metrics.append(_single("trunk_forward_lean_mean", "deg", mean_lean))

    first, last_k = merged[0][0], merged[-1][0]
    cadence = (60 * (len(merged) - 1)) / ((last_k - first) * GRID_DT_S) if last_k > first else None
    metrics.append(_single("cadence", "spm", cadence))

    all_strides = sorted([span for s in SIDES for span in strides(s)], key=lambda span: span[0])
    oscillation: PerRep = []
    for a, b in all_strides:
        high = window_max(ser.mids.hip_y, a, b)
        low = window_min(ser.mids.hip_y, a, b)
        oscillation.append((high[0] - low) / leg_length if high is not None and low is not None else None)
    metrics.append(_from_per_rep("vertical_oscillation", "ll", oscillation))

    def over_at(s: str, k: int) -> float | None:
        v = direction * (g.X[SIDE_LANDMARKS[s]["ankle"], k] - ser.mids.hip_x[k])
        return float(max(0.0, v) / leg_length) if math.isfinite(v) else None

    for s in SIDES:
        if not ser.sagittal:
            metrics.append(unavailable("overstride", "ll", "not_applicable_for_view", s))
        elif direction == 0:
            metrics.append(unavailable("overstride", "ll", "not_detected", s))
        else:
            metrics.append(_from_per_rep("overstride", "ll", [over_at(s, k) for k in strikes[s]], side=s))
    for s in SIDES:
        if ser.flex is not None:
            per = [value_at(ser.flex[s], k) for k in strikes[s]]
            metrics.append(_from_per_rep("knee_flexion_at_strike", "deg", per, side=s, method=ser.flex_method))
        else:
            metrics.append(unavailable("knee_flexion_at_strike", "deg", "not_applicable_for_view", s))
    left_right: list[float] = []
    right_left: list[float] = []
    for (ka, sa), (kb, sb) in zip(merged[:-1], merged[1:], strict=True):
        if sa == "left" and sb == "right":
            left_right.append((kb - ka) * GRID_DT_S)
        elif sa == "right" and sb == "left":
            right_left.append((kb - ka) * GRID_DT_S)
    a, b = mean_of(left_right), mean_of(right_left)
    asymmetry = (100 * abs(a - b)) / ((a + b) / 2) if math.isfinite(a) and math.isfinite(b) and a + b > 0 else None
    metrics.append(_single("step_time_asymmetry", "percent", asymmetry))
    metrics.append(_asymmetry(metrics, "knee_flexion_peak", "knee_flexion_asymmetry", False))

    # Stride consistency (§7, §15 note 8)
    def stride_of(s: str) -> tuple[PerRep, PerRep]:
        flex_metric = _find(metrics, "knee_flexion_peak", s)
        flex_peak = (flex_metric or {}).get("perRep") or []
        ankle = g.Y[SIDE_LANDMARKS[s]["ankle"]]
        return stride_series(strides(s), ankle, ser.flex[s] if ser.flex is not None else None, flex_peak)

    left_flex, left_time = stride_of("left")
    right_flex, right_time = stride_of("right")
    metrics.append(_consistency_of([left_flex, right_flex, left_time, right_time], len(merged)))

    if not ser.sagittal:
        metrics.append(unavailable("form_drift_overstride", "ll", "not_applicable_for_view"))
    elif direction == 0:
        metrics.append(unavailable("form_drift_overstride", "ll", "not_detected"))
    else:
        per = [over_at(side, k) for k, side in merged]
        q = len(per) // 4

        def block(arr: PerRep) -> float:
            values = [v for v in arr if v is not None]
            return mean_of(values) if len(values) / len(arr) >= MIN_FINITE_RATIO else math.nan

        v = block(per[len(per) - q :]) - block(per[:q]) if q > 0 else math.nan
        metrics.append(_single("form_drift_overstride", "ll", v if math.isfinite(v) else None))
    return MetricsResult(metrics, reps, len(merged))


# ------------------------------------------------------------------------------------- derived metrics


def _asymmetry(ms: list[Metric], base: str, metric_id: str, aligned: bool) -> Metric:
    """|L − R| of a per-side metric; per-rep |L_i − R_i| when the per-rep arrays are aligned (bilateral types)."""
    left = _find(ms, base, "left")
    right = _find(ms, base, "right")
    if left is None or right is None or left["value"] is None or right["value"] is None:
        return unavailable(metric_id, "deg", _input_reason(left, right))
    m: Metric = {"id": metric_id, "value": abs(left["value"] - right["value"]), "unit": "deg"}
    lp, rp = left.get("perRep"), right.get("perRep")
    if aligned and lp is not None and rp is not None and len(lp) == len(rp):
        m["perRep"] = [abs(x - y) if x is not None and y is not None else None for x, y in zip(lp, rp, strict=True)]
    if left.get("method"):
        m["method"] = left["method"]
    return m


def _consistency_of(series: Sequence[Sequence[float | None]], reps: int, side: str | None = None) -> Metric:
    """movement_consistency from per-rep series (§7): 100 · (1 − min(1, meanCV / 0.25)), meanCV = mean of std/|mean|
    over the series with ≥ 3 values and a non-zero mean. `reps` is the count the minimum applies to."""
    if reps < CONSISTENCY_MIN_REPS:
        return unavailable("movement_consistency", "percent", "insufficient_reps", side)
    cvs: list[float] = []
    for per in series:
        values = [v for v in per if v is not None]
        if len(values) < CONSISTENCY_MIN_REPS:
            continue
        mu = mean_of(values)
        if not abs(mu) > 0:
            continue
        cvs.append(std_of(values) / abs(mu))
    if not cvs:
        return unavailable("movement_consistency", "percent", "insufficient_tracking", side)
    m: Metric = {
        "id": "movement_consistency",
        "value": 100 * (1 - min(1.0, mean_of(cvs) / CONSISTENCY_CV_FULL)),
        "unit": "percent",
    }
    if side:
        m["side"] = side
    return m


def _consistency(ms: list[Metric], valid_reps: int, extra: Sequence[str]) -> Metric:
    """movement_consistency over knee_flexion_peak L/R and the type's metrics (both sides of a per-side metric)."""
    series: list[Metric | None] = [_find(ms, "knee_flexion_peak", "left"), _find(ms, "knee_flexion_peak", "right")]
    for metric_id in extra:
        sided = [m for m in ms if m["id"] == metric_id and m.get("side")]
        if sided:
            series.extend(sided)
        else:
            series.append(_find(ms, metric_id))
    return _consistency_of([(m or {}).get("perRep") or [] for m in series], valid_reps)


def _block_means(per: Sequence[float | None], size: int) -> tuple[float, float] | None:
    """Means of the first and the last `size` per-rep values (non-null values only); None when a block has none."""
    if size < 1 or len(per) < size:
        return None

    def mean(arr: Sequence[float | None]) -> float:
        return mean_of([v for v in arr if v is not None])

    first = mean(per[:size])
    last = mean(per[len(per) - size :])
    return (first, last) if math.isfinite(first) and math.isfinite(last) else None


def _drift_from(
    metric_id: str, unit: str, per: Sequence[float | None], size: int, mode: str, side: str | None = None
) -> Metric:
    """A form_drift value from blocks of `size` reps; insufficient_tracking when a block has no value."""
    blocks = _block_means(per, size)
    if blocks is None:
        return unavailable(metric_id, unit, "insufficient_tracking", side)
    first, last = blocks
    m: Metric = {"id": metric_id, "value": first - last if mode == "first_minus_last" else last - first, "unit": unit}
    if side:
        m["side"] = side
    return m


def _drift_thirds(metric_id: str, unit: str, per: Sequence[float | None], mode: str) -> Metric:
    """First and last third of the reps (floor(n / 3) reps each)."""
    return _drift_from(metric_id, unit, per, len(per) // 3, mode)


def _drift_knee_in(ms: list[Metric], valid_reps: int, min_reps: int) -> Metric:
    """form_drift_knee_in: per-rep max(L, R) knee-in, last third minus first third."""
    left = _find(ms, "knee_in_angle_peak", "left")
    right = _find(ms, "knee_in_angle_peak", "right")
    if left is not None and left.get("reason") == "not_applicable_for_view":
        return unavailable("form_drift_knee_in", "deg", "not_applicable_for_view")
    if valid_reps < min_reps:
        return unavailable("form_drift_knee_in", "deg", "insufficient_reps")
    left_per = (left or {}).get("perRep") or []
    right_per = (right or {}).get("perRep") or []
    per: PerRep = []
    for i, x in enumerate(left_per):
        y = right_per[i] if i < len(right_per) else None
        per.append(y if x is None else x if y is None else max(x, y))
    return _drift_thirds("form_drift_knee_in", "deg", per, "last_minus_first")


def _drift_of(base: Metric | None, metric_id: str, unit: str, valid_reps: int, min_reps: int, mode: str) -> Metric:
    if base is not None and base.get("reason") == "not_applicable_for_view":
        return unavailable(metric_id, unit, "not_applicable_for_view")
    if valid_reps < min_reps:
        return unavailable(metric_id, unit, "insufficient_reps")
    return _drift_thirds(metric_id, unit, (base or {}).get("perRep") or [], mode)


def _leg_drift(metric_id: str, unit: str, per: Sequence[float | None], mode: str, side: str, view_ok: bool) -> Metric:
    """Single-leg squat drift for one leg (§7, §15 note 10): that leg's per-rep values in time order, blocks of
    max(2, floor(n / 3)) reps, at least 4 valid reps on the leg."""
    if not view_ok:
        return unavailable(metric_id, unit, "not_applicable_for_view", side)
    if len(per) < DRIFT_MIN_REPS_SINGLE_LEG:
        return unavailable(metric_id, unit, "insufficient_reps", side)
    return _drift_from(metric_id, unit, per, max(DRIFT_BLOCK_MIN_SINGLE_LEG, len(per) // 3), mode, side)


# ---------------------------------------------------------------------------------------- entry points

METRIC_LAYOUT: dict[str, tuple[tuple[str, str, bool], ...]] = {
    "squat": (
        ("knee_in_angle_peak", "deg", True), ("knee_flexion_peak", "deg", True),
        ("knee_ankle_separation_ratio", "ratio", False), ("knee_medial_offset", "ratio", True),
        ("trunk_lateral_lean_peak", "deg", False), ("trunk_forward_lean_peak", "deg", False),
        ("lateral_weight_shift", "hw", False), ("squat_depth", "ll", False), ("knee_in_angle_asymmetry", "deg", False),
        ("knee_flexion_asymmetry", "deg", False), ("movement_consistency", "percent", False),
        ("form_drift_knee_in", "deg", False), ("form_drift_depth", "ll", False), ("form_drift_trunk", "deg", False),
    ),
    "jump_landing": (
        ("knee_in_angle_peak", "deg", True), ("knee_flexion_peak", "deg", True),
        ("knee_flexion_initial_contact", "deg", True), ("knee_flexion_excursion", "deg", True),
        ("time_to_peak_flexion", "s", True), ("knee_ankle_separation_ratio", "ratio", False),
        ("knee_medial_offset", "ratio", True), ("trunk_lateral_lean_peak", "deg", False),
        ("lateral_weight_shift", "hw", False), ("landing_deceleration", "tl_per_s2", False),
        ("time_to_stabilize", "s", False), ("landing_contact_asymmetry", "s", False),
        ("knee_in_angle_asymmetry", "deg", False), ("knee_flexion_asymmetry", "deg", False),
        ("movement_consistency", "percent", False), ("form_drift_knee_in", "deg", False),
        ("form_drift_trunk", "deg", False),
    ),
    "single_leg_squat": (
        ("knee_in_angle_peak", "deg", True), ("knee_flexion_peak", "deg", True), ("knee_medial_offset", "ratio", True),
        ("trunk_lateral_lean_peak", "deg", False), ("squat_depth", "ll", False), ("pelvic_drop_peak", "deg", True),
        ("knee_flexion_asymmetry", "deg", False), ("movement_consistency", "percent", True),
        ("form_drift_knee_in", "deg", True), ("form_drift_depth", "ll", True), ("form_drift_trunk", "deg", True),
    ),
    "running": (
        ("knee_flexion_peak", "deg", True), ("trunk_forward_lean_mean", "deg", False), ("cadence", "spm", False),
        ("vertical_oscillation", "ll", False), ("overstride", "ll", True), ("knee_flexion_at_strike", "deg", True),
        ("step_time_asymmetry", "percent", False), ("knee_flexion_asymmetry", "deg", False),
        ("movement_consistency", "percent", False), ("form_drift_overstride", "ll", False),
    ),
}  # fmt: skip
"""Metric ids (unit, per side) produced for each type, in output order (`METRIC_LAYOUT` in metrics.ts)."""


def null_metrics(assessment_type: str, reason: str) -> list[Metric]:
    """Every metric of a type as null with one reason (analysis could not run)."""
    out: list[Metric] = []
    for metric_id, unit, sided in METRIC_LAYOUT.get(assessment_type, ()):
        if sided:
            out.extend(unavailable(metric_id, unit, reason, s) for s in SIDES)
        else:
            out.append(unavailable(metric_id, unit, reason))
    return out


_COMPUTE: dict[str, Callable[[MetricContext], MetricsResult]] = {
    "squat": lambda ctx: _squat_family(ctx, False),
    "single_leg_squat": lambda ctx: _squat_family(ctx, True),
    "jump_landing": _jump_metrics,
    "running": _running_metrics,
}


def compute_metrics(ctx: MetricContext) -> MetricsResult:
    """Segment the session and compute all metrics of its type."""
    compute = _COMPUTE.get(ctx.type)
    return compute(ctx) if compute else MetricsResult([], [], 0)
