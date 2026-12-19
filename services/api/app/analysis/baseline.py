"""Baseline comparison against the user's own chosen assessment (ANALYSIS_SPEC §8). Never a population norm.
Mirrors packages/core/src/analysis/baseline.ts.
"""

from __future__ import annotations

import math
from collections.abc import Mapping, Sequence
from typing import Any

from app.core_data import shared_core_data
from app.errors import NotConfigured

THRESHOLDS_MESSAGE = "Scoring thresholds are not available on this server."


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _finite(value: Any) -> bool:
    return _is_number(value) and math.isfinite(value)


def _entry(entries: Sequence[Any], metric_id: str, assessment_type: str) -> Mapping[str, Any] | None:
    """The first entry for the metric whose `types` include the assessment type (`findThreshold` / `findComparison`)."""
    for entry in entries:
        if not isinstance(entry, Mapping) or entry.get("metricId") != metric_id:
            continue
        types = entry.get("types")
        if isinstance(types, list) and assessment_type in types:
            return entry
    return None


def _rule(entry: Mapping[str, Any]) -> tuple[str, float]:
    """Polarity and mdc of an entry; a malformed one is never guessed (honest `503 not_configured`)."""
    polarity = entry.get("polarity")
    mdc = entry.get("mdc")
    if polarity not in ("higher_is_worse", "lower_is_worse") or not _finite(mdc) or mdc < 0:
        raise NotConfigured(THRESHOLDS_MESSAGE)
    return polarity, float(mdc)


def compare_to_baseline(
    current: dict, current_score: int | None, baseline: dict, thresholds: Mapping[str, Any] | None = None
) -> dict:
    """Compare the current `FeatureSet` dict with a baseline `{assessmentId, date, features, score}`.

    For metrics present (non-null, same id and side) in both assessments of the same type and view:
    `delta = current − baseline`; `|delta| < mdc` → stable, otherwise improved or worsened by the polarity. Polarity
    and mdc come from the scoring threshold for the metric and type, or else from the comparison-only list
    (`comparisons`, movement range and v2 consistency and drift, never scored). Metrics with neither are not compared.

    `thresholds` is the parsed `thresholds.json` (`CoreData.thresholds()`); by default the configured
    `CORE_DATA_DIR`. Returns a `BaselineComparison` dict (`scoreDelta` only when both scores exist and the
    assessments are comparable).
    """
    out: dict[str, Any] = {
        "baselineAssessmentId": baseline.get("assessmentId"),
        "baselineDate": baseline.get("date"),
        "items": [],
    }
    previous = baseline.get("features")
    if (
        not isinstance(previous, Mapping)
        or previous.get("assessmentType") != current.get("assessmentType")
        or previous.get("view") != current.get("view")
    ):
        return out
    data = thresholds if thresholds is not None else shared_core_data().thresholds()
    scoring = data.get("thresholds") or []
    comparisons = data.get("comparisons") or []
    assessment_type = current.get("assessmentType")
    previous_metrics = [m for m in previous.get("metrics") or [] if isinstance(m, Mapping)]
    for metric in current.get("metrics") or []:
        if not isinstance(metric, Mapping) or not _finite(metric.get("value")):
            continue
        metric_id, side = metric.get("id"), metric.get("side")
        prior = next((m for m in previous_metrics if m.get("id") == metric_id and m.get("side") == side), None)
        if prior is None or not _finite(prior.get("value")):
            continue
        entry = _entry(scoring, metric_id, assessment_type) or _entry(comparisons, metric_id, assessment_type)
        if entry is None:
            continue
        polarity, mdc = _rule(entry)
        delta = metric["value"] - prior["value"]
        if abs(delta) < mdc:
            direction = "stable"
        elif polarity == "higher_is_worse":
            direction = "worsened" if delta > 0 else "improved"
        else:
            direction = "worsened" if delta < 0 else "improved"
        item: dict[str, Any] = {
            "metricId": metric_id,
            "unit": metric.get("unit"),
            "baseline": prior["value"],
            "current": metric["value"],
            "delta": delta,
            "direction": direction,
        }
        if side:
            item["side"] = side
        out["items"].append(item)
    if _is_number(current_score) and _is_number(baseline.get("score")):
        out["scoreDelta"] = current_score - baseline["score"]
    return out
