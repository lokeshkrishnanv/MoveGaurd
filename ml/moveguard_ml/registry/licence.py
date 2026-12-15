"""Licence policy enforced in code (docs/ML_ARCHITECTURE.md §0 principle 3).

Every experiment declares a purpose (``research`` or ``product``; ``redistribution`` is checked before
sharing data outside the project). For each dataset:

1. Unknown dataset id -> blocked (cannot be overridden).
2. Registry status ``blocked`` -> blocked (cannot be overridden; fix the registry entry with evidence).
3. Permission ``true`` for the purpose -> allowed (licence conditions and open ambiguities are reported).
4. Permission ``false`` or ``"unclear"`` -> blocked, unless the experiment config carries a
   ``licence_override`` block (who, when, justification; optionally limited to some datasets/purposes),
   which is then recorded in the result and must be stored with the run metadata.

The data loaders call :func:`require_permitted` / :func:`check_experiment_config` and refuse to run when
the result is not allowed.
"""

from __future__ import annotations

import os
import tempfile
from collections.abc import Iterable, Mapping
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import yaml
from pydantic import BaseModel, ConfigDict, Field, field_validator

from moveguard_ml.paths import ensure_dir
from moveguard_ml.registry.loader import load_registry, registry_file, registry_sha256
from moveguard_ml.registry.models import DatasetRegistry, DatasetStatus, Permission, Purpose, UnknownDatasetError

__all__ = [
    "POLICY_VERSION",
    "PURPOSES",
    "DatasetDecision",
    "LicenceCheckResult",
    "LicenceError",
    "LicenceOverride",
    "check_experiment_config",
    "check_permitted",
    "require_permitted",
    "write_licence_record",
]

POLICY_VERSION = "1"
PURPOSES: tuple[Purpose, ...] = ("research", "product", "redistribution")
LICENCE_RECORD_NAME = "licence_check.json"


class LicenceError(PermissionError):
    """Raised when a licence check does not allow the requested use."""

    def __init__(self, result: LicenceCheckResult) -> None:
        self.result = result
        super().__init__("\n".join(result.summary_lines()))


class LicenceOverride(BaseModel):
    """Explicit, recorded exception to the licence policy (``licence_override`` block of a config)."""

    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)

    who: str = Field(min_length=2, description="Person (or role) taking responsibility.")
    when: date = Field(description="Date of the decision (ISO, e.g. 2026-12-15).")
    justification: str = Field(min_length=20, description="Why the use is permitted, e.g. written permission ref.")
    datasets: list[str] | None = Field(default=None, description="Limit to these datasets (default: all blocked).")
    purposes: list[Purpose] | None = Field(default=None, description="Limit to these purposes (default: any).")
    reference: str | None = Field(default=None, description="Pointer to the evidence (agreement id, email date).")

    @field_validator("when", mode="before")
    @classmethod
    def check_when(cls, v: Any) -> Any:
        if isinstance(v, datetime):
            return v.date()
        return v

    def covers(self, dataset_id: str, purpose: Purpose) -> bool:
        return (self.datasets is None or dataset_id in self.datasets) and (
            self.purposes is None or purpose in self.purposes
        )


class DatasetDecision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    dataset_id: str
    purpose: Purpose
    allowed: bool
    overridden: bool = False
    permission: Permission | None = None
    licence_id: str | None = None
    status: DatasetStatus | None = None
    reasons: list[str] = Field(default_factory=list)
    conditions: list[str] = Field(default_factory=list)
    warnings: list[str] = Field(default_factory=list)


class LicenceCheckResult(BaseModel):
    """Outcome of a licence check; store :meth:`to_run_metadata` with every run."""

    model_config = ConfigDict(extra="forbid")

    policy_version: str = POLICY_VERSION
    purpose: Purpose
    allowed: bool
    decisions: list[DatasetDecision]
    override: LicenceOverride | None = None
    override_applied: bool = False
    checked_at: datetime
    registry_version: str
    registry_sha256: str

    def blocked(self) -> list[DatasetDecision]:
        return [d for d in self.decisions if not d.allowed]

    def to_run_metadata(self) -> dict[str, Any]:
        return self.model_dump(mode="json")

    def summary_lines(self) -> list[str]:
        verdict = "ALLOWED" if self.allowed else "BLOCKED"
        lines = [f"Licence check for purpose '{self.purpose}': {verdict} (policy v{self.policy_version}, registry {self.registry_version})"]
        for d in self.decisions:
            state = "allowed" + (" (override)" if d.overridden else "") if d.allowed else "blocked"
            lines.append(f"  - {d.dataset_id}: {state}; permission={d.permission!r}, licence={d.licence_id}")
            lines.extend(f"      reason: {r}" for r in d.reasons)
            lines.extend(f"      condition: {c}" for c in d.conditions)
            lines.extend(f"      warning: {w}" for w in d.warnings)
        return lines


def _normalise_ids(dataset_ids: str | Iterable[str]) -> list[str]:
    ids = [dataset_ids] if isinstance(dataset_ids, str) else list(dataset_ids)
    seen: dict[str, None] = {}
    for i in ids:
        if not isinstance(i, str) or not i.strip():
            raise ValueError(f"dataset ids must be non-empty strings, got {i!r}")
        seen.setdefault(i.strip(), None)
    if not seen:
        raise ValueError("at least one dataset id is required")
    return list(seen)


