"""Dataset manifests and content hashes (docs/ML_ARCHITECTURE.md §2).

- ``raw/<dataset_id>/<version>/MANIFEST.json`` (:class:`DatasetManifest`): source URLs, sha256 and size
  of every original file, licence id, licence acceptance and ``acquired_at``. Written by acquisition
  (ml-ingest) through :func:`build_manifest` + :func:`write_manifest`; checked with :func:`verify_manifest`.
- :func:`hash_processed_dataset`: a deterministic digest of a processed dataset folder, recorded in run
  metadata so every trained model points at the exact data it saw.
"""

from __future__ import annotations

import hashlib
import os
import re
import tempfile
from collections.abc import Mapping, Sequence
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

from moveguard_ml.paths import ensure_dir
from moveguard_ml.schema.models import SourceFile
from moveguard_ml.schema.version import SCHEMA_VERSION, is_compatible

__all__ = [
    "MANIFEST_NAME",
    "DatasetManifest",
    "LicenceAcceptance",
    "ManifestFile",
    "ProcessedDatasetDigest",
    "build_manifest",
    "hash_processed_dataset",
    "manifest_summary",
    "read_manifest",
    "sha256_file",
    "verify_manifest",
    "write_manifest",
]

MANIFEST_NAME = "MANIFEST.json"
_CHUNK = 1 << 20


def sha256_file(path: str | os.PathLike[str]) -> str:
    """Streaming sha256 of a file (constant memory)."""
    digest = hashlib.sha256()
    with open(path, "rb") as fh:
        while chunk := fh.read(_CHUNK):
            digest.update(chunk)
    return digest.hexdigest()


class ManifestFile(SourceFile):
    """One original file. ``path`` is relative to the raw dataset version folder."""

    size_bytes: int = Field(ge=0)
    source_url: str | None = None
    published_checksum: str | None = Field(
        default=None, description="Checksum published by the source, e.g. 'md5:1b5e…' (verified at download)."
    )

    @field_validator("published_checksum")
    @classmethod
    def check_published(cls, v: str | None) -> str | None:
        if v is not None and not re.fullmatch(r"(md5|sha1|sha256|sha512):[0-9a-f]+", v.lower()):
            raise ValueError("published_checksum must look like 'md5:<hex>' or 'sha256:<hex>'")
        return v.lower() if v else v


class LicenceAcceptance(BaseModel):
    """Recorded acceptance of a dataset licence (e.g. ``--accept-licence <licence_id>``)."""

    model_config = ConfigDict(extra="forbid")

    licence_id: str = Field(min_length=1)
    accepted_at: datetime
    accepted_by: str = Field(min_length=1, description="Pseudonymous operator id or role, never an email.")
    note: str | None = None


class DatasetManifest(BaseModel):
    """``raw/<dataset_id>/<version>/MANIFEST.json``."""

    model_config = ConfigDict(extra="forbid")

    schema_version: str = SCHEMA_VERSION
    dataset_id: str = Field(pattern=r"^[a-z0-9][a-z0-9_]*$")
    dataset_version: str = Field(min_length=1)
    licence_id: str = Field(min_length=1)
    source_urls: list[str] = Field(default_factory=list)
    acquired_at: datetime
    acquisition_method: Literal["download", "manual_import", "synthetic"]
    licence_acceptance: LicenceAcceptance | None = None
    files: list[ManifestFile]
    total_bytes: int = Field(ge=0)
    notes: str | None = None

    @field_validator("schema_version")
    @classmethod
    def check_schema_version(cls, v: str) -> str:
        if not is_compatible(v):
            raise ValueError(f"manifest schema_version {v!r} is not compatible with {SCHEMA_VERSION}")
        return v

    @field_validator("acquired_at")
    @classmethod
    def check_aware(cls, v: datetime) -> datetime:
        if v.tzinfo is None:
            raise ValueError("acquired_at must be timezone-aware")
        return v

    @model_validator(mode="after")
    def check_files(self) -> DatasetManifest:
        paths = [f.path for f in self.files]
        if len(set(p.lower() for p in paths)) != len(paths):
            raise ValueError("manifest lists the same file twice (case-insensitive)")
        if MANIFEST_NAME in paths:
            raise ValueError("the manifest must not list itself")
        if sum(f.size_bytes for f in self.files) != self.total_bytes:
            raise ValueError("total_bytes does not equal the sum of file sizes")
        if self.acquisition_method != "synthetic" and not self.source_urls and not any(f.source_url for f in self.files):
            raise ValueError("source_urls (or per-file source_url) are required for acquired data")
        return self


def _iter_files(root: Path, exclude: Sequence[str]) -> list[Path]:
    files = []
    for dirpath, dirnames, filenames in os.walk(root):
        dirnames.sort()
        for name in sorted(filenames):
            full = Path(dirpath) / name
            rel = full.relative_to(root).as_posix()
            if rel in exclude or (name.startswith(".") and name.endswith(".tmp")):  # skip in-flight atomic writes
                continue
            files.append(full)
    return files


