"""Unified dataset schema version.

Bump the major part for incompatible changes (readers refuse other majors), the minor part for
backwards-compatible additions. Processed data lives under ``processed/<dataset_id>/<SCHEMA_VERSION>/``
so different versions never mix.
"""

from __future__ import annotations

SCHEMA_VERSION = "1.0.0"


def schema_major(version: str) -> int:
    """Major component of a ``MAJOR.MINOR.PATCH`` schema version (``ValueError`` if malformed)."""
    parts = version.split(".")
    if len(parts) != 3 or not all(p.isdigit() for p in parts):
        raise ValueError(f"malformed schema version {version!r}; expected MAJOR.MINOR.PATCH")
    return int(parts[0])


def is_compatible(version: str) -> bool:
    """True when data written with ``version`` can be read by this code (same major version)."""
    try:
        return schema_major(version) == schema_major(SCHEMA_VERSION)
    except ValueError:
        return False
