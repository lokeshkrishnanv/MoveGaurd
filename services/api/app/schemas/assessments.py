"""`AssessmentSubmission` (POST /v1/assessments) and the optional client `FeatureSet` it may carry.

Ranges (docs/API.md): image `x, y ∈ [-0.5, 1.5]`, `z ∈ [-5, 5]`, `visibility ∈ [0, 1]`; world coordinates
`∈ [-3, 3]` m; `t` strictly increasing milliseconds; at most 3600 frames; 132 numbers per non-null frame.
Range checks run vectorised (NumPy) after pydantic has confirmed every value is a finite JSON number. Error
messages name the offending frame index only, never a submitted value.
"""

from __future__ import annotations

import math
from typing import Annotated, Any, Literal

import numpy as np
from pydantic import Field, ValidationInfo, field_validator, model_validator
from pydantic.types import UUID4
from pydantic_core import PydanticCustomError

from app.schemas.base import (
    InputModel,
    StrictBoolean,
    StrictInteger,
    StrictNumber,
    Text,
    UtcDateTime,
    VersionLabel,
)
from app.schemas.common import (
    AssessmentType,
    CameraView,
    ConfidenceLevel,
    DetectedView,
    MetricId,
    MetricReason,
    MetricUnit,
    RetakeReason,
    Side,
)

LANDMARK_COUNT = 33
NUMBERS_PER_FRAME = LANDMARK_COUNT * 4
MAX_FRAMES = 3600
MAX_T_MS = 3_600_000.0
MAX_REPS = 500
MAX_EVENTS = 24
MAX_SESSION_SECONDS = 2 * 3600

FrameNumbers = Annotated[list[StrictNumber], Field(min_length=NUMBERS_PER_FRAME, max_length=NUMBERS_PER_FRAME)]
Millis = Annotated[StrictNumber, Field(ge=0, le=MAX_T_MS)]
Unit01 = Annotated[StrictNumber, Field(ge=0, le=1)]

_EVENT_NAME_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789")


def _first_bad_frame(frames: list[list[float] | None], limits: tuple[tuple[float, float], ...]) -> int | None:
    """Index of the first non-null frame with a value outside `limits` (per x/y/z/visibility), else None."""
    present = [i for i, frame in enumerate(frames) if frame is not None]
    if not present:
        return None
    data = np.asarray([frames[i] for i in present], dtype=np.float64).reshape(len(present), LANDMARK_COUNT, 4)
    ok = np.ones(len(present), dtype=bool)
    for channel, (low, high) in enumerate(limits):
        values = data[:, :, channel]
        ok &= np.all((values >= low) & (values <= high), axis=1)
    if bool(ok.all()):
        return None
    return present[int(np.argmin(ok))]


IMAGE_LIMITS = ((-0.5, 1.5), (-0.5, 1.5), (-5.0, 5.0), (0.0, 1.0))
WORLD_LIMITS = ((-3.0, 3.0), (-3.0, 3.0), (-3.0, 3.0), (0.0, 1.0))


class VideoIn(InputModel):
    width: StrictInteger = Field(ge=16, le=8192)
    height: StrictInteger = Field(ge=16, le=8192)
    mirrored: StrictBoolean
    fps_estimate: StrictNumber = Field(gt=0, le=240)


class FramesIn(InputModel):
    t: list[Millis] = Field(min_length=1, max_length=MAX_FRAMES)
    landmarks: list[FrameNumbers | None] = Field(min_length=1, max_length=MAX_FRAMES)
    world: list[FrameNumbers | None] | None = Field(max_length=MAX_FRAMES)

    @field_validator("t")
    @classmethod
    def _strictly_increasing(cls, value: list[float]) -> list[float]:
        if len(value) > 1 and not bool(np.all(np.diff(np.asarray(value, dtype=np.float64)) > 0)):
            raise PydanticCustomError("mg_time_order", "Timestamps must be strictly increasing.")
        return value

    @field_validator("landmarks")
    @classmethod
    def _landmarks(cls, value: list[list[float] | None], info: ValidationInfo) -> list[list[float] | None]:
        t = info.data.get("t")
        if t is not None and len(value) != len(t):
            raise PydanticCustomError("mg_length", "Must have exactly one entry per timestamp in t.")
        bad = _first_bad_frame(value, IMAGE_LIMITS)
        if bad is not None:
            raise PydanticCustomError(
                "mg_range",
                "Frame {index} has values outside the allowed ranges (x and y -0.5 to 1.5, z -5 to 5, visibility 0 to 1).",
                {"index": bad},
            )
        return value

    @field_validator("world")
    @classmethod
    def _world(cls, value: list[list[float] | None] | None, info: ValidationInfo) -> list[list[float] | None] | None:
        if value is None:
            return None
        t = info.data.get("t")
        if t is not None and len(value) != len(t):
            raise PydanticCustomError("mg_length", "Must have exactly one entry per timestamp in t.")
        bad = _first_bad_frame(value, WORLD_LIMITS)
        if bad is not None:
            raise PydanticCustomError(
                "mg_range",
                "Frame {index} has values outside the allowed ranges (coordinates -3 to 3 m, visibility 0 to 1).",
                {"index": bad},
            )
        return value


