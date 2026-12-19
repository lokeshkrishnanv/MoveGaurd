"""View detection (ANALYSIS_SPEC §5) on raw frames. Mirrors packages/core/src/analysis/view.ts."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from app.analysis.constants import VIEW_FRONTAL_SWR, VIEW_SAGITTAL_SWR, VIEW_WINDOW_MS
from app.analysis.session import Frames, Video
from app.analysis.signal import js_hypot, median_of


@dataclass(frozen=True)
class ViewResult:
    view: str
    """frontal, sagittal or ambiguous"""
    swr: float
    """median shoulder-width ratio |P11 − P12| / TL; NaN when unavailable"""


def detect_view(frames: Frames, mask: np.ndarray, video: Video, torso_length_px: float | None) -> ViewResult:
    """SWR = median(|P11 − P12| / TL) over raw frames in which both shoulders are usable (after glitch removal), within
    the first 1.5 s counted from the first such frame (t ≤ t_first + 1500 ms). Ambiguous without TL or frames.
    Frontal when SWR ≥ 0.5, sagittal when SWR ≤ 0.4 (the TypeScript constant, also used by the live quality gate)."""
    if not torso_length_px or not torso_length_px > 0:
        return ViewResult("ambiguous", math.nan)
    rows = np.flatnonzero(mask[:, 11] & mask[:, 12])
    if rows.size:
        rows = rows[frames.t[rows] <= frames.t[rows[0]] + VIEW_WINDOW_MS]
    a, b = frames.image[rows, 11], frames.image[rows, 12]
    ratios = js_hypot((a[:, 0] - b[:, 0]) * video.width, (a[:, 1] - b[:, 1]) * video.height) / torso_length_px
    swr = median_of(ratios)
    if not math.isfinite(swr):
        return ViewResult("ambiguous", swr)
    if swr >= VIEW_FRONTAL_SWR:
        return ViewResult("frontal", swr)
    if swr <= VIEW_SAGITTAL_SWR:
        return ViewResult("sagittal", swr)
    return ViewResult("ambiguous", swr)


def view_score_for(detected: str, required: str) -> float:
    """1 = matches the protocol view, 0.5 = ambiguous, 0 = mismatch."""
    if detected == "ambiguous":
        return 0.5
    return 1.0 if detected == required else 0.0


def view_allows(metric_view: str, required: str, detected: str) -> bool:
    """A view-dependent metric is computed only for the protocol view and only when the detected view is not the
    opposite one (§15 note 5)."""
    return metric_view == required and detected in (required, "ambiguous")
