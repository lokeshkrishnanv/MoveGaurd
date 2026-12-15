"""Compact skeleton replay data. Stub: implemented by api-parity (moveguard_core)."""

from __future__ import annotations


def build_replay(submission: dict, features: dict) -> dict:
    """Downsampled raw keypoints + key frames from an `AssessmentSubmission` wire dict and its `FeatureSet`.

    Returns a `ReplayData` dict (never video).
    """
    raise NotImplementedError("analysis.replay.build_replay is implemented by api-parity")
