"""Development heuristic risk score (ANALYSIS_SPEC §9). Stub: implemented by api-parity (moveguard_core)."""

from __future__ import annotations


def score_heuristic(features: dict) -> dict:
    """Score a `FeatureSet` dict with the transparent development heuristic.

    Returns a `RiskResult` dict with `source: "heuristic-dev"`, limitations attached, and
    `status: "retake_required"` for low confidence or insufficient metrics.
    """
    raise NotImplementedError("risk.heuristic.score_heuristic is implemented by api-parity")
