"""Baseline comparison (ANALYSIS_SPEC §8). Stub: implemented by api-parity (moveguard_core)."""

from __future__ import annotations


def compare_to_baseline(current: dict, current_score: int | None, baseline: dict) -> dict:
    """Compare the current `FeatureSet` dict with a baseline `{assessmentId, date, features, score}`.

    Returns a `BaselineComparison` dict (`scoreDelta` only when both scores exist).
    """
    raise NotImplementedError("analysis.baseline.compare_to_baseline is implemented by api-parity")
