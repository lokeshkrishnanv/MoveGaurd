"""Assessment analysis pipeline (ANALYSIS_SPEC §3–§7), the NumPy/SciPy port of packages/core/src/analysis
(`extractFeatures(fromSubmission(submission))`). Parity with the TypeScript implementation is tested against
packages/core/fixtures (tests/test_parity_analysis.py, tolerances in ANALYSIS_SPEC §14).

The API calls `pipeline.analyze` through the module attribute, so tests can monkeypatch it.
"""

from __future__ import annotations

import logging
from typing import Any

from app.analysis.constants import ANALYSIS_VERSION, REQUIRED_REPS
from app.analysis.metrics import METRIC_LAYOUT, MetricContext, compute_metrics, null_metrics
from app.analysis.preprocess import Prepared, prepare_frames
from app.analysis.session import Frames, Video, frames_from_submission, sanitize_frames, video_from_submission
from app.analysis.tracking import compute_tracking_summary
from app.analysis.view import detect_view

log = logging.getLogger("moveguard.analysis")

FAILURE_MESSAGES = {
    "insufficient_tracking": "Your body was not tracked clearly enough to analyse this recording.",
    "no_valid_reps": "No complete repetitions were detected in this recording.",
}


def _failure(reason: str) -> dict[str, str]:
    return {"reason": reason, "message": FAILURE_MESSAGES[reason]}


def _empty_tracking(assessment_type: Any) -> dict[str, Any]:
    return {
        "frameCount": 0,
        "durationMs": 0.0,
        "validFrameRatio": 0.0,
        "meanVisibility": 0.0,
        "lowerLimbVisibility": 0.0,
        "longestGapMs": 0.0,
        "jitter": 0.0,
        "detectedView": "ambiguous",
        "viewScore": 0.5,
        "validReps": 0,
        "requiredReps": REQUIRED_REPS.get(assessment_type, 0) if isinstance(assessment_type, str) else 0,
        "confidence": 0.0,
        "confidenceLevel": "low",
    }


def _normalised_view(view: Any) -> str:
    return "sagittal" if view == "sagittal" else "frontal"


def extract_features(assessment_type: Any, protocol_view: Any, frames: Frames, video: Video) -> dict[str, Any]:
    """Full offline analysis of sanitized frames (`analyse` in features.ts). Unavailable metrics are null with a
    reason, and a session that cannot be analysed carries a `failure`."""
    known = isinstance(assessment_type, str) and assessment_type in METRIC_LAYOUT
    view = _normalised_view(protocol_view)
    required_reps = REQUIRED_REPS.get(assessment_type, 0) if known else 0
    geometry = video if video.valid else Video(1.0, 1.0, False)
    prep: Prepared = prepare_frames(frames, geometry)
    torso = prep.scale.torso_length_px if prep.scale is not None else None
    detected = detect_view(frames, prep.mask, geometry, torso)
    base: dict[str, Any] = {"analysisVersion": ANALYSIS_VERSION, "assessmentType": assessment_type, "view": view}

    if not known or not video.valid or prep.scale is None or prep.grid is None:
        tracking = compute_tracking_summary(prep, detected, view, 0, required_reps)
        return {
            **base,
            "metrics": null_metrics(assessment_type, "insufficient_tracking") if known else [],
            "reps": [],
            "tracking": tracking,
            "scale": prep.scale.wire() if prep.scale is not None else None,
            "failure": _failure("insufficient_tracking"),
        }
    ctx = MetricContext(assessment_type, view, detected.view, prep.grid, prep.scale, prep.has_world)
    result = compute_metrics(ctx)
    tracking = compute_tracking_summary(prep, detected, view, result.valid_reps, required_reps)
    features: dict[str, Any] = {
        **base,
        "metrics": result.metrics,
        "reps": result.reps,
        "tracking": tracking,
        "scale": prep.scale.wire(),
    }
    if result.valid_reps == 0:
        features["failure"] = _failure("no_valid_reps")
    return features


def analyze(submission: dict) -> dict:
    """Recompute tracking summary, rep segmentation and metrics from an `AssessmentSubmission` wire dict.

    Returns a `FeatureSet` dict (camelCase keys, core types). Never invents values: unavailable metrics are `null`
    with a `reason`. Like the TypeScript `extractFeatures`, it never raises on malformed input: an analysis that
    fails anyway yields an honest `insufficient_tracking` failure (logged with the error type only).
    """
    assessment_type = submission.get("type") if isinstance(submission, dict) else None
    view = submission.get("view") if isinstance(submission, dict) else None
    try:
        frames = sanitize_frames(frames_from_submission(submission))
        return extract_features(assessment_type, view, frames, video_from_submission(submission))
    except Exception as exc:  # noqa: BLE001 - malformed input must yield an honest failure, never a 500
        log.error("analysis_failed", extra={"event": "analysis_failed", "error": type(exc).__name__})
        known = isinstance(assessment_type, str) and assessment_type in METRIC_LAYOUT
        return {
            "analysisVersion": ANALYSIS_VERSION,
            "assessmentType": assessment_type,
            "view": _normalised_view(view),
            "metrics": null_metrics(assessment_type, "insufficient_tracking") if known else [],
            "reps": [],
            "tracking": _empty_tracking(assessment_type),
            "scale": None,
            "failure": _failure("insufficient_tracking"),
        }
