"""Tracking summary and confidence (ANALYSIS_SPEC §4). Mirrors packages/core/src/analysis/tracking.ts."""

from __future__ import annotations

import math
from typing import Any

import numpy as np

from app.analysis.constants import (
    CONF_W_JITTER,
    CONF_W_LOWER_LIMB,
    CONF_W_REPS,
    CONF_W_VALID,
    CONF_W_VIEW,
    CONFIDENCE_HIGH,
    CONFIDENCE_MEDIUM,
    JITTER_FULL_PENALTY,
    LOWER_LIMB,
    REQUIRED_FOR_ANALYSIS,
)
from app.analysis.preprocess import Prepared
from app.analysis.signal import seq_sum
from app.analysis.view import ViewResult, view_score_for

_SAGITTAL_LEFT = (11, 23, 25, 27, 29, 31)
_SAGITTAL_RIGHT = (12, 24, 26, 28, 30, 32)


def _clamp01(v: float) -> float:
    return 0.0 if v < 0 else 1.0 if v > 1 else v


def confidence_level_for(confidence: float) -> str:
    return "high" if confidence >= CONFIDENCE_HIGH else "medium" if confidence >= CONFIDENCE_MEDIUM else "low"


def longest_gap_ms(times: np.ndarray, good: np.ndarray) -> float:
    """Longest interval without a fully usable required set: for each maximal run of frames where the set is not fully
    usable, t(first good frame after) − t(last good frame before), using the run's own first/last frame time at the
    session boundaries. 0 when every frame is good; the whole duration when none is."""
    n = times.size
    longest = 0.0
    i = 0
    while i < n:
        if good[i]:
            i += 1
            continue
        j = i
        while j + 1 < n and not good[j + 1]:
            j += 1
        before = times[i - 1] if i > 0 else times[i]
        after = times[j + 1] if j + 1 < n else times[j]
        longest = max(longest, float(after - before))
        i = j + 1
    return longest


def jitter_of(prep: Prepared) -> float | None:
    """RMS over knees and ankles (25–28) of the (resampled − smoothed) pixel residual magnitude, divided by TL.
    None when there is no grid / torso length or no finite sample."""
    g = prep.grid
    if g is None or prep.scale is None:
        return None
    dx = g.raw_x[25:29] - g.X[25:29]
    dy = g.raw_y[25:29] - g.Y[25:29]
    sq = dx * dx + dy * dy
    sq = sq[np.isfinite(dx) & np.isfinite(dy)]
    if sq.size == 0:
        return None
    return math.sqrt(seq_sum(sq) / sq.size) / prep.scale.torso_length_px


def _finite_sum(values: np.ndarray) -> tuple[float, int]:
    flat = values.reshape(-1)
    flat = flat[np.isfinite(flat)]
    return seq_sum(flat), int(flat.size)


def compute_tracking_summary(
    prep: Prepared, view: ViewResult, required_view: str, valid_reps: int, required_reps: int
) -> dict[str, Any]:
    """§4 summary on raw frames (usable mask after glitch removal), jitter on the grid. When jitter cannot be computed
    it is reported as 0 and contributes nothing to the confidence (§15 note 7)."""
    frames = prep.frames
    n = frames.count
    present = frames.image[frames.has_image]
    required: tuple[int, ...] = REQUIRED_FOR_ANALYSIS
    lower_limb: tuple[int, ...] = LOWER_LIMB
    if required_view == "sagittal":
        # Side-on the far limbs are hidden behind the body: judge tracking on the side facing the camera.
        left = present[:, _SAGITTAL_LEFT, 3]
        right = present[:, _SAGITTAL_RIGHT, 3]
        ls = seq_sum(np.where(np.isfinite(left), left, 0.0).reshape(-1))
        rs = seq_sum(np.where(np.isfinite(right), right, 0.0).reshape(-1))
        required = _SAGITTAL_LEFT if ls >= rs else _SAGITTAL_RIGHT
        lower_limb = required[1:]
    good = prep.mask[:, list(required)].all(axis=1) if n else np.zeros(0, dtype=bool)
    vis_sum, vis_count = _finite_sum(present[:, :, 3])
    ll_sum, ll_count = _finite_sum(present[:, list(lower_limb), 3])
    valid_frame_ratio = int(np.count_nonzero(good)) / n if n else 0.0
    mean_visibility = vis_sum / vis_count if vis_count else 0.0
    lower_limb_visibility = ll_sum / ll_count if ll_count else 0.0
    jitter = jitter_of(prep)
    view_score = view_score_for(view.view, required_view)
    a = _clamp01((valid_frame_ratio - 0.5) / 0.45)
    b = _clamp01((lower_limb_visibility - 0.5) / 0.4)
    jitter_score = 0.0 if jitter is None else 1 - min(1.0, jitter / JITTER_FULL_PENALTY)
    rep_coverage = min(1.0, valid_reps / required_reps) if required_reps > 0 else 0.0
    # Same left-to-right order as the TypeScript expression.
    weighted = CONF_W_VALID * a + CONF_W_LOWER_LIMB * b + CONF_W_VIEW * view_score
    confidence = _clamp01(weighted + CONF_W_JITTER * jitter_score + CONF_W_REPS * rep_coverage)
    return {
        "frameCount": n,
        "durationMs": float(frames.t[-1] - frames.t[0]) if n > 1 else 0.0,
        "validFrameRatio": valid_frame_ratio,
        "meanVisibility": mean_visibility,
        "lowerLimbVisibility": lower_limb_visibility,
        "longestGapMs": longest_gap_ms(frames.t, good),
        "jitter": jitter if jitter is not None else 0.0,
        "detectedView": view.view,
        "viewScore": view_score,
        "validReps": valid_reps,
        "requiredReps": required_reps,
        "confidence": confidence,
        "confidenceLevel": confidence_level_for(confidence),
    }
