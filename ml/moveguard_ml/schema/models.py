"""Unified dataset schema: recording-level metadata (docs/ML_ARCHITECTURE.md §3, AI_TRAINING_SPEC §4).

Rules encoded here:
- Optional fields stay empty when a dataset does not provide them. Nothing is invented to make datasets
  look compatible (missing labels are absent, missing joints are listed as not provided).
- Labels carry their provenance: who produced them (``rater_type``) and through which channel
  (``source``). Automatic heuristics are never ground truth: they may only appear as phase segments with
  ``source="automatic"`` (suggestions), never as quality or deviation labels.
- Quality labels keep their original scale; a normalised value is allowed only with a documented note.
- Every record points back to its raw source files (sha256), dataset version, licence, preprocessing
  version and code version. Synthetic records (pipeline tests only) must say so and name their generator.
"""

from __future__ import annotations

import math
import re
from datetime import datetime
from typing import Literal

from pydantic import (
    BaseModel,
    ConfigDict,
    Field,
    StrictBool,
    StrictFloat,
    StrictInt,
    StrictStr,
    ValidationInfo,
    field_validator,
    model_validator,
)

from moveguard_ml.paths import safe_component
from moveguard_ml.schema.version import SCHEMA_VERSION, is_compatible

__all__ = [
    "AnnotationSource",
    "CameraAngle",
    "Conditions",
    "DatasetSource",
    "DeviationLabel",
    "FrameSpace",
    "LicenceInformation",
    "Permission",
    "PhaseSegment",
    "PhaseSource",
    "QualityLabel",
    "RaterType",
    "RecordingFormat",
    "RecordingMeta",
    "ReferenceChannel",
    "Side",
    "SourceFile",
]

# ``True``/``False`` or the literal string "unclear". Strict, so strings such as "yes" are rejected.
Permission = StrictBool | Literal["unclear"]

RecordingFormat = Literal[
    "rgb_video",
    "depth_video",
    "skeleton_kinect_v1",
    "skeleton_kinect_v2",
    "mocap_markers",
    "mocap_kinematics",
    "mediapipe_landmarks",
    "video_keypoints_3d",
    "opensim_kinematics",
]
CameraAngle = Literal["frontal", "sagittal", "oblique", "multi", "unknown", "not_applicable"]
AnnotationSource = Literal["dataset_original", "moveguard_reviewer", "adjudicated"]
PhaseSource = Literal["dataset_original", "moveguard_reviewer", "adjudicated", "automatic"]
# Who produced a label. "performer_intent" = the participant deliberately performed a variant (e.g. UI-PRMD
# "incorrect" episodes); "instruction" = an instructed condition (e.g. OpenCap asymmetric squat);
# "algorithm" = scores computed by the dataset authors' algorithm (e.g. UI-PRMD Reduced Data scores).
RaterType = Literal[
    "clinician", "physiotherapist", "expert", "performer_intent", "instruction", "algorithm", "unknown"
]
Side = Literal["left", "right", "bilateral", "not_applicable", "unknown"]
# Canonical frames are metric 3D: metres, right-handed, +Y is the source's nominal up direction
# (gravity for lab mocap, the camera's up for MediaPipe world landmarks and Kinect). See topology/base.py.
FrameSpace = Literal["canonical_world_m"]

_DATASET_ID = re.compile(r"^[a-z0-9][a-z0-9_]*$")
_SNAKE = re.compile(r"^[a-z][a-z0-9_]*$")
_SCALE_ID = re.compile(r"^[a-z0-9_]+(\.[a-z0-9_]+)*$")
_SHA256 = re.compile(r"^[0-9a-f]{64}$")
_COLUMN = re.compile(r"^[A-Za-z0-9_.-]+$")


class _Model(BaseModel):
    model_config = ConfigDict(extra="forbid", validate_assignment=True, str_strip_whitespace=True)


def _check_unit_interval(value: float | None, what: str) -> float | None:
    if value is not None and not (0.0 <= value <= 1.0):
        raise ValueError(f"{what} must be in [0, 1], got {value}")
    return value


