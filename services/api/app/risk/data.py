"""Data shared with packages/core for scoring, template explanations and the planner.

`score_heuristic`, `build_template_explanation` and the planner functions are called without the application
container (see `app.parity`), so they read `thresholds.json`, `error_tags.json` and `exercises.json` through the
process-wide `CoreData` (`app.core_data.shared_core_data`) for the configured `CORE_DATA_DIR`: the directory the
container reads.
On top of that loader's structural checks, the fields these modules compute with are validated here. A missing
file, or one without the documented structure, raises `NotConfigured` (an honest `503 not_configured`) instead of
producing a guessed score, explanation or routine.
"""

from __future__ import annotations

import logging
import math
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from typing import Any, TypeVar

from app.core_data import CoreData, shared_core_data, use_shared_core_data
from app.errors import NotConfigured
from app.schemas.common import ERROR_TAG_IDS

log = logging.getLogger("moveguard.risk")

T = TypeVar("T")

THRESHOLDS_MESSAGE = "Scoring thresholds are not available on this server."
ERROR_TAGS_MESSAGE = "Movement pattern definitions are not available on this server."
EXERCISES_MESSAGE = "The exercise library is not available on this server."

_memo: dict[str, tuple[tuple[object, ...], Any]] = {}
_reported: set[str] = set()


def core_data() -> CoreData:
    """The process-wide loader for the configured `CORE_DATA_DIR` (created on first use)."""
    return shared_core_data()


def use_core_data(data: CoreData | None) -> None:
    """Read the shared data from `data` from now on (None: the configured directory again). Used by tests."""
    use_shared_core_data(data)
    _memo.clear()


def memo(name: str, sources: tuple[object, ...], build: Callable[[], T]) -> T:
    """`build()` once for the very `sources` objects (the parsed files `CoreData` caches), then reused."""
    hit = _memo.get(name)
    if hit is not None and len(hit[0]) == len(sources) and all(a is b for a, b in zip(hit[0], sources, strict=True)):
        return hit[1]
    value = build()
    _memo[name] = (sources, value)
    return value


def invalid(message: str, event: str, path: str) -> NotConfigured:
    """`NotConfigured` for a data file without the documented structure; logged once per offending field."""
    marker = f"{event}:{path}"
    if marker not in _reported:
        _reported.add(marker)
        log.warning(event, extra={"event": event, "detail": path})
    return NotConfigured(message)


def is_number(value: Any) -> bool:
    """A JSON number (bool is not a number here, as in JavaScript)."""
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def is_finite_number(value: Any) -> bool:
    """`Number.isFinite(value)`: a finite number; null, strings and booleans are not."""
    return is_number(value) and math.isfinite(value)


# ------------------------------------------------------------------------------------ thresholds


@dataclass(frozen=True)
class Threshold:
    """One scoring entry of `thresholds.json` (ANALYSIS_SPEC §9)."""

    metric_id: str
    types: tuple[str, ...]
    polarity: str
    concern_start: float
    concern_full: float
    weight: float
    tag: str


@dataclass(frozen=True)
class ThresholdTable:
    version: str
    entries: tuple[Threshold, ...]

    def for_type(self, assessment_type: Any) -> list[Threshold]:
        """Scoring thresholds that apply to an assessment type, in file order."""
        return [t for t in self.entries if assessment_type in t.types]


def _threshold(raw: dict[str, Any], path: str) -> Threshold:
    types = raw.get("types")
    start, full, weight = raw.get("concernStart"), raw.get("concernFull"), raw.get("weight")
    problems = (
        (not isinstance(types, list) or not all(isinstance(t, str) for t in types), "types"),
        (raw.get("polarity") not in ("higher_is_worse", "lower_is_worse"), "polarity"),
        (not is_finite_number(start) or not is_finite_number(full) or start == full, "concernStart"),
        (not is_finite_number(weight) or weight <= 0, "weight"),
        (raw.get("tag") not in ERROR_TAG_IDS, "tag"),
    )
    for bad, field in problems:
        if bad:
            raise invalid(THRESHOLDS_MESSAGE, "thresholds_invalid", f"{path}.{field}")
    return Threshold(
        metric_id=raw["metricId"],
        types=tuple(types),  # type: ignore[arg-type]
        polarity=raw["polarity"],
        concern_start=start,  # type: ignore[arg-type]
        concern_full=full,  # type: ignore[arg-type]
        weight=weight,  # type: ignore[arg-type]
        tag=raw["tag"],
    )


def thresholds() -> ThresholdTable:
    """The validated scoring thresholds (raises `NotConfigured` when the file is missing or malformed)."""
    source = core_data().thresholds()

    def build() -> ThresholdTable:
        entries = tuple(_threshold(raw, f"thresholds[{i}]") for i, raw in enumerate(source["thresholds"]))
        return ThresholdTable(version=source["version"], entries=entries)

    return memo("thresholds", (source,), build)


# ------------------------------------------------------------------------------------ error tags


def error_tags() -> Mapping[str, dict[str, Any]]:
    """The movement tag catalog by id, in file order (raises `NotConfigured` when the file is unavailable)."""
    return core_data().error_tags()


def error_tag(tag_id: Any) -> dict[str, Any]:
    """Catalog entry with a usable observation template; `NotConfigured` for a tag the catalog cannot explain."""
    entry = error_tags().get(tag_id) if isinstance(tag_id, str) else None
    if entry is None or not isinstance(entry.get("observation"), str):
        raise invalid(ERROR_TAGS_MESSAGE, "error_tags_invalid", f"tags({tag_id}).observation")
    no_side = entry.get("observationNoSide")
    if no_side is not None and not isinstance(no_side, str):
        raise invalid(ERROR_TAGS_MESSAGE, "error_tags_invalid", f"tags({tag_id}).observationNoSide")
    return entry
