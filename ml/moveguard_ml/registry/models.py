"""Typed model of ``registry/datasets.yaml`` (one entry per dataset / Stanford sub-dataset).

Values come only from the verified dossiers in ``docs/datasets/``. Unknowns are explicit: ``null`` for
numbers that could not be verified (with a note), ``"unclear"`` for permissions that no licence grants.
"""

from __future__ import annotations

import re
from datetime import date
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StrictBool, field_validator, model_validator

__all__ = [
    "Access",
    "AccessType",
    "Collection",
    "DatasetEntry",
    "DatasetRegistry",
    "DatasetStatus",
    "Licence",
    "Modality",
    "ModalityKind",
    "Participants",
    "Permission",
    "Permissions",
    "Purpose",
    "Size",
    "UnknownDatasetError",
]

Permission = StrictBool | Literal["unclear"]
Purpose = Literal["research", "product", "redistribution"]
DatasetStatus = Literal["not_acquired", "acquired", "adapted", "blocked"]
AccessType = Literal["direct", "registration", "request", "unavailable"]
ModalityKind = Literal[
    "rgb_video",
    "depth_video",
    "skeleton_kinect_v1",
    "skeleton_kinect_v2",
    "mocap_markers",
    "mocap_joint_centres",
    "mocap_kinematics",
    "opensim_models",
    "opensim_kinematics",
    "video_keypoints_3d",
    "synthetic_keypoints",
    "force_plates",
    "emg",
    "imu",
    "events",
    "camera_calibration",
    "photogrammetry",
    "clinical_scores",
    "quality_scores",
    "timed_function_tests",
    "participant_metadata",
    "features",
]

_ID = re.compile(r"^[a-z0-9][a-z0-9_]*$")


class UnknownDatasetError(KeyError):
    """A dataset id that is not in the registry."""


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, str_strip_whitespace=True)


class Access(_Strict):
    type: AccessType
    steps: list[str] = Field(min_length=1)
    conditions: str = Field(min_length=1)


class Licence(_Strict):
    id: str = Field(min_length=1, description="SPDX id where one exists, else a LicenseRef-/none- id.")
    name: str = Field(min_length=1)
    url: str | None = None
    key_terms: list[str] = Field(min_length=1, description="Verbatim quotes from the licence/terms (dossier §4).")


class Permissions(_Strict):
    research: Permission
    product: Permission = Field(description="Training/using models in the commercial MoveGuard product.")
    redistribution: Permission
    basis: str = Field(min_length=1, description="Why, with the dossier section.")


class Modality(_Strict):
    kind: ModalityKind
    detail: str = Field(min_length=1)


class Participants(_Strict):
    count: int | None = Field(default=None, ge=0)
    description: str = Field(min_length=1)


class Size(_Strict):
    download_bytes: int | None = Field(default=None, ge=0, description="Bytes of the files to download.")
    uncompressed_bytes: int | None = Field(default=None, ge=0)
    note: str = Field(min_length=1)


class DatasetEntry(_Strict):
    id: str
    name: str = Field(min_length=1)
    collection: str | None = None
    listed_on_collection_page: bool | None = None
    version: str | None = None
    citation: str = Field(min_length=1)
    dataset_citation: str | None = None
    article_doi: str | None = None
    dataset_doi: str | None = None
    official_urls: list[str] = Field(min_length=1)
    access: Access
    licence: Licence
    permitted: Permissions
    licence_conditions: list[str] = Field(default_factory=list)
    ambiguities: list[str] = Field(default_factory=list, description="Open licence/consent questions.")
    modalities: list[Modality] = Field(min_length=1)
    absent_modalities: list[str] = Field(default_factory=list)
    participants: Participants
    activities: list[str] = Field(min_length=1)
    recordings: str = Field(min_length=1)
    annotations: list[str] = Field(min_length=1)
    size: Size
    status: DatasetStatus
    status_note: str = Field(min_length=1)
    dossier: str = Field(pattern=r"^docs/datasets/[a-z0-9_]+\.md$")
    moveguard_use: str = Field(min_length=1)
    spec_corrections: list[str] = Field(default_factory=list)

    @field_validator("id")
    @classmethod
    def check_id(cls, v: str) -> str:
        if not _ID.fullmatch(v):
            raise ValueError(f"dataset id {v!r} must be lowercase letters, digits and '_'")
        return v

    @field_validator("article_doi", "dataset_doi")
    @classmethod
    def check_doi(cls, v: str | None) -> str | None:
        if v is not None and not re.fullmatch(r"10\.\d{4,9}/\S+", v):
            raise ValueError(f"{v!r} is not a bare DOI (expected '10.xxxx/...')")
        return v

    @field_validator("official_urls")
    @classmethod
    def check_urls(cls, v: list[str]) -> list[str]:
        bad = [u for u in v if not re.match(r"^https?://", u)]
        if bad:
            raise ValueError(f"official_urls must be http(s) URLs: {bad}")
        return v

    def permission(self, purpose: Purpose) -> Permission:
        return getattr(self.permitted, purpose)


class Collection(_Strict):
    id: str
    name: str = Field(min_length=1)
    url: str = Field(pattern=r"^https?://")
    notes: str = Field(min_length=1)
    members: list[str] = Field(min_length=1)


class DatasetRegistry(_Strict):
    registry_version: str = Field(min_length=1)
    updated: date
    purposes: dict[Purpose, str]
    collections: list[Collection] = Field(default_factory=list)
    datasets: list[DatasetEntry] = Field(min_length=1)

    @model_validator(mode="after")
    def check_consistency(self) -> DatasetRegistry:
        ids = [d.id for d in self.datasets]
        dupes = sorted({i for i in ids if ids.count(i) > 1})
        if dupes:
            raise ValueError(f"duplicate dataset ids: {dupes}")
        collection_ids = {c.id for c in self.collections}
        for c in self.collections:
            unknown = sorted(set(c.members) - set(ids))
            if unknown:
                raise ValueError(f"collection {c.id!r} lists unknown datasets: {unknown}")
        for d in self.datasets:
            if d.collection is not None and d.collection not in collection_ids:
                raise ValueError(f"dataset {d.id!r} refers to unknown collection {d.collection!r}")
        if set(self.purposes) != {"research", "product", "redistribution"}:
            raise ValueError("purposes must define research, product and redistribution")
        return self

    def ids(self) -> list[str]:
        return [d.id for d in self.datasets]

    def get(self, dataset_id: str) -> DatasetEntry:
        for d in self.datasets:
            if d.id == dataset_id:
                return d
        raise UnknownDatasetError(f"dataset {dataset_id!r} is not in the registry (known: {', '.join(self.ids())})")
