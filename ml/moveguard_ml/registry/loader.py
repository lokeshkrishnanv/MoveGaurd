"""Load and inspect the dataset registry (``datasets.yaml``)."""

from __future__ import annotations

import functools
import hashlib
from dataclasses import dataclass, field
from pathlib import Path

import yaml

from moveguard_ml.paths import DataLayout
from moveguard_ml.registry.models import DatasetEntry, DatasetRegistry

__all__ = ["ObservedState", "load_registry", "observe_dataset", "registry_file", "registry_sha256"]


def registry_file() -> Path:
    return Path(__file__).with_name("datasets.yaml")


def registry_sha256(path: Path | None = None) -> str:
    return hashlib.sha256((path or registry_file()).read_bytes()).hexdigest()


@functools.lru_cache(maxsize=4)
def _load_cached(path_str: str, mtime_ns: int) -> DatasetRegistry:
    with open(path_str, encoding="utf-8") as fh:
        data = yaml.safe_load(fh)
    return DatasetRegistry.model_validate(data)


def load_registry(path: str | Path | None = None) -> DatasetRegistry:
    """Parse and validate the registry (cached per file modification time)."""
    p = Path(path) if path is not None else registry_file()
    return _load_cached(str(p.resolve()), p.stat().st_mtime_ns)


@dataclass
class ObservedState:
    """What is actually on disk for a dataset (independent of the declared ``status``)."""

    dataset_id: str
    raw_versions_with_manifest: list[str] = field(default_factory=list)
    raw_versions_without_manifest: list[str] = field(default_factory=list)
    processed_schema_versions: list[str] = field(default_factory=list)

    @property
    def acquired_on_disk(self) -> bool:
        return bool(self.raw_versions_with_manifest)

    def summary(self) -> str:
        parts = []
        if self.raw_versions_with_manifest:
            parts.append("raw with MANIFEST.json: " + ", ".join(self.raw_versions_with_manifest))
        if self.raw_versions_without_manifest:
            parts.append("raw folder(s) without MANIFEST.json (incomplete or in progress): " + ", ".join(self.raw_versions_without_manifest))
        if self.processed_schema_versions:
            parts.append("processed: " + ", ".join(self.processed_schema_versions))
        return "; ".join(parts) if parts else "nothing on disk"

    def discrepancy(self, entry: DatasetEntry) -> str | None:
        """A warning when the declared status and the disk disagree."""
        if entry.status in ("acquired", "adapted") and not self.acquired_on_disk:
            return f"registry says '{entry.status}' but no raw MANIFEST.json was found"
        if entry.status == "adapted" and not self.processed_schema_versions:
            return "registry says 'adapted' but no processed data was found"
        if entry.status == "not_acquired" and self.acquired_on_disk:
            return "raw data with a MANIFEST.json exists but the registry still says 'not_acquired'"
        return None


def _subdirs(path: Path) -> list[Path]:
    try:
        return sorted(p for p in path.iterdir() if p.is_dir())
    except (FileNotFoundError, NotADirectoryError, PermissionError):
        return []


def observe_dataset(dataset_id: str, layout: DataLayout) -> ObservedState:
    """Inspect ``raw/<id>/*`` and ``processed/<id>/*`` without creating or modifying anything."""
    state = ObservedState(dataset_id)
    for version_dir in _subdirs(layout.raw_dataset(dataset_id)):
        target = state.raw_versions_with_manifest if (version_dir / "MANIFEST.json").is_file() else state.raw_versions_without_manifest
        target.append(version_dir.name)
    for schema_dir in _subdirs(layout.root / "processed" / dataset_id):
        if (schema_dir / "recordings.parquet").is_file():
            state.processed_schema_versions.append(schema_dir.name)
    return state