class RepSegmentIn(InputModel):
    index: StrictInteger = Field(ge=0, le=10_000)
    start_t: Millis
    end_t: Millis
    events: dict[str, Any] = Field(default_factory=dict)
    side: Side | None = None
    valid: StrictBoolean
    invalid_reason: Text(120) | None = None

    @field_validator("events", mode="before")
    @classmethod
    def _events(cls, value: Any) -> dict[str, float]:
        # Validated by hand so that error paths never contain the (user-supplied) event names.
        message = "Must map event names (letters and digits, at most 40) to times in milliseconds within the session."
        if not isinstance(value, dict) or len(value) > MAX_EVENTS:
            raise PydanticCustomError("mg_events", message)
        events: dict[str, float] = {}
        for key, item in value.items():
            if (
                not isinstance(key, str)
                or not 1 <= len(key) <= 40
                or not key[0].isalpha()
                or not set(key) <= _EVENT_NAME_CHARS
                or isinstance(item, bool)
                or not isinstance(item, (int, float))
                or not math.isfinite(item)
                or not 0 <= item <= MAX_T_MS
            ):
                raise PydanticCustomError("mg_events", message)
            events[key] = float(item)
        return events

    @model_validator(mode="after")
    def _ordered(self) -> RepSegmentIn:
        if self.end_t < self.start_t:
            raise PydanticCustomError("mg_rep_order", "endT must not be earlier than startT.")
        return self


class MetricValueIn(InputModel):
    id: MetricId
    side: Side | None = None
    value: Annotated[StrictNumber, Field(ge=-1e6, le=1e6)] | None
    unit: MetricUnit
    per_rep: list[Annotated[StrictNumber, Field(ge=-1e6, le=1e6)] | None] | None = Field(default=None, max_length=MAX_REPS)
    reason: MetricReason | None = None
    method: Literal["2d", "3d"] | None = None


class TrackingSummaryIn(InputModel):
    frame_count: StrictInteger = Field(ge=0, le=100_000)
    duration_ms: Millis
    valid_frame_ratio: Unit01
    mean_visibility: Unit01
    lower_limb_visibility: Unit01
    longest_gap_ms: Millis
    jitter: StrictNumber = Field(ge=0, le=1_000)
    detected_view: DetectedView
    view_score: Unit01
    valid_reps: StrictInteger = Field(ge=0, le=10_000)
    required_reps: StrictInteger = Field(ge=0, le=10_000)
    confidence: Unit01
    confidence_level: ConfidenceLevel


class BodyScaleIn(InputModel):
    torso_length_px: StrictNumber = Field(ge=0, le=100_000)
    leg_length_px: StrictNumber = Field(ge=0, le=100_000)
    hip_width_px: StrictNumber = Field(ge=0, le=100_000)


class FeatureFailureIn(InputModel):
    reason: RetakeReason
    message: Text(300)


class FeatureSetIn(InputModel):
    analysis_version: VersionLabel
    assessment_type: AssessmentType
    view: CameraView
    metrics: list[MetricValueIn] = Field(max_length=100)
    reps: list[RepSegmentIn] = Field(max_length=MAX_REPS)
    tracking: TrackingSummaryIn
    scale: BodyScaleIn | None
    failure: FeatureFailureIn | None = None


class AssessmentSubmissionIn(InputModel):
    client_session_id: UUID4
    type: AssessmentType
    protocol_version: VersionLabel
    view: CameraView
    started_at: UtcDateTime
    completed_at: UtcDateTime
    video: VideoIn
    frames: FramesIn
    reps: list[RepSegmentIn] = Field(max_length=MAX_REPS)
    client_features: FeatureSetIn | None = None
    pain_reported: StrictBoolean

    @model_validator(mode="after")
    def _times(self) -> AssessmentSubmissionIn:
        span = (self.completed_at - self.started_at).total_seconds()
        if span < 0:
            raise PydanticCustomError("mg_session_time", "completedAt must not be earlier than startedAt.")
        if span > MAX_SESSION_SECONDS:
            raise PydanticCustomError("mg_session_time", "The session is longer than the maximum of two hours.")
        return self

    def to_submission_dict(self) -> dict[str, Any]:
        """Wire-format dict (camelCase, ISO timestamps, explicit nulls) handed to the analysis pipeline."""
        data = self.model_dump(by_alias=True, mode="json")
        for rep in data["reps"]:
            for key in ("side", "invalidReason"):
                if rep.get(key) is None:
                    rep.pop(key, None)
        if data.get("clientFeatures") is None:
            data.pop("clientFeatures", None)
        return data