def check_permitted(
    dataset_ids: str | Iterable[str],
    purpose: str,
    *,
    override: LicenceOverride | Mapping[str, Any] | None = None,
    registry: DatasetRegistry | None = None,
    registry_path: Path | None = None,
) -> LicenceCheckResult:
    """Check whether ``dataset_ids`` may be used for ``purpose``. Never raises for a blocked result."""
    if purpose not in PURPOSES:
        raise ValueError(f"purpose must be one of {PURPOSES}, got {purpose!r}")
    ids = _normalise_ids(dataset_ids)
    reg = registry or load_registry(registry_path)
    ov = LicenceOverride.model_validate(override) if isinstance(override, Mapping) else override
    if ov is not None and ov.datasets is not None:
        stray = sorted(set(ov.datasets) - set(ids))
        if stray:
            raise ValueError(f"licence_override lists datasets that are not part of this check: {stray}")

    decisions: list[DatasetDecision] = []
    applied = False
    for dataset_id in ids:
        try:
            entry = reg.get(dataset_id)
        except UnknownDatasetError:
            decisions.append(
                DatasetDecision(
                    dataset_id=dataset_id,
                    purpose=purpose,  # type: ignore[arg-type]
                    allowed=False,
                    reasons=["not in the dataset registry (moveguard_ml/registry/datasets.yaml); add a verified entry first"],
                )
            )
            continue
        permission = entry.permission(purpose)  # type: ignore[arg-type]
        decision = DatasetDecision(
            dataset_id=dataset_id,
            purpose=purpose,  # type: ignore[arg-type]
            allowed=False,
            permission=permission,
            licence_id=entry.licence.id,
            status=entry.status,
            conditions=list(entry.licence_conditions),
            warnings=list(entry.ambiguities),
        )
        if entry.status == "blocked":
            decision.reasons.append(
                f"registry status is 'blocked': {entry.status_note} An override cannot unblock this; update the "
                "registry entry with the new evidence instead."
            )
        elif permission is True:
            decision.allowed = True
            decision.reasons.append(f"{purpose} use permitted: {entry.permitted.basis}")
        else:
            label = "not permitted" if permission is False else "unclear (no licence grants it)"
            decision.reasons.append(f"{purpose} use is {label}: {entry.permitted.basis}")
            if ov is not None and ov.covers(dataset_id, purpose):  # type: ignore[arg-type]
                decision.allowed = True
                decision.overridden = True
                applied = True
                decision.reasons.append(
                    f"allowed by licence_override (who: {ov.who}; when: {ov.when.isoformat()}; justification: {ov.justification})"
                )
        decisions.append(decision)

    path = registry_path or registry_file()
    return LicenceCheckResult(
        purpose=purpose,  # type: ignore[arg-type]
        allowed=all(d.allowed for d in decisions),
        decisions=decisions,
        override=ov,
        override_applied=applied,
        checked_at=datetime.now(timezone.utc),
        registry_version=reg.registry_version,
        registry_sha256=registry_sha256(path) if registry is None or registry_path is not None else "in-memory",
    )


def require_permitted(
    dataset_ids: str | Iterable[str],
    purpose: str,
    *,
    override: LicenceOverride | Mapping[str, Any] | None = None,
    registry: DatasetRegistry | None = None,
) -> LicenceCheckResult:
    """Like :func:`check_permitted` but raises :class:`LicenceError` when anything is blocked."""
    result = check_permitted(dataset_ids, purpose, override=override, registry=registry)
    if not result.allowed:
        raise LicenceError(result)
    return result


def _config_datasets(config: Mapping[str, Any]) -> list[str]:
    raw = config.get("datasets")
    if raw is None and isinstance(config.get("data"), Mapping):
        raw = config["data"].get("datasets")
    if not raw:
        raise ValueError("experiment config must list its datasets ('datasets' or 'data.datasets')")
    ids = []
    for item in raw:
        if isinstance(item, str):
            ids.append(item)
        elif isinstance(item, Mapping) and isinstance(item.get("id"), str):
            ids.append(item["id"])
        else:
            raise ValueError(f"cannot read a dataset id from {item!r} (use a string or a mapping with 'id')")
    return ids


def check_experiment_config(
    config: Mapping[str, Any] | str | os.PathLike[str], *, registry: DatasetRegistry | None = None
) -> LicenceCheckResult:
    """Licence check for an experiment config (mapping or YAML path): ``purpose``, datasets, override."""
    if not isinstance(config, Mapping):
        with open(config, encoding="utf-8") as fh:
            loaded = yaml.safe_load(fh)
        if not isinstance(loaded, Mapping):
            raise ValueError(f"{config}: experiment config must be a YAML mapping")
        config = loaded
    purpose = config.get("purpose")
    if purpose not in ("research", "product"):
        raise ValueError(f"experiment config 'purpose' must be 'research' or 'product', got {purpose!r}")
    return check_permitted(
        _config_datasets(config), purpose, override=config.get("licence_override"), registry=registry
    )


def write_licence_record(result: LicenceCheckResult, run_dir: str | os.PathLike[str]) -> Path:
    """Write ``licence_check.json`` into a run directory (atomic)."""
    path = Path(run_dir) / LICENCE_RECORD_NAME
    ensure_dir(path.parent)
    fd, tmp = tempfile.mkstemp(prefix=f".{path.name}.", suffix=".tmp", dir=path.parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            fh.write(result.model_dump_json(indent=2))
            fh.write("\n")
        os.replace(tmp, path)
    except BaseException:
        Path(tmp).unlink(missing_ok=True)
        raise
    return path
