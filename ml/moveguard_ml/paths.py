"""Data directory layout (docs/ML_ARCHITECTURE.md §2).

Raw datasets are large and some licences forbid redistribution, so data never lives in the repository
(which sits in a OneDrive-synced folder). ``MOVEGUARD_DATA_DIR`` sets the root; the default is
``D:\\MoveGuardData`` when drive D: exists, otherwise ``~/MoveGuardData``.

Helpers only *compute* paths. Nothing is created until a writer calls :func:`ensure_dir`
("create directories lazily"). Every path component that comes from data (dataset ids, recording ids,
versions, ...) is validated so it cannot escape the layout (no separators, no ``..``, no Windows
reserved names).
"""

from __future__ import annotations

import os
import re
from dataclasses import dataclass
from pathlib import Path

__all__ = [
    "ENV_DATA_DIR",
    "DataDirError",
    "DataLayout",
    "default_data_dir",
    "ensure_dir",
    "repo_root",
    "resolve_data_dir",
    "safe_component",
]

ENV_DATA_DIR = "MOVEGUARD_DATA_DIR"

# Letters, digits, '.', '_' and '-'; starts with a letter/digit; does not end with '.' (Windows strips it).
_SAFE_COMPONENT = re.compile(r"^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,198}[A-Za-z0-9_-])?$")
_WINDOWS_RESERVED = {"CON", "PRN", "AUX", "NUL", *(f"COM{i}" for i in range(1, 10)), *(f"LPT{i}" for i in range(1, 10))}


class DataDirError(RuntimeError):
    """The configured data directory is not acceptable (for example, it lies inside the repository)."""


def safe_component(value: str, what: str = "path component") -> str:
    """Validate a single path component that comes from data. Returns it unchanged or raises ``ValueError``."""
    if not isinstance(value, str) or not _SAFE_COMPONENT.fullmatch(value) or ".." in value:
        raise ValueError(
            f"invalid {what} {value!r}: use 1-200 letters, digits, '.', '_' or '-', starting with a letter "
            "or digit, without '..' or path separators"
        )
    if value.split(".", 1)[0].upper() in _WINDOWS_RESERVED:
        raise ValueError(f"invalid {what} {value!r}: reserved device name on Windows")
    return value


def repo_root() -> Path | None:
    """The repository root when this package runs from a source checkout (editable install), else ``None``."""
    candidate = Path(__file__).resolve().parents[2]
    if (candidate / "ml" / "pyproject.toml").is_file() and (candidate / "docs").is_dir():
        return candidate
    return None


def _drive_exists(letter: str) -> bool:
    return os.name == "nt" and Path(f"{letter}:\\").exists()


def default_data_dir() -> Path:
    """``D:\\MoveGuardData`` when drive D: exists, otherwise ``~/MoveGuardData``."""
    if _drive_exists("D"):
        return Path("D:/MoveGuardData")
    return Path.home() / "MoveGuardData"


def resolve_data_dir(value: str | os.PathLike[str] | None = None) -> Path:
    """Resolve the data root from ``value``, else ``$MOVEGUARD_DATA_DIR``, else :func:`default_data_dir`.

    Raises :class:`DataDirError` if the result lies inside the repository. Does not create anything.
    """
    raw = os.fspath(value) if value is not None else (os.environ.get(ENV_DATA_DIR) or "").strip()
    path = Path(raw).expanduser() if raw else default_data_dir()
    path = path.resolve()
    root = repo_root()
    if root is not None:
        root = root.resolve()
        if path == root or root in path.parents:
            raise DataDirError(
                f"{ENV_DATA_DIR} resolves to {path}, which is inside the repository ({root}). Raw and processed "
                "data must live outside the repository (licences restrict redistribution and the repository "
                "folder is synced). Point it at a folder such as D:\\MoveGuardData."
            )
    return path


