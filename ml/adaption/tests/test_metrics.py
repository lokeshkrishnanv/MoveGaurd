"""Metric helpers against hand-computed examples."""
from __future__ import annotations

import numpy as np
import pytest

from uiprmd_adaption.metrics import (
    brier_binary, brier_multiclass, classification_summary, ece_top_label, wilson_interval,
)


def test_brier_scores():
    assert brier_binary([1, 0], [0.8, 0.4]) == pytest.approx((0.04 + 0.16) / 2)
    proba = np.array([[0.7, 0.2, 0.1], [0.1, 0.1, 0.8]])
    assert brier_multiclass(np.array([0, 1]), proba) == pytest.approx(((0.09 + 0.04 + 0.01) + (0.01 + 0.81 + 0.64)) / 2)


def test_ece_zero_when_confidence_matches_accuracy():
    # 4 samples at confidence 0.75 with 3 correct -> perfectly calibrated bin
    proba = np.array([[0.75, 0.25]] * 4)
    y = np.array([0, 0, 0, 1])
    assert ece_top_label(y, proba) == pytest.approx(0.0)
    # all confident (0.9) and half wrong -> ECE 0.4
    assert ece_top_label(np.array([0, 1]), np.array([[0.9, 0.1], [0.9, 0.1]])) == pytest.approx(0.4)


def test_wilson_interval_known_value():
    lo, hi = wilson_interval(38, 40)
    assert lo == pytest.approx(0.8350, abs=1e-3) and hi == pytest.approx(0.9862, abs=1e-3)


@pytest.mark.filterwarnings("ignore:y_pred contains classes not in y_true")
def test_summary_counts_unparseable_predictions_as_errors():
    s = classification_summary(["correct", "incorrect", "correct"], ["correct", "invalid", "incorrect"],
                               ["correct", "incorrect"])
    assert s["accuracy"] == pytest.approx(1 / 3)
    assert s["unparseable_or_out_of_set"] == 1
    assert s["confusion_matrix"]["labels_pred"] == ["correct", "incorrect", "invalid"]
    assert s["confusion_matrix"]["matrix"] == [[1, 1, 0], [0, 0, 1]]