class PhaseSegment(_Model):
    """A movement phase ``[start_s, end_s)`` relative to the first frame (seconds)."""

    start_s: float = Field(ge=0, allow_inf_nan=False)
    end_s: float = Field(gt=0, allow_inf_nan=False)
    phase: str = Field(min_length=1, description="Phase name (snake_case recommended, e.g. 'descent').")
    phase_label_original: str | None = Field(default=None, description="Original label when renamed.")
    source: PhaseSource
    confidence: float | None = None

    @field_validator("confidence")
    @classmethod
    def check_confidence(cls, v: float | None) -> float | None:
        return _check_unit_interval(v, "confidence")

    @model_validator(mode="after")
    def check_ordered(self) -> PhaseSegment:
        if self.end_s <= self.start_s:
            raise ValueError(f"phase segment end_s ({self.end_s}) must be greater than start_s ({self.start_s})")
        return self

    @property
    def is_ground_truth(self) -> bool:
        """Automatic segments are suggestions only and must never be used as training labels."""
        return self.source != "automatic"


class QualityLabel(_Model):
    """A movement-quality label on its original scale (never pooled across incompatible scales)."""

    scale_id: str = Field(description="Dataset-qualified scale id, e.g. 'kimore.clinical_ts'.")
    scale_description: str = Field(min_length=1, description="Definition of the scale as documented.")
    scale_type: Literal["binary", "ordinal", "continuous", "categorical"]
    value: StrictBool | StrictInt | StrictFloat | StrictStr
    scale_min: float | None = Field(default=None, allow_inf_nan=False)
    scale_max: float | None = Field(default=None, allow_inf_nan=False)
    granularity: Literal["recording", "repetition", "segment"]
    segment_s: tuple[float, float] | None = Field(
        default=None, description="(start_s, end_s) of the rated repetition/segment within the recording."
    )
    source: AnnotationSource
    rater_type: RaterType
    annotation_confidence: float | None = None
    normalised_value: float | None = Field(
        default=None, description="Optional derived ordinal in [0, 1]; requires normalisation_note."
    )
    normalisation_note: str | None = None

    @field_validator("annotation_confidence", "normalised_value")
    @classmethod
    def check_unit_interval(cls, v: float | None, info: ValidationInfo) -> float | None:
        return _check_unit_interval(v, str(info.field_name))

    @field_validator("scale_id")
    @classmethod
    def check_scale_id(cls, v: str) -> str:
        if not _SCALE_ID.fullmatch(v):
            raise ValueError(f"scale_id {v!r} must be dot-separated lowercase identifiers, e.g. 'ui_prmd.score'")
        return v

    @model_validator(mode="after")
    def check_consistent(self) -> QualityLabel:
        if isinstance(self.value, float) and not math.isfinite(self.value):
            raise ValueError("quality value must be finite")
        numeric = isinstance(self.value, (int, float)) and not isinstance(self.value, bool)
        if numeric and self.scale_min is not None and self.value < self.scale_min:
            raise ValueError(f"quality value {self.value} is below scale_min {self.scale_min}")
        if numeric and self.scale_max is not None and self.value > self.scale_max:
            raise ValueError(f"quality value {self.value} is above scale_max {self.scale_max}")
        if self.scale_type == "binary" and not isinstance(self.value, (bool, int, str)):
            raise ValueError("binary scale values must be bool, int or str")
        if self.normalised_value is not None and not (self.normalisation_note or "").strip():
            raise ValueError("normalised_value requires a normalisation_note documenting the justification")
        if self.segment_s is not None and not (0 <= self.segment_s[0] < self.segment_s[1]):
            raise ValueError("segment_s must satisfy 0 <= start < end")
        return self


class DeviationLabel(_Model):
    """An observable deviation label from the MoveGuard taxonomy (genuine annotations only)."""

    tag: str = Field(description="Taxonomy id (packages/core/data/error_tags.json ids or status labels).")
    side: Side | None = None
    severity: str | None = Field(default=None, description="Severity on the annotation guide's scale.")
    evidence_s: list[float] = Field(default_factory=list, description="Times (s) where the deviation is visible.")
    source: AnnotationSource
    confidence: float | None = None
    annotators: list[str] = Field(default_factory=list, description="Pseudonymous reviewer ids.")
    note: str | None = None

    @field_validator("confidence")
    @classmethod
    def check_confidence(cls, v: float | None) -> float | None:
        return _check_unit_interval(v, "confidence")

    @field_validator("tag")
    @classmethod
    def check_tag(cls, v: str) -> str:
        if not _SNAKE.fullmatch(v):
            raise ValueError(f"deviation tag {v!r} must be a snake_case taxonomy id")
        return v

    @field_validator("evidence_s")
    @classmethod
    def check_evidence(cls, v: list[float]) -> list[float]:
        if any((not math.isfinite(t)) or t < 0 for t in v):
            raise ValueError("evidence_s times must be finite and >= 0")
        return v


