"""Professions an operator can record when granting clinician access, and the labels athletes see.

`scripts/set_clinician_claims.py grant --profession <id>` stores the id in the `clinicianProfession` custom claim
after the operator checked that the registration is for that profession. A label names a profession only when one
was recorded; otherwise it says "clinician", so MoveGuard never states a credential nobody verified.
"""

from __future__ import annotations

PROFESSION_LABELS: dict[str, str] = {
    "physiotherapist": "physiotherapist",
    "physical_therapist": "physical therapist",
    "sports_therapist": "sports therapist",
    "athletic_trainer": "athletic trainer",
    "osteopath": "osteopath",
    "chiropractor": "chiropractor",
    "sports_physician": "sports medicine doctor",
}

DEFAULT_LABEL = "clinician"


def profession_label(profession: str | None) -> str:
    return PROFESSION_LABELS.get(profession or "", DEFAULT_LABEL)


def reviewer_label(profession: str | None) -> str:
    """Shown on a clinician review, for example "Your physiotherapist" or "Your clinician"."""
    return f"Your {profession_label(profession)}"


def assigned_by_label(profession: str | None) -> str:
    """Shown on a routine a clinician assigned, for example "Assigned by your clinician"."""
    return f"Assigned by your {profession_label(profession)}"
