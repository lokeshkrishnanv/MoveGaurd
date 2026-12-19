"""Development heuristic risk score (ANALYSIS_SPEC §9): port of packages/core/src/risk/heuristic.ts.

Transparent and always labelled `source: "heuristic-dev"`, with its limitations attached. It is used only when no
trained model scores the assessment (`app.services.assessments._score`; see `app.risk.model`).

- Concern per metric value: higher-is-worse `clamp01((v − start)/(full − start))`, lower-is-worse
  `clamp01((start − v)/(start − full))`, thresholds from `thresholds.json` for the assessment type (file order).
- A threshold contributes when at least one of its metric values is a finite number; per-side metrics score
  with the worse side. `score = floor(100 · Σ(w·c) / Σ(w) + 0.5)` (round half up) over the contributions.
- Retake (no score, no tags) when the analysis failed, the detected camera view is the opposite of the protocol
  view, confidence is low, or fewer than 3 thresholds contribute. Reasons keep that order, without repeats.
- Category: `low` < 35, `moderate` 35–64, `elevated` ≥ 65.
- Tags: every value with concern ≥ 0.5, merged by tag and side (max severity; `metricIds` by concern), sorted by
  severity (descending), tag id, then side.

Sums run left to right like the TypeScript `reduce` (Python's `sum()` of floats is compensated, which could
round differently), so both implementations produce the same floats.
"""

from __future__ import annotations

import math
from dataclasses import dataclass, field
from typing import Any

from app.risk.data import Threshold, is_finite_number, thresholds

LIMITATIONS_HEURISTIC: tuple[str, ...] = (
    "This score comes from a development heuristic that has not been clinically validated.",
    "It is based on a single 2D camera view, so some movements cannot be measured fully.",
    "It is a movement screening indicator, not a diagnosis and not a probability of injury.",
)
MIN_SCORING_METRICS = 3
TAG_MIN_CONCERN = 0.5


@dataclass
class ScoringContribution:
    """One threshold's contribution: the concern of the worse side (or the single value) and every value's concern."""

    metric_id: str
    tag: str
    weight: float
    concern: float
    values: list[dict[str, Any]] = field(default_factory=list)


def category_for_score(score: float) -> str:
    return "elevated" if score >= 65 else "moderate" if score >= 35 else "low"


def concern_for(threshold: Threshold, value: float) -> float:
    """Concern 0..1 for one value (an exact 0 or 1 at the ends, as in the TypeScript port)."""
    if threshold.polarity == "higher_is_worse":
        c = (value - threshold.concern_start) / (threshold.concern_full - threshold.concern_start)
    else:
        c = (threshold.concern_start - value) / (threshold.concern_start - threshold.concern_full)
    return 0 if c < 0 else 1 if c >= 1 else c


def scoring_contributions(features: dict[str, Any]) -> list[ScoringContribution]:
    metrics = [m for m in features.get("metrics") or [] if isinstance(m, dict)]
    out: list[ScoringContribution] = []
    for threshold in thresholds().for_type(features.get("assessmentType")):
        values: list[dict[str, Any]] = []
        for metric in metrics:
            value = metric.get("value")
            if metric.get("id") != threshold.metric_id or not is_finite_number(value):
                continue
            entry: dict[str, Any] = {"value": value, "concern": concern_for(threshold, value)}
            if metric.get("side"):
                entry["side"] = metric["side"]
            values.append(entry)
        if values:
            worst = max(v["concern"] for v in values)
            out.append(ScoringContribution(threshold.metric_id, threshold.tag, threshold.weight, worst, values))
    return out


def tags_from_contributions(contributions: list[ScoringContribution]) -> list[dict[str, Any]]:
    """Tags from values with concern ≥ 0.5, merged by tag + side (max severity), sorted by severity, tag, side."""
    merged: dict[tuple[str, str], tuple[dict[str, Any], list[tuple[str, float]]]] = {}
    for contribution in contributions:
        for value in contribution.values:
            if value["concern"] < TAG_MIN_CONCERN:
                continue
            side = value.get("side")
            key = (contribution.tag, side or "")
            current = merged.get(key)
            if current is not None:
                tag, parts = current
                tag["severity"] = max(tag["severity"], value["concern"])
                parts.append((contribution.metric_id, value["concern"]))
            else:
                tag = {"id": contribution.tag, "severity": value["concern"], "metricIds": []}
                if side:
                    tag["side"] = side
                merged[key] = (tag, [(contribution.metric_id, value["concern"])])
    tags: list[dict[str, Any]] = []
    for tag, parts in merged.values():
        ids: list[str] = []
        for metric_id, _ in sorted(parts, key=lambda part: -part[1]):  # stable, like Array.prototype.sort
            if metric_id not in ids:
                ids.append(metric_id)
        tags.append({**tag, "metricIds": ids})
    tags.sort(key=lambda t: (-t["severity"], t["id"], t.get("side", "")))
    return tags


def _js_truthy(value: Any) -> bool:
    """JavaScript truthiness: every object (even an empty one) is truthy."""
    if value is None or value is False:
        return False
    if isinstance(value, (int, float)):
        return value != 0 and not (isinstance(value, float) and math.isnan(value))
    if isinstance(value, str):
        return value != ""
    return True


def score_heuristic(features: dict) -> dict:
    """Score a `FeatureSet` dict with the transparent development heuristic.

    Returns a `RiskResult` dict with `source: "heuristic-dev"` and the limitations attached;
    `status: "retake_required"` (with `retakeReasons`, no score and no tags) for a failed analysis, a camera view
    mismatch, low confidence or fewer than 3 scoring metrics.
    """
    table = thresholds()
    tracking = features.get("tracking") if isinstance(features.get("tracking"), dict) else None
    confidence = tracking.get("confidence") if tracking is not None else None
    level = tracking.get("confidenceLevel") if tracking is not None else None
    result: dict[str, Any] = {
        "status": "scored",
        "confidence": confidence if confidence is not None else 0,
        "confidenceLevel": level if level is not None else "low",
        "tags": [],
        "source": "heuristic-dev",
        "modelVersion": table.version,
        "limitations": list(LIMITATIONS_HEURISTIC),
    }
    reasons: list[Any] = []
    failure = features.get("failure")
    if _js_truthy(failure):
        reasons.append(failure.get("reason") if isinstance(failure, dict) else None)
    detected = tracking.get("detectedView") if tracking is not None else None
    if detected in ("frontal", "sagittal") and detected != features.get("view"):
        reasons.append("view_mismatch")
    if result["confidenceLevel"] == "low":
        reasons.append("low_confidence")
    contributions = scoring_contributions(features)
    if len(contributions) < MIN_SCORING_METRICS:
        reasons.append("insufficient_metrics")
    if reasons:
        unique: list[Any] = []
        for reason in reasons:
            if reason not in unique:
                unique.append(reason)
        result["status"] = "retake_required"
        result["retakeReasons"] = unique
        return result
    weight_sum = 0.0
    weighted = 0.0
    for contribution in contributions:
        weight_sum += contribution.weight
    for contribution in contributions:
        weighted += contribution.weight * contribution.concern
    score = math.floor((100 * weighted) / weight_sum + 0.5)
    result["score"] = score
    result["category"] = category_for_score(score)
    result["tags"] = tags_from_contributions(contributions)
    return result
