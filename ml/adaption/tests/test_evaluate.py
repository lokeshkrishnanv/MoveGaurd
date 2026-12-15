"""evaluate_adaption.summarise: a squat-only (--exercises m01) pass never reports all-exercise metrics."""
from __future__ import annotations

import pandas as pd

from evaluate_adaption import summarise
from uiprmd_adaption.constants import EXERCISES


def _rows(exercises, profiles=("full", "camera_front", "camera_side")):
    rows = []
    for subj in ("s09", "s10"):
        for ex in exercises:
            for prof in profiles:
                for form in ("correct", "incorrect"):
                    rows.append({"subject": subj, "exercise": ex, "profile": prof, "form": form,
                                 "pred_exercise": ex, "pred_form": form if subj == "s09" else "invalid"})
    return pd.DataFrame(rows)


def test_squat_subset_reports_only_squat_tasks():
    out = summarise(_rows(["m01"]))
    assert {(r["task"], r["profile"]) for r in out} == {
        ("form_deep_squat", "full"), ("form_deep_squat", "camera_front"), ("form_deep_squat", "camera_side")}
    full = next(r for r in out if r["profile"] == "full")["heldout_test"]
    assert full["accuracy_per_test_subject"] == {"s09": 1.0, "s10": 0.0}  # unparseable counts as an error


def test_all_exercises_reports_exercise_and_form_tasks():
    tasks = {r["task"] for r in summarise(_rows(list(EXERCISES), profiles=("full",)))}
    assert tasks == {"exercise", "form_all_exercises", "form_deep_squat"}
