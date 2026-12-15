"""Parquet IO for processed datasets with validation on write (docs/ML_ARCHITECTURE.md §2–§3).

Files under ``processed/<dataset_id>/<schema_version>/``:

- ``recordings.parquet``: one row per recording. Summary columns for filtering plus ``meta_json`` (the
  full :class:`RecordingMeta`, lossless). Reading re-validates every row.
- ``frames/<recording_id>.parquet``: canonical joints per frame (``t`` + ``<joint>_x/_y/_z/_conf``).
- ``original/<recording_id>.parquet``: the original joints/markers as provided (traceability).
- ``reference/<recording_id>.parquet``: reference measurements (``t`` + declared channels).

Every file carries a ``moveguard`` key in its Parquet metadata (kind, schema version, dataset id,
recording id, ...). Writes are atomic (temporary file + replace) and refuse invalid content: non
increasing or missing timestamps, infinite values, confidences outside [0, 1], joints filled that the
record says are not provided, and missing provenance.
"""

from __future__ import annotations

import json
import os
import tempfile
from collections.abc import Iterable, Sequence
from pathlib import Path
from typing import Any

import numpy as np
import pandas as pd
import pyarrow as pa
import pyarrow.parquet as pq

from moveguard_ml.paths import ensure_dir
from moveguard_ml.schema.frames import FrameSet
from moveguard_ml.schema.models import RecordingMeta
from moveguard_ml.schema.version import SCHEMA_VERSION, is_compatible

__all__ = [
    "METADATA_KEY",
    "RECORDING_SUMMARY_COLUMNS",
    "SchemaValidationError",
    "check_frames_against_meta",
    "read_file_metadata",
    "read_frames",
    "read_original",
    "read_recordings",
    "read_recordings_table",
    "read_reference",
    "validate_original_df",
    "validate_reference_df",
    "write_frames",
    "write_original",
    "write_recordings",
    "write_reference",
]

METADATA_KEY = b"moveguard"

RECORDING_SUMMARY_COLUMNS = (
    "recording_id",
    "dataset_id",
    "dataset_version",
    "participant_id",
    "exercise_type",
    "exercise_label_original",
    "recording_format",
    "camera_angle",
    "frame_rate",
    "n_frames",
    "duration_s",
    "topology",
    "annotation_source",
    "is_synthetic",
    "schema_version",
)


class SchemaValidationError(ValueError):
    """Content does not satisfy the unified schema. ``issues`` lists every problem found."""

    def __init__(self, what: str, issues: Sequence[str]) -> None:
        self.issues = list(issues)
        bullet = "\n  - ".join(self.issues)
        super().__init__(f"{what} failed validation:\n  - {bullet}")


# --------------------------------------------------------------------------------------------- helpers


def _atomic_write_table(table: pa.Table, path: Path) -> None:
    ensure_dir(path.parent)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    os.close(fd)
    try:
        pq.write_table(table, tmp, compression="zstd")
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise


def _with_metadata(table: pa.Table, info: dict[str, Any]) -> pa.Table:
    meta = dict(table.schema.metadata or {})
    meta[METADATA_KEY] = json.dumps(info, sort_keys=True).encode("utf-8")
    return table.replace_schema_metadata(meta)


def read_file_metadata(path: str | os.PathLike[str]) -> dict[str, Any]:
    """The ``moveguard`` metadata block of a Parquet file written by this module."""
    schema = pq.read_schema(path)
    raw = (schema.metadata or {}).get(METADATA_KEY)
    if raw is None:
        raise SchemaValidationError(str(path), ["missing 'moveguard' Parquet metadata (not written by moveguard_ml)"])
    return json.loads(raw.decode("utf-8"))


def _check_kind(info: dict[str, Any], kind: str, path: Path) -> None:
    problems = []
    if info.get("kind") != kind:
        problems.append(f"expected a '{kind}' file, found kind {info.get('kind')!r}")
    version = str(info.get("schema_version", ""))
    if not is_compatible(version):
        problems.append(f"schema version {version!r} is not compatible with {SCHEMA_VERSION}")
    if problems:
        raise SchemaValidationError(str(path), problems)


def _strictly_increasing_issues(values: np.ndarray, name: str) -> list[str]:
    if values.size == 0:
        return [f"'{name}' column is empty (no frames)"]
    if not np.all(np.isfinite(values)):
        return [f"'{name}' contains NaN or infinite values"]
    steps = np.diff(values)
    if np.any(steps <= 0):
        i = int(np.argmax(steps <= 0))
        return [f"'{name}' must be strictly increasing; {name}[{i}]={values[i]!r} >= {name}[{i + 1}]={values[i + 1]!r}"]
    return []


def _numeric_inf_issues(df: pd.DataFrame) -> list[str]:
    issues = []
    for col in df.columns:
        if pd.api.types.is_float_dtype(df[col]) and np.isinf(df[col].to_numpy(dtype=np.float64, na_value=np.nan)).any():
            issues.append(f"column {col!r} contains infinite values (use NaN for missing)")
    return issues