class ReferenceChannel(_Model):
    """A reference measurement channel stored in ``reference/<recording_id>.parquet``.

    Columns are either exactly ``name`` (scalar channel) or ``name_x``/``name_y``/``name_z`` (vector).
    """

    name: str
    kind: Literal["joint_angle", "joint_centre", "marker", "force", "moment", "event", "com", "emg", "other"]
    units: str = Field(min_length=1)
    rate_hz: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    description: str = Field(min_length=1)
    source: str = Field(min_length=1, description="How it was produced, e.g. 'Visual3D joint centre'.")
    coordinate_frame: str | None = None

    @field_validator("name")
    @classmethod
    def check_name(cls, v: str) -> str:
        if not _COLUMN.fullmatch(v) or v == "t":
            raise ValueError(f"reference channel name {v!r} must be a column-safe identifier other than 't'")
        return v


class SourceFile(_Model):
    """A raw file a record was derived from, relative to ``raw/<dataset_id>/<version>/``."""

    path: str = Field(min_length=1, description="POSIX path relative to the raw dataset version folder.")
    sha256: str
    size_bytes: int | None = Field(default=None, ge=0)
    role: str | None = Field(default=None, description="e.g. 'kinect_positions', 'video_camera_00'.")

    @field_validator("path")
    @classmethod
    def check_relative(cls, v: str) -> str:
        if "\\" in v or v.startswith("/") or re.match(r"^[A-Za-z]:", v) or any(p in ("", ".", "..") for p in v.split("/")):
            raise ValueError(f"source file path {v!r} must be a clean relative POSIX path inside the raw folder")
        return v

    @field_validator("sha256")
    @classmethod
    def check_sha(cls, v: str) -> str:
        v = v.lower()
        if not _SHA256.fullmatch(v):
            raise ValueError("sha256 must be 64 lowercase hex characters")
        return v


class Conditions(_Model):
    """Recording conditions when known (never guessed)."""

    lighting: str | None = None
    clothing: str | None = None
    occlusion: str | None = None
    environment: str | None = None
    camera_distance_m: float | None = Field(default=None, gt=0, allow_inf_nan=False)
    camera_height_m: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    movement_speed: str | None = None
    notes: str | None = None


class DatasetSource(_Model):
    citation: str = Field(min_length=1)
    url: str | None = None
    article_doi: str | None = None
    dataset_doi: str | None = None


class LicenceInformation(_Model):
    """Licence id and permitted purposes, copied from the dataset registry when the record was written."""

    licence_id: str = Field(min_length=1)
    research: Permission
    product: Permission
    redistribution: Permission
    registry_version: str | None = None


