"""Lazy loader for the JSON data shared with packages/core (`CORE_DATA_DIR`).

Files: `exercises.json`, `cues.json`, `error_tags.json`, `thresholds.json`. They are written by the TypeScript
core and baked into the container image. A missing or malformed file never crashes the service: it is logged
once (file name only) and the endpoints that depend on it answer `503 not_configured`. A missing file is retried
on the next request, so data that appears later (development) is picked up without a restart.
"""

from __future__ import annotations

import json
import logging
import math
import threading
from collections.abc import Callable, Mapping
from dataclasses import dataclass
from pathlib import Path
from types import MappingProxyType
from typing import Any

from app.errors import NotConfigured

log = logging.getLogger("moveguard.core_data")

FILES: dict[str, str] = {
    "exercises": "exercises.json",
    "cues": "cues.json",
    "error_tags": "error_tags.json",
    "thresholds": "thresholds.json",
}

_MESSAGES = {
    "exercises": "The exercise library is not available on this server.",
    "cues": "The coaching cue catalogue is not available on this server.",
    "error_tags": "Movement pattern definitions are not available on this server.",
    "thresholds": "Scoring thresholds are not available on this server.",
}


class CoreDataInvalid(ValueError):
    """The file exists but does not have the documented structure."""


@dataclass(frozen=True)
class ExerciseLibrary:
    version: str
    review_status: str
    items: tuple[dict[str, Any], ...]
    by_id: Mapping[str, dict[str, Any]]

    @property
    def names(self) -> list[str]:
        return [str(item.get("name", "")) for item in self.items if item.get("name")]


def _require_list_of_objects(value: Any, *keys: str) -> list[dict[str, Any]]:
    if not isinstance(value, list):
        raise CoreDataInvalid("expected a list")
    items: list[dict[str, Any]] = []
    for item in value:
        if not isinstance(item, dict) or not all(isinstance(item.get(k), str) and item.get(k) for k in keys):
            raise CoreDataInvalid("item without the required string fields")
        items.append(item)
    return items


def _parse_exercises(data: Any) -> ExerciseLibrary:
    if not isinstance(data, dict):
        raise CoreDataInvalid("expected an object")
    items = _require_list_of_objects(data.get("exercises"), "id", "name")
    by_id = {item["id"]: item for item in items}
    if len(by_id) != len(items):
        raise CoreDataInvalid("duplicate exercise ids")
    version = data.get("version")
    review = data.get("reviewStatus", "pending_clinical_review")
    return ExerciseLibrary(
        version=version if isinstance(version, str) and version else "unknown",
        review_status=review if review in ("pending_clinical_review", "approved") else "pending_clinical_review",
        items=tuple(items),
        by_id=MappingProxyType(by_id),
    )


def _parse_cues(data: Any) -> Mapping[str, dict[str, Any]]:
    raw = data.get("cues") if isinstance(data, dict) else data
    items = _require_list_of_objects(raw, "id", "text")
    if any(len(item["text"]) > 500 for item in items):
        raise CoreDataInvalid("cue text too long")
    return MappingProxyType({item["id"]: item for item in items})


def _parse_error_tags(data: Any) -> Mapping[str, dict[str, Any]]:
    if isinstance(data, dict) and not any(k in data for k in ("tags", "errorTags")):
        # Keyed by id: {"knee_valgus": {...}, ...} (a top-level "version" string is ignored)
        raw = [{"id": k, **v} for k, v in data.items() if isinstance(v, dict)]
    elif isinstance(data, dict):
        raw = data.get("tags", data.get("errorTags"))
    else:
        raw = data
    items = _require_list_of_objects(raw, "id")
    return MappingProxyType({item["id"]: item for item in items})


def _parse_comparisons(value: Any) -> list[dict[str, Any]]:
    """The comparison-only entries (ANALYSIS_SPEC §8): baseline polarity and mdc for measurements that are never
    scored. Optional; each entry needs a list of types, a polarity and a non-negative mdc."""
    if value is None:
        return []
    items = _require_list_of_objects(value, "metricId")
    for item in items:
        types = item.get("types")
        mdc = item.get("mdc")
        if not isinstance(types, list) or not all(isinstance(t, str) for t in types):
            raise CoreDataInvalid("comparison without a list of types")
        if item.get("polarity") not in ("higher_is_worse", "lower_is_worse"):
            raise CoreDataInvalid("comparison without a polarity")
        if isinstance(mdc, bool) or not isinstance(mdc, (int, float)) or not math.isfinite(mdc) or mdc < 0:
            raise CoreDataInvalid("comparison without a valid mdc")
    return items


