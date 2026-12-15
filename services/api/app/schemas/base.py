"""Shared pydantic building blocks for request bodies.

Inputs are strict: unknown fields are rejected (`extra="forbid"`), numbers must be JSON numbers (no numeric
strings, no booleans, no NaN/Infinity), strings are length-bounded and plain text, timestamps must be ISO-8601
strings with a time zone. Field names are snake_case in Python and camelCase on the wire.
"""

from __future__ import annotations

import re
from datetime import UTC, datetime
from typing import Annotated, Any

from pydantic import (
    AfterValidator,
    AwareDatetime,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    Field,
    PlainSerializer,
    Strict,
    StringConstraints,
)
from pydantic.alias_generators import to_camel
from pydantic_core import PydanticCustomError

from app.ids import ID_PATTERN
from app.timeutil import iso


class InputModel(BaseModel):
    model_config = ConfigDict(
        extra="forbid",
        alias_generator=to_camel,
        populate_by_name=True,
        allow_inf_nan=False,
        frozen=True,
    )

    def wire(self, *, exclude_none: bool = True) -> dict[str, Any]:
        """camelCase JSON-compatible dict (timestamps as ISO strings)."""
        return self.model_dump(by_alias=True, exclude_none=exclude_none, mode="json")


# --------------------------------------------------------------------------------- scalars

StrictNumber = Annotated[float, Strict()]
StrictInteger = Annotated[int, Strict()]
StrictBoolean = Annotated[bool, Strict()]

_CONTROL_SINGLE_LINE = re.compile(r"[\x00-\x1f\x7f  ]")
_CONTROL_MULTI_LINE = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")


def _single_line(value: str) -> str:
    if _CONTROL_SINGLE_LINE.search(value):
        raise PydanticCustomError("mg_text", "Must be plain text on a single line.")
    return value


def _multi_line(value: str) -> str:
    if _CONTROL_MULTI_LINE.search(value):
        raise PydanticCustomError("mg_text", "Must be plain text.")
    return value.replace("\r\n", "\n").replace("\r", "\n")


def Text(max_length: int, min_length: int = 1) -> Any:  # noqa: N802 - type factory
    """Single-line plain text, surrounding whitespace removed."""
    return Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length),
        AfterValidator(_single_line),
    ]


def MultilineText(max_length: int, min_length: int = 1) -> Any:  # noqa: N802 - type factory
    """Plain text that may contain line breaks and tabs (notes, rationales)."""
    return Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=min_length, max_length=max_length),
        AfterValidator(_multi_line),
    ]


ResourceId = Annotated[str, StringConstraints(pattern=ID_PATTERN)]
ExerciseId = Annotated[str, StringConstraints(pattern=r"^[a-z0-9_]{1,64}$")]
VersionLabel = Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9._-]{1,40}$")]


def _require_iso_string(value: Any) -> Any:
    if not isinstance(value, str) or len(value) > 40:
        raise PydanticCustomError("mg_datetime", "Must be an ISO-8601 date-time string with a time zone.")
    return value


def _to_utc(value: datetime) -> datetime:
    return value.astimezone(UTC)


UtcDateTime = Annotated[
    AwareDatetime,
    BeforeValidator(_require_iso_string),
    AfterValidator(_to_utc),
    PlainSerializer(iso, return_type=str, when_used="json"),
]


def unique_items(values: list[Any], what: str = "items") -> list[Any]:
    if len(set(values)) != len(values):
        raise PydanticCustomError("mg_unique", "Must not contain duplicate " + what + ".")
    return values


__all__ = [
    "ExerciseId",
    "Field",
    "InputModel",
    "MultilineText",
    "ResourceId",
    "StrictBoolean",
    "StrictInteger",
    "StrictNumber",
    "Text",
    "UtcDateTime",
    "VersionLabel",
    "unique_items",
]