class RecordingMeta(_Model):
    """One recording in a processed dataset (one row of ``recordings.parquet``)."""

    schema_version: str = SCHEMA_VERSION
    dataset_id: str
    dataset_version: str = Field(min_length=1)
    participant_id: str = Field(description="Pseudonymous: '<dataset_id>:<original participant id>'.")
    recording_id: str = Field(description="File-name-safe id, unique within the dataset (case-insensitive).")
    exercise_type: str | None = Field(default=None, description="Canonical exercise id (labels taxonomy).")
    exercise_label_original: str = Field(min_length=1)
    side: Side | None = None
    variant: str | None = None
    recording_format: RecordingFormat
    camera_angle: CameraAngle
    camera_angle_deg: float | None = Field(default=None, ge=-180, le=180, allow_inf_nan=False)
    frame_rate: float | None = Field(default=None, gt=0, allow_inf_nan=False, description="Nominal rate (Hz).")
    n_frames: int = Field(ge=0)
    duration_s: float = Field(ge=0, allow_inf_nan=False)
    image_size: tuple[int, int] | None = Field(default=None, description="(width, height) for video sources.")
    topology: str = Field(min_length=1, description="Source joint convention id (topology registry).")
    canonical_topology: str = "mediapipe33"
    frame_space: FrameSpace = "canonical_world_m"
    joints_provided: list[str] = Field(
        default_factory=list, description="Canonical joints the source genuinely provides (others are NaN)."
    )
    approximate_joints: list[str] = Field(
        default_factory=list, description="Subset of joints_provided filled by a documented approximation."
    )
    mapping_id: str | None = None
    mapping_version: str | None = None
    movement_phases: list[PhaseSegment] = Field(default_factory=list)
    annotation_source: AnnotationSource | None = None
    movement_quality_labels: list[QualityLabel] = Field(
        default_factory=list, description="One entry per original scale (e.g. TS, PO and CF for KIMORE)."
    )
    observable_deviation_labels: list[DeviationLabel] = Field(default_factory=list)
    annotation_confidence: float | None = None
    reference_measurements: list[ReferenceChannel] = Field(default_factory=list)
    dataset_source: DatasetSource
    licence_information: LicenceInformation
    source_files: list[SourceFile] = Field(default_factory=list)
    preprocessing_version: str = Field(min_length=1)
    code_version: str = Field(min_length=1)
    adapter: str = Field(min_length=1, description="Adapter id and version that produced the record.")
    created_at: datetime
    conditions: Conditions | None = None
    is_synthetic: bool = False
    synthetic_generator: str | None = None
    notes: str | None = None

    @field_validator("annotation_confidence")
    @classmethod
    def check_annotation_confidence(cls, v: float | None) -> float | None:
        return _check_unit_interval(v, "annotation_confidence")

    @field_validator("schema_version")
    @classmethod
    def check_schema_version(cls, v: str) -> str:
        if not is_compatible(v):
            raise ValueError(f"schema_version {v!r} is not compatible with this code ({SCHEMA_VERSION})")
        return v

    @field_validator("dataset_id")
    @classmethod
    def check_dataset_id(cls, v: str) -> str:
        if not _DATASET_ID.fullmatch(v):
            raise ValueError(f"dataset_id {v!r} must be lowercase letters, digits and '_'")
        return v

    @field_validator("recording_id")
    @classmethod
    def check_recording_id(cls, v: str) -> str:
        return safe_component(v, "recording_id")

    @field_validator("exercise_type")
    @classmethod
    def check_exercise_type(cls, v: str | None) -> str | None:
        if v is not None and not _SNAKE.fullmatch(v):
            raise ValueError(f"exercise_type {v!r} must be a snake_case canonical id")
        return v

    @field_validator("created_at")
    @classmethod
    def check_aware(cls, v: datetime) -> datetime:
        if v.tzinfo is None or v.utcoffset() is None:
            raise ValueError("created_at must be timezone-aware (use datetime.now(timezone.utc))")
        return v

    @field_validator("image_size")
    @classmethod
    def check_image_size(cls, v: tuple[int, int] | None) -> tuple[int, int] | None:
        if v is not None and (v[0] <= 0 or v[1] <= 0):
            raise ValueError("image_size must be positive (width, height)")
        return v

    @model_validator(mode="after")
    def check_provenance_and_labels(self) -> RecordingMeta:
        prefix = f"{self.dataset_id}:"
        if not self.participant_id.startswith(prefix) or len(self.participant_id) == len(prefix):
            raise ValueError(f"participant_id must look like '{prefix}<original id>', got {self.participant_id!r}")
        if self.is_synthetic:
            if not (self.synthetic_generator or "").strip():
                raise ValueError("synthetic records must name their generator (synthetic_generator)")
        else:
            if not self.source_files:
                raise ValueError("source_files is required (provenance): list the raw files with sha256")
            if self.synthetic_generator:
                raise ValueError("synthetic_generator is only allowed when is_synthetic is true")
        if len(set(self.joints_provided)) != len(self.joints_provided):
            raise ValueError("joints_provided contains duplicates")
        missing = sorted(set(self.approximate_joints) - set(self.joints_provided))
        if missing:
            raise ValueError(f"approximate_joints must be a subset of joints_provided; not provided: {missing}")
        has_truth_phases = any(p.is_ground_truth for p in self.movement_phases)
        has_labels = bool(self.movement_quality_labels or self.observable_deviation_labels or has_truth_phases)
        if has_labels and self.annotation_source is None:
            raise ValueError("annotation_source is required when quality, deviation or phase labels are present")
        if (self.mapping_id is None) != (self.mapping_version is None):
            raise ValueError("mapping_id and mapping_version must be given together")
        return self
