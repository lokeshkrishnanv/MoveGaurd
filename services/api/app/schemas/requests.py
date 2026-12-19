"""Request bodies other than the assessment submission (account, baselines, routines, passports, clinician, TTS)."""

from __future__ import annotations

from typing import Annotated, Literal

from pydantic import Field, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.schemas.base import (
    ExerciseId,
    InputModel,
    MultilineText,
    ResourceId,
    StrictBoolean,
    StrictInteger,
    Text,
    UtcDateTime,
    VersionLabel,
    unique_items,
)
from app.schemas.common import ActivityContext, ExperienceLevel, RiskCategory

UUID4_PATTERN = r"^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-4[0-9a-fA-F]{3}-[89abAB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$"
ClientKey = Annotated[str, Field(pattern=UUID4_PATTERN)]
PassportTokenStr = Annotated[str, Field(pattern=r"^[A-Za-z0-9_-]{43}$")]

# ------------------------------------------------------------------------------------- account


class ConsentsIn(InputModel):
    terms_version: VersionLabel
    privacy_version: VersionLabel
    accepted_at: UtcDateTime


class AttributionIn(InputModel):
    utm_source: Text(100) | None = Field(default=None, alias="utm_source")
    utm_medium: Text(100) | None = Field(default=None, alias="utm_medium")
    utm_campaign: Text(100) | None = Field(default=None, alias="utm_campaign")
    utm_term: Text(100) | None = Field(default=None, alias="utm_term")
    utm_content: Text(100) | None = Field(default=None, alias="utm_content")


class ProfileIn(InputModel):
    display_name: Text(60)
    activity_contexts: list[ActivityContext] = Field(max_length=5)
    experience_level: ExperienceLevel
    units: Literal["metric", "imperial"]
    reassessment_interval_days: StrictInteger = Field(ge=7, le=90)
    consents: ConsentsIn
    attribution: AttributionIn | None = None
    onboarding_completed_at: UtcDateTime | None = None

    @field_validator("activity_contexts")
    @classmethod
    def _unique_contexts(cls, value: list[str]) -> list[str]:
        return unique_items(value, "activity contexts")


class DeleteAccountIn(InputModel):
    confirm: Literal["DELETE"]


# ------------------------------------------------------------------------------ baselines/routines


class AssessmentRefIn(InputModel):
    assessment_id: ResourceId


class RoutineLogItemIn(InputModel):
    exercise_id: ExerciseId
    sets_completed: StrictInteger = Field(ge=0, le=20)
    skipped: StrictBoolean


class RoutineLogIn(InputModel):
    client_log_id: ClientKey
    started_at: UtcDateTime
    completed_at: UtcDateTime | None
    status: Literal["completed", "partial", "skipped"]
    items: list[RoutineLogItemIn] = Field(max_length=20)

    @model_validator(mode="after")
    def _times(self) -> RoutineLogIn:
        if self.completed_at is not None and self.completed_at < self.started_at:
            raise PydanticCustomError("mg_log_time", "completedAt must not be earlier than startedAt.")
        if self.completed_at is not None and (self.completed_at - self.started_at).total_seconds() > 6 * 3600:
            raise PydanticCustomError("mg_log_time", "A routine session cannot be longer than six hours.")
        return self


# ------------------------------------------------------------------------------------- passports


class PassportIncludeIn(InputModel):
    """What a share includes beyond the shared assessments' results. The identifying details are required choices;
    the movement replay and the pain answer of each shared assessment are off unless the owner turns them on."""

    display_name: StrictBoolean
    activity_contexts: StrictBoolean
    experience_level: StrictBoolean
    replay: StrictBoolean = False
    pain_reported: StrictBoolean = False


class PassportCreateIn(InputModel):
    scope: Literal["selected", "all"]
    assessment_ids: list[ResourceId] = Field(max_length=10)
    include: PassportIncludeIn
    expires_in_days: StrictInteger = Field(ge=1, le=90)
    label: Text(60) | None = None

    @field_validator("assessment_ids")
    @classmethod
    def _unique_ids(cls, value: list[str]) -> list[str]:
        return unique_items(value, "assessment ids")

    @model_validator(mode="after")
    def _scope(self) -> PassportCreateIn:
        if self.scope == "selected" and not self.assessment_ids:
            raise PydanticCustomError("mg_scope", "Select between 1 and 10 assessments to share.")
        return self


class ClaimIn(InputModel):
    token: PassportTokenStr


# ------------------------------------------------------------------------------------- clinician


class NoteIn(InputModel):
    text: MultilineText(2000)


class AssignRoutineIn(InputModel):
    exercise_ids: list[ExerciseId] = Field(min_length=1, max_length=8)
    note: MultilineText(500) | None = None

    @field_validator("exercise_ids")
    @classmethod
    def _unique_exercises(cls, value: list[str]) -> list[str]:
        return unique_items(value, "exercises")


class ReviewIn(InputModel):
    decision: Literal["agree", "override"]
    override_category: RiskCategory | None = None
    rationale: MultilineText(1000)

    @model_validator(mode="after")
    def _override(self) -> ReviewIn:
        if self.decision == "override" and self.override_category is None:
            raise PydanticCustomError("mg_override", "overrideCategory is required when the decision is override.")
        if self.decision == "agree" and self.override_category is not None:
            raise PydanticCustomError("mg_override", "overrideCategory is only allowed when the decision is override.")
        return self


# ------------------------------------------------------------------------------------------- TTS


class TtsIn(InputModel):
    cue_id: Annotated[str, Field(pattern=r"^[a-z0-9_]{1,64}$")]
    voice_id: Annotated[str, Field(pattern=r"^[A-Za-z0-9]{1,64}$")]
