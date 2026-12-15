"""Assessment analysis pipeline (ANALYSIS_SPEC §3–§7). Stub: implemented by api-parity (moveguard_core).

The API calls `pipeline.analyze` through the module attribute, so tests can monkeypatch it.
"""

from __future__ import annotations


def analyze(submission: dict) -> dict:
    """Recompute tracking summary, rep segmentation and metrics from an `AssessmentSubmission` wire dict.

    Returns a `FeatureSet` dict (camelCase keys, core types). Must never invent values: unavailable metrics are
    `null` with a `reason`.
    """
    raise NotImplementedError("analysis.pipeline.analyze is implemented by api-parity")