def build_manifest(
    root: str | os.PathLike[str],
    *,
    dataset_id: str,
    dataset_version: str,
    licence_id: str,
    source_urls: Sequence[str] = (),
    acquisition_method: Literal["download", "manual_import", "synthetic"] = "download",
    file_urls: Mapping[str, str] | None = None,
    published_checksums: Mapping[str, str] | None = None,
    licence_acceptance: LicenceAcceptance | None = None,
    acquired_at: datetime | None = None,
    notes: str | None = None,
) -> DatasetManifest:
    """Hash every file under ``root`` (except ``MANIFEST.json``) and build a manifest."""
    root = Path(root)
    if not root.is_dir():
        raise FileNotFoundError(f"raw dataset folder does not exist: {root}")
    file_urls = dict(file_urls or {})
    published = dict(published_checksums or {})
    entries = []
    for full in _iter_files(root, exclude=(MANIFEST_NAME,)):
        rel = full.relative_to(root).as_posix()
        entries.append(
            ManifestFile(
                path=rel,
                sha256=sha256_file(full),
                size_bytes=full.stat().st_size,
                source_url=file_urls.get(rel),
                published_checksum=published.get(rel),
            )
        )
    return DatasetManifest(
        dataset_id=dataset_id,
        dataset_version=dataset_version,
        licence_id=licence_id,
        source_urls=list(source_urls),
        acquired_at=acquired_at or datetime.now(timezone.utc),
        acquisition_method=acquisition_method,
        licence_acceptance=licence_acceptance,
        files=entries,
        total_bytes=sum(e.size_bytes for e in entries),
        notes=notes,
    )


def write_manifest(manifest: DatasetManifest, path: str | os.PathLike[str]) -> Path:
    """Atomically write ``manifest`` as JSON."""
    path = Path(path)
    ensure_dir(path.parent)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(manifest.model_dump_json(indent=2))
            fh.write("\n")
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return path


def read_manifest(path: str | os.PathLike[str]) -> DatasetManifest:
    return DatasetManifest.model_validate_json(Path(path).read_text(encoding="utf-8"))


def verify_manifest(manifest: DatasetManifest, root: str | os.PathLike[str], *, check_hashes: bool = True) -> list[str]:
    """Compare a manifest with the files on disk. Returns problems (empty list = verified)."""
    root = Path(root)
    problems: list[str] = []
    listed = {f.path for f in manifest.files}
    for entry in manifest.files:
        full = root / entry.path
        if not full.is_file():
            problems.append(f"missing file: {entry.path}")
            continue
        size = full.stat().st_size
        if size != entry.size_bytes:
            problems.append(f"size mismatch: {entry.path} ({size} bytes on disk, {entry.size_bytes} in manifest)")
        elif check_hashes and sha256_file(full) != entry.sha256:
            problems.append(f"sha256 mismatch: {entry.path}")
    if root.is_dir():
        for full in _iter_files(root, exclude=(MANIFEST_NAME,)):
            rel = full.relative_to(root).as_posix()
            if rel not in listed:
                problems.append(f"file not in manifest: {rel}")
    return problems


class ProcessedDatasetDigest(BaseModel):
    """Deterministic content digest of a processed dataset folder (for run records)."""

    model_config = ConfigDict(extra="forbid")

    root_name: str
    schema_version: str
    n_files: int
    total_bytes: int
    digest: str = Field(description="sha256 over sorted 'relative_path<TAB>sha256' lines.")
    files: dict[str, str] = Field(description="relative POSIX path -> sha256")
    computed_at: datetime


def hash_processed_dataset(
    root: str | os.PathLike[str], *, include: Sequence[str] = ("*.parquet", "*.json"), schema_version: str | None = None
) -> ProcessedDatasetDigest:
    """Hash every matching file under ``root`` and combine the hashes in path order.

    The digest changes when any file's content, name or presence changes, and is independent of file
    timestamps and of the absolute location of ``root``.
    """
    root = Path(root)
    if not root.is_dir():
        raise FileNotFoundError(f"processed dataset folder does not exist: {root}")
    files: dict[str, str] = {}
    total = 0
    for full in _iter_files(root, exclude=()):
        if not any(full.match(pattern) for pattern in include):
            continue
        rel = full.relative_to(root).as_posix()
        files[rel] = sha256_file(full)
        total += full.stat().st_size
    lines = "".join(f"{rel}\t{files[rel]}\n" for rel in sorted(files))
    return ProcessedDatasetDigest(
        root_name=root.name,
        schema_version=schema_version or root.name,
        n_files=len(files),
        total_bytes=total,
        digest=hashlib.sha256(lines.encode("utf-8")).hexdigest(),
        files=dict(sorted(files.items())),
        computed_at=datetime.now(timezone.utc),
    )


def manifest_summary(manifest: DatasetManifest) -> dict[str, object]:
    """Small JSON-able summary used by ``status`` output and run records."""
    return {
        "dataset_id": manifest.dataset_id,
        "dataset_version": manifest.dataset_version,
        "licence_id": manifest.licence_id,
        "n_files": len(manifest.files),
        "total_bytes": manifest.total_bytes,
        "acquired_at": manifest.acquired_at.isoformat(),
    }
