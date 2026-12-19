"""Compact skeleton replay (raw keypoints, never video): ≤ 30 fps, ≤ 900 frames, key frames from rep events.
Mirrors packages/core/src/analysis/replay.ts.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

import numpy as np

from app.analysis.constants import LANDMARK_COUNT
from app.analysis.session import frames_from_submission

REPLAY_MAX_FPS = 30
REPLAY_MAX_FRAMES = 900
MAX_KEYFRAMES = 24


def _js_round(values: np.ndarray) -> np.ndarray:
    """JavaScript `Math.round`: the nearest integer, halves toward +∞ (Python's round() goes to even)."""
    floor = np.floor(values)
    return floor + (values - floor >= 0.5)


def _rounded(values: np.ndarray, factor: float) -> np.ndarray:
    """`Math.round(v · factor) / factor` for finite values, 0 otherwise (never −0)."""
    finite = np.isfinite(values)
    with np.errstate(invalid="ignore", over="ignore"):
        out = _js_round(values * factor) / factor
    return np.where(finite, out, 0.0) + 0.0


def _pick_frames(times: Sequence[float], interval_ms: float) -> list[int]:
    """Frame indices on a uniform slot grid (one frame per slot, the first at or after slot − Δ/2)."""
    kept: list[int] = []
    if not times:
        return kept
    slot = times[0]
    for i, t in enumerate(times):
        if t < slot - interval_ms / 2:
            continue
        kept.append(i)
        slot += interval_ms
        while slot - interval_ms / 2 <= t:
            slot += interval_ms
    return kept


def _peak_rep_index(metric: Mapping[str, Any] | None) -> int | None:
    """Index of the highest per-rep value (first on ties), or None."""
    per_rep = metric.get("perRep") if metric else None
    if not isinstance(per_rep, list):
        return None
    best = -math.inf
    index: int | None = None
    for i, v in enumerate(per_rep):
        if v is not None and v > best:
            best = v
            index = i
    return index


def _events(rep: Mapping[str, Any]) -> Mapping[str, Any]:
    events = rep.get("events")
    return events if isinstance(events, Mapping) else {}


def _key(t: Any, label: str, kind: str, side: Any = None) -> dict[str, Any]:
    frame: dict[str, Any] = {"t": t, "label": label, "kind": kind}
    if side:
        frame["side"] = side
    return frame


_LANDING_EVENTS = (
    ("initialContactT", "initial contact", "initial_contact"),
    ("peakFlexionT", "deepest knee bend", "peak_flexion"),
    ("stabilizedT", "settled", "stabilized"),
)


def _key_frames_for(features: Mapping[str, Any]) -> list[dict[str, Any]]:
    out: list[dict[str, Any]] = []
    valid = [r for r in features.get("reps") or [] if isinstance(r, Mapping) and r.get("valid")]
    assessment_type = features.get("assessmentType")
    if assessment_type == "running":
        for side in ("left", "right"):
            strikes = [r for r in valid if r.get("side") == side and _events(r).get("strikeT") is not None]
            mid = len(strikes) // 2
            for r in strikes[max(0, mid - 1) : mid + 1]:
                out.append(_key(_events(r)["strikeT"], f"Foot strike ({side})", "foot_strike", side))
    else:
        for i, r in enumerate(valid):
            n = i + 1
            e = _events(r)
            if assessment_type == "jump_landing":
                for event, label, kind in _LANDING_EVENTS:
                    if e.get(event) is not None:
                        out.append(_key(e[event], f"Landing {n}: {label}", kind))
            elif e.get("bottomT") is not None:
                out.append(_key(e["bottomT"], f"Rep {n}: bottom", "bottom", r.get("side")))
        # Peak knee-in: the rep with the highest per-rep value for each side.
        metrics = [m for m in features.get("metrics") or [] if isinstance(m, Mapping)]
        for side in ("left", "right"):
            metric = next((m for m in metrics if m.get("id") == "knee_in_angle_peak" and m.get("side") == side), None)
            pi = _peak_rep_index(metric)
            if pi is None:
                continue
            reps = [r for r in valid if r.get("side") == side] if assessment_type == "single_leg_squat" else valid
            if pi >= len(reps):
                continue
            t = _events(reps[pi]).get("peakKneeInLeftT" if side == "left" else "peakKneeInRightT")
            if t is not None:
                out.append(_key(t, f"Peak knee-in ({side} knee)", "peak_knee_in", side))
    out.sort(key=lambda k: k["t"])
    if len(out) <= MAX_KEYFRAMES:
        return out
    # Keep the peak knee-in markers, then evenly thin the rest.
    priority = [k for k in out if k["kind"] == "peak_knee_in"]
    rest = [k for k in out if k["kind"] != "peak_knee_in"]
    room = MAX_KEYFRAMES - len(priority)
    step = len(rest) / room
    thinned = [rest[math.floor(i * step)] for i in range(room)]
    return sorted(priority + thinned, key=lambda k: k["t"])


def build_replay(submission: dict, features: dict) -> dict:
    """Downsampled raw keypoints + key frames from an `AssessmentSubmission` wire dict and its `FeatureSet`.

    Returns a `ReplayData` dict (never video): at most 30 fps and 900 frames, coordinates rounded to 4 decimals and
    visibility to 2, `null` for frames without a pose, key frames from the analysed reps and events.
    """
    frames = frames_from_submission(submission)
    times = frames.t.tolist()
    duration = times[-1] - times[0] if len(times) > 1 else 0
    interval = max(1000 / REPLAY_MAX_FPS, duration / (REPLAY_MAX_FRAMES - 1))
    picked = _pick_frames(times, interval)[:REPLAY_MAX_FRAMES]
    landmarks: list[list[float] | None] = []
    if picked:
        rows = np.asarray(picked)
        image = frames.image[rows].reshape(len(picked), LANDMARK_COUNT * 4)
        packed = np.empty_like(image)
        coordinates = np.ones(LANDMARK_COUNT * 4, dtype=bool)
        coordinates[3::4] = False
        packed[:, coordinates] = _rounded(image[:, coordinates], 1e4)
        packed[:, ~coordinates] = _rounded(image[:, ~coordinates], 100)
        present = frames.has_image[rows].tolist()
        landmarks = [row if ok else None for row, ok in zip(packed.tolist(), present, strict=True)]
    video = submission.get("video") if isinstance(submission.get("video"), Mapping) else {}
    raw_t = (submission.get("frames") or {}).get("t") or []
    return {
        "fps": float(_rounded(np.asarray([1000 / interval]), 100)[0]),
        "t": [raw_t[i] for i in picked],
        "landmarks": landmarks,
        "keyFrames": _key_frames_for(features),
        "video": {"width": video.get("width"), "height": video.get("height"), "mirrored": bool(video.get("mirrored"))},
    }
