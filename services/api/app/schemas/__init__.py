"""Request schemas (pydantic v2) mirroring packages/core/src/types.ts with camelCase aliases.

Responses are built as plain camelCase dicts by the service layer in exactly the core type shapes (see the
service modules); requests are validated strictly here.
"""

from app.schemas.assessments import AssessmentSubmissionIn, FeatureSetIn, FramesIn, RepSegmentIn
from app.schemas.requests import (
    AssessmentRefIn,
    AssignRoutineIn,
    ClaimIn,
    DeleteAccountIn,
    NoteIn,
    PassportCreateIn,
    ProfileIn,
    ReviewIn,
    RoutineLogIn,
    TtsIn,
)

__all__ = [
    "AssessmentRefIn",
    "AssessmentSubmissionIn",
    "AssignRoutineIn",
    "ClaimIn",
    "DeleteAccountIn",
    "FeatureSetIn",
    "FramesIn",
    "NoteIn",
    "PassportCreateIn",
    "ProfileIn",
    "RepSegmentIn",
    "ReviewIn",
    "RoutineLogIn",
    "TtsIn",
]