def ensure_dir(path: Path) -> Path:
    """Create ``path`` (and parents) if needed and return it. Call only when about to write."""
    path.mkdir(parents=True, exist_ok=True)
    return path


def _default_schema_version() -> str:
    from moveguard_ml.schema.version import SCHEMA_VERSION  # local import keeps this module light

    return SCHEMA_VERSION


@dataclass(frozen=True)
class DataLayout:
    """Typed helpers for the layout in docs/ML_ARCHITECTURE.md §2. Paths are computed, never created."""

    root: Path

    @classmethod
    def from_env(cls, value: str | os.PathLike[str] | None = None) -> DataLayout:
        return cls(resolve_data_dir(value))

    # raw/<dataset_id>/<version>/  (immutable original files + MANIFEST.json)
    def raw_dataset(self, dataset_id: str) -> Path:
        return self.root / "raw" / safe_component(dataset_id, "dataset id")

    def raw(self, dataset_id: str, version: str) -> Path:
        return self.raw_dataset(dataset_id) / safe_component(version, "dataset version")

    def raw_manifest(self, dataset_id: str, version: str) -> Path:
        return self.raw(dataset_id, version) / "MANIFEST.json"

    # processed/<dataset_id>/<schema_version>/
    def processed(self, dataset_id: str, schema_version: str | None = None) -> Path:
        version = schema_version or _default_schema_version()
        return self.root / "processed" / safe_component(dataset_id, "dataset id") / safe_component(version, "schema version")

    def recordings_table(self, dataset_id: str, schema_version: str | None = None) -> Path:
        return self.processed(dataset_id, schema_version) / "recordings.parquet"

    def frames_file(self, dataset_id: str, recording_id: str, schema_version: str | None = None) -> Path:
        return self.processed(dataset_id, schema_version) / "frames" / f"{safe_component(recording_id, 'recording id')}.parquet"

    def original_file(self, dataset_id: str, recording_id: str, schema_version: str | None = None) -> Path:
        return self.processed(dataset_id, schema_version) / "original" / f"{safe_component(recording_id, 'recording id')}.parquet"

    def reference_file(self, dataset_id: str, recording_id: str, schema_version: str | None = None) -> Path:
        return self.processed(dataset_id, schema_version) / "reference" / f"{safe_component(recording_id, 'recording id')}.parquet"

    def features_dir(self, dataset_id: str, feature_version: str, schema_version: str | None = None) -> Path:
        return self.processed(dataset_id, schema_version) / "features" / safe_component(feature_version, "feature version")

    # pose/<dataset_id>/<pose_version>/
    def pose_dir(self, dataset_id: str, pose_version: str) -> Path:
        return self.root / "pose" / safe_component(dataset_id, "dataset id") / safe_component(pose_version, "pose version")

    # annotations/<task_id>/
    def annotations_dir(self, task_id: str) -> Path:
        return self.root / "annotations" / safe_component(task_id, "annotation task id")

    # collections/moveguard/<session_id>/
    def collection_dir(self, session_id: str) -> Path:
        return self.root / "collections" / "moveguard" / safe_component(session_id, "collection session id")

    # runs/<experiment>/<run_id>/
    def run_dir(self, experiment: str, run_id: str) -> Path:
        return self.root / "runs" / safe_component(experiment, "experiment name") / safe_component(run_id, "run id")

    # models/<model_id>/<version>/ and models/registry.json
    def model_dir(self, model_id: str, version: str) -> Path:
        return self.root / "models" / safe_component(model_id, "model id") / safe_component(version, "model version")

    def model_registry_file(self) -> Path:
        return self.root / "models" / "registry.json"

    # reports/...
    def reports_dir(self, *parts: str) -> Path:
        path = self.root / "reports"
        for part in parts:
            path = path / safe_component(part, "report path component")
        return path

    # test media prepared outside the repository (docs/briefs/ml-ingest.md)
    def test_media_dir(self) -> Path:
        return self.root / "test-media"