def _record_info(meta: RecordingMeta, kind: str, **extra: Any) -> dict[str, Any]:
    return {
        "kind": kind,
        "schema_version": SCHEMA_VERSION,
        "dataset_id": meta.dataset_id,
        "dataset_version": meta.dataset_version,
        "recording_id": meta.recording_id,
        "is_synthetic": meta.is_synthetic,
        **extra,
    }


# ---------------------------------------------------------------------------------------------- frames


def check_frames_against_meta(frames: FrameSet, meta: RecordingMeta) -> list[str]:
    """Cross-checks between canonical frames and their record (empty list when consistent)."""
    from moveguard_ml.topology import get_topology  # local import: topology imports schema

    issues: list[str] = []
    if frames.topology != meta.canonical_topology:
        issues.append(f"frames topology {frames.topology!r} != record canonical_topology {meta.canonical_topology!r}")
    try:
        canonical = get_topology(meta.canonical_topology)
    except KeyError as exc:
        return [*issues, str(exc)]
    if tuple(frames.joint_names) != tuple(canonical.joint_names):
        issues.append(f"frames must contain every {canonical.id} joint in topology order")
        return issues
    unknown = sorted(set(meta.joints_provided) - set(canonical.joint_names))
    if unknown:
        issues.append(f"joints_provided lists joints that are not in {canonical.id}: {unknown}")
    if frames.n_frames != meta.n_frames:
        issues.append(f"frames have {frames.n_frames} rows but the record says n_frames={meta.n_frames}")
    provided = set(meta.joints_provided)
    for j, name in enumerate(frames.joint_names):
        if name in provided:
            continue
        if not np.all(np.isnan(frames.positions[:, j, :])) or not np.all(np.isnan(frames.confidence[:, j])):
            issues.append(f"joint {name!r} has values but is not listed in joints_provided (never fill unmapped joints)")
    return issues


def write_frames(path: str | os.PathLike[str], frames: FrameSet, meta: RecordingMeta) -> Path:
    """Validate and write canonical frames for the recording described by ``meta``."""
    path = Path(path)
    issues = frames.validate() + check_frames_against_meta(frames, meta)
    if issues:
        raise SchemaValidationError(f"frames for {meta.recording_id}", issues)
    table = pa.Table.from_pandas(frames.to_dataframe(), preserve_index=False)
    info = _record_info(meta, "frames", topology=frames.topology, joint_names=list(frames.joint_names))
    _atomic_write_table(_with_metadata(table, info), path)
    return path


def read_frames(path: str | os.PathLike[str]) -> FrameSet:
    """Read canonical frames (validated). Raises :class:`SchemaValidationError` on invalid content."""
    path = Path(path)
    info = read_file_metadata(path)
    _check_kind(info, "frames", path)
    df = pq.read_table(path).to_pandas()
    frames = FrameSet.from_dataframe(df, topology=str(info["topology"]), joint_names=info["joint_names"])
    issues = frames.validate()
    if issues:
        raise SchemaValidationError(str(path), issues)
    return frames


# -------------------------------------------------------------------------------------------- original


def validate_original_df(df: pd.DataFrame) -> list[str]:
    """Originals keep source columns as provided but need a time base: ``t`` (s) or ``frame`` (index)."""
    issues: list[str] = []
    if not all(isinstance(c, str) for c in df.columns):
        issues.append("column names must be strings")
    if len(set(df.columns)) != len(df.columns):
        issues.append("duplicate column names")
    if "t" in df.columns:
        issues += _strictly_increasing_issues(df["t"].to_numpy(dtype=np.float64, na_value=np.nan), "t")
    elif "frame" in df.columns:
        if not pd.api.types.is_integer_dtype(df["frame"]):
            issues.append("'frame' column must be integer")
        else:
            frame = df["frame"].to_numpy()
            if frame.size and frame.min() < 0:
                issues.append("'frame' must be >= 0")
            issues += _strictly_increasing_issues(frame.astype(np.float64), "frame")
    else:
        issues.append("original table needs a 't' (seconds) or 'frame' (integer index) column")
    return issues + _numeric_inf_issues(df)


def write_original(
    path: str | os.PathLike[str],
    df: pd.DataFrame,
    meta: RecordingMeta,
    *,
    units: str,
    description: str,
) -> Path:
    """Write the original representation (source joints/markers, unmodified values) for traceability."""
    path = Path(path)
    issues = validate_original_df(df)
    if not units.strip() or not description.strip():
        issues.append("units and description are required for original tables")
    if issues:
        raise SchemaValidationError(f"original table for {meta.recording_id}", issues)
    table = pa.Table.from_pandas(df, preserve_index=False)
    info = _record_info(meta, "original", source_topology=meta.topology, units=units, description=description)
    _atomic_write_table(_with_metadata(table, info), path)
    return path