def _parse_thresholds(data: Any) -> dict[str, Any]:
    if isinstance(data, list):
        data = {"version": "unknown", "thresholds": data}
    if not isinstance(data, dict):
        raise CoreDataInvalid("expected an object")
    items = _require_list_of_objects(data.get("thresholds"), "metricId")
    return {
        "version": str(data.get("version", "unknown")),
        "status": data.get("status"),
        "thresholds": items,
        "comparisons": _parse_comparisons(data.get("comparisons")),
    }


_PARSERS: dict[str, Callable[[Any], Any]] = {
    "exercises": _parse_exercises,
    "cues": _parse_cues,
    "error_tags": _parse_error_tags,
    "thresholds": _parse_thresholds,
}


class CoreData:
    def __init__(self, data_dir: Path) -> None:
        self.data_dir = Path(data_dir)
        self._cache: dict[str, Any] = {}
        self._reported: set[str] = set()
        self._lock = threading.Lock()

    def _get(self, key: str) -> Any:
        cached = self._cache.get(key)
        if cached is not None:
            return cached
        with self._lock:
            if key in self._cache:
                return self._cache[key]
            path = self.data_dir / FILES[key]
            try:
                with path.open("r", encoding="utf-8") as fh:
                    value = _PARSERS[key](json.load(fh))
            except FileNotFoundError:
                self._report(key, "core_data_missing")
                raise NotConfigured(_MESSAGES[key]) from None
            except (OSError, ValueError, TypeError, KeyError, AttributeError):
                # json.JSONDecodeError and CoreDataInvalid are ValueErrors. No file content is logged.
                self._report(key, "core_data_invalid")
                raise NotConfigured(_MESSAGES[key]) from None
            self._cache[key] = value
            self._reported.discard(key)
            return value

    def _report(self, key: str, event: str) -> None:
        if key not in self._reported:
            self._reported.add(key)
            log.warning(event, extra={"event": event, "file": FILES[key]})

    # ------------------------------------------------------------------------------- accessors

    def exercises(self) -> ExerciseLibrary:
        return self._get("exercises")

    def cues(self) -> Mapping[str, dict[str, Any]]:
        return self._get("cues")

    def error_tags(self) -> Mapping[str, dict[str, Any]]:
        return self._get("error_tags")

    def thresholds(self) -> dict[str, Any]:
        return self._get("thresholds")

    def tag_label(self, tag_id: str) -> str:
        """Human label for a movement tag; falls back to a readable form of the id when the file is absent."""
        try:
            label = self.error_tags().get(tag_id, {}).get("label")
        except NotConfigured:
            label = None
        return str(label) if label else tag_id.replace("_", " ").capitalize()

    def status(self) -> dict[str, bool]:
        """Which files load correctly (used for the startup log)."""
        result: dict[str, bool] = {}
        for key in FILES:
            try:
                self._get(key)
                result[key] = True
            except NotConfigured:
                result[key] = False
        return result


# ------------------------------------------------------------------------------------ process-wide instance

_shared_lock = threading.Lock()
_shared: CoreData | None = None


def shared_core_data() -> CoreData:
    """Process-wide `CoreData` for the configured `CORE_DATA_DIR` (created on first use).

    For functions that run without the application container because `app.parity` calls them with fixed
    signatures (for example `analysis.baseline.compare_to_baseline`); they read the same directory as the container.
    """
    global _shared
    current = _shared
    if current is None:
        from app.config import Settings  # local import: settings are read only when shared data is first needed

        with _shared_lock:
            if _shared is None:
                _shared = CoreData(Settings().core_data_dir)
            current = _shared
    return current


def use_shared_core_data(data: CoreData | None) -> None:
    """Serve `shared_core_data()` from `data` from now on (None: the configured directory again). Used by tests."""
    global _shared
    with _shared_lock:
        _shared = data
