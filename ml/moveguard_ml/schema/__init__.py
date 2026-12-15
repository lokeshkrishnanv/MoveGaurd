"""Unified dataset schema: pydantic models, frame container, Parquet IO, manifests, JSON Schema export.

``moveguard_ml.schema.io`` (pandas/pyarrow) is imported lazily so light users (CLI, registry) stay fast:
``from moveguard_ml.schema import write_frames`` still works.
"""

from __future__ import annotations

from typing import Any

from moveguard_ml.schema.frames import FrameSet, frame_columns, validate_frame_arrays
from moveguard_ml.schema.manifest import (
    MANIFEST_NAME,
    DatasetManifest,
    LicenceAcceptance,
    ManifestFile,
    ProcessedDatasetDigest,
    build_manifest,
    hash_processed_dataset,
    manifest_summary,
    read_manifest,
    sha256_file,
    verify_manifest,
    write_manifest,
)
from moveguard_ml.schema.models import (
    Conditions,
    DatasetSource,
    DeviationLabel,
    LicenceInformation,
    PhaseSegment,
    QualityLabel,
    RecordingMeta,
    ReferenceChannel,
    SourceFile,
)
from moveguard_ml.schema.version import SCHEMA_VERSION, is_compatible

_IO_NAMES = {
    "SchemaValidationError",
    "check_frames_against_meta",
    "read_file_metadata",
    "read_frames",
    "read_original",
    "read_recordings",
    "read_recordings_table",
    "read_reference",
    "write_frames",
    "write_original",
    "write_recordings",
    "write_reference",
}

__all__ = [
    "MANIFEST_NAME",
    "SCHEMA_VERSION",
    "Conditions",
    "DatasetManifest",
    "DatasetSource",
    "DeviationLabel",
    "FrameSet",
    "LicenceAcceptance",
    "LicenceInformation",
    "ManifestFile",
    "PhaseSegment",
    "ProcessedDatasetDigest",
    "QualityLabel",
    "RecordingMeta",
    "ReferenceChannel",
    "SourceFile",
    "build_manifest",
    "frame_columns",
    "hash_processed_dataset",
    "is_compatible",
    "manifest_summary",
    "read_manifest",
    "sha256_file",
    "validate_frame_arrays",
    "verify_manifest",
    "write_manifest",
    *sorted(_IO_NAMES),
]


def __getattr__(name: str) -> Any:
    if name in _IO_NAMES:
        from moveguard_ml.schema import io

        return getattr(io, name)
    raise AttributeError(f"module 'moveguard_ml.schema' has no attribute {name!r}")