def read_original(path: str | os.PathLike[str]) -> tuple[pd.DataFrame, dict[str, Any]]:
    path = Path(path)
    info = read_file_metadata(path)
    _check_kind(info, "original", path)
    df = pq.read_table(path).to_pandas()
    issues = validate_original_df(df)
    if issues:
        raise SchemaValidationError(str(path), issues)
    return df, info


# ------------------------------------------------------------------------------------------- reference


def validate_reference_df(df: pd.DataFrame, meta: RecordingMeta) -> list[str]:
    """Reference tables: ``t`` + exactly the columns of the channels declared in ``meta``."""
    issues: list[str] = []
    if "t" not in df.columns:
        return ["reference table needs a 't' column (seconds)"]
    issues += _strictly_increasing_issues(df["t"].to_numpy(dtype=np.float64, na_value=np.nan), "t")
    expected: set[str] = set()
    for channel in meta.reference_measurements:
        scalar = channel.name in df.columns
        vector = [f"{channel.name}_{a}" for a in ("x", "y", "z")]
        has_vector = all(c in df.columns for c in vector)
        if scalar == has_vector:
            issues.append(f"channel {channel.name!r} needs either column '{channel.name}' or its _x/_y/_z columns")
        expected.update([channel.name] if scalar else vector)
    undeclared = sorted(set(df.columns) - expected - {"t"})
    if undeclared:
        issues.append(f"columns not declared in reference_measurements: {undeclared[:8]}")
    if not meta.reference_measurements:
        issues.append("record declares no reference_measurements")
    return issues + _numeric_inf_issues(df)


def write_reference(path: str | os.PathLike[str], df: pd.DataFrame, meta: RecordingMeta) -> Path:
    path = Path(path)
    issues = validate_reference_df(df, meta)
    if issues:
        raise SchemaValidationError(f"reference table for {meta.recording_id}", issues)
    table = pa.Table.from_pandas(df, preserve_index=False)
    channels = [c.model_dump(mode="json") for c in meta.reference_measurements]
    _atomic_write_table(_with_metadata(table, _record_info(meta, "reference", channels=channels)), path)
    return path


def read_reference(path: str | os.PathLike[str]) -> tuple[pd.DataFrame, dict[str, Any]]:
    path = Path(path)
    info = read_file_metadata(path)
    _check_kind(info, "reference", path)
    df = pq.read_table(path).to_pandas()
    issues = _strictly_increasing_issues(df["t"].to_numpy(dtype=np.float64, na_value=np.nan), "t") if "t" in df else ["missing 't'"]
    if issues:
        raise SchemaValidationError(str(path), issues)
    return df, info


# ------------------------------------------------------------------------------------------ recordings


def write_recordings(path: str | os.PathLike[str], metas: Iterable[RecordingMeta]) -> Path:
    """Write ``recordings.parquet`` (one row per recording, all from the same dataset)."""
    path = Path(path)
    metas = list(metas)
    issues: list[str] = []
    if not metas:
        issues.append("no recordings")
    dataset_ids = {m.dataset_id for m in metas}
    if len(dataset_ids) > 1:
        issues.append(f"recordings.parquet holds one dataset; found {sorted(dataset_ids)}")
    seen: dict[str, str] = {}
    for m in metas:
        key = m.recording_id.lower()  # Windows file systems are case-insensitive
        if key in seen:
            issues.append(f"duplicate recording_id {m.recording_id!r} (case-insensitive match with {seen[key]!r})")
        seen[key] = m.recording_id
        if m.schema_version != SCHEMA_VERSION:
            issues.append(f"{m.recording_id}: written records must use schema {SCHEMA_VERSION}, got {m.schema_version}")
    if issues:
        raise SchemaValidationError(str(path), issues)
    rows = []
    for m in metas:
        row = {col: getattr(m, col) for col in RECORDING_SUMMARY_COLUMNS}
        row["meta_json"] = m.model_dump_json()
        rows.append(row)
    df = pd.DataFrame(rows, columns=[*RECORDING_SUMMARY_COLUMNS, "meta_json"])
    df["frame_rate"] = df["frame_rate"].astype("float64")
    table = pa.Table.from_pandas(df, preserve_index=False)
    info = {"kind": "recordings", "schema_version": SCHEMA_VERSION, "dataset_id": metas[0].dataset_id, "n_recordings": len(metas)}
    _atomic_write_table(_with_metadata(table, info), path)
    return path


def read_recordings(path: str | os.PathLike[str]) -> list[RecordingMeta]:
    """Read and re-validate every record of ``recordings.parquet``."""
    path = Path(path)
    info = read_file_metadata(path)
    _check_kind(info, "recordings", path)
    df = pq.read_table(path, columns=["meta_json"]).to_pandas()
    return [RecordingMeta.model_validate_json(s) for s in df["meta_json"]]


def read_recordings_table(path: str | os.PathLike[str]) -> pd.DataFrame:
    """Summary columns only (fast filtering without parsing every record)."""
    path = Path(path)
    info = read_file_metadata(path)
    _check_kind(info, "recordings", path)
    return pq.read_table(path, columns=list(RECORDING_SUMMARY_COLUMNS)).to_pandas()
