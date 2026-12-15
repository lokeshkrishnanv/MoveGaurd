"""Classification and calibration metrics shared by the baselines and the Adaption-model evaluation."""
from __future__ import annotations

import math
from typing import Sequence

import numpy as np
from sklearn.metrics import (
    accuracy_score, balanced_accuracy_score, confusion_matrix, f1_score, precision_recall_fscore_support,
)


def wilson_interval(successes: int, n: int, z: float = 1.959964) -> tuple[float, float]:
    """Wilson score 95 % interval for a proportion (honest uncertainty for small test sets)."""
    if n <= 0:
        return (math.nan, math.nan)
    p = successes / n
    denom = 1 + z * z / n
    centre = (p + z * z / (2 * n)) / denom
    half = z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / denom
    return (max(0.0, centre - half), min(1.0, centre + half))


def brier_multiclass(y_true_idx: np.ndarray, proba: np.ndarray) -> float:
    """Mean over samples of sum_k (p_k - y_k)^2 (for 2 classes this is 2x the usual binary Brier score)."""
    proba = np.asarray(proba, float)
    onehot = np.zeros_like(proba)
    onehot[np.arange(len(proba)), np.asarray(y_true_idx, int)] = 1.0
    return float(np.mean(np.sum((proba - onehot) ** 2, axis=1)))


def brier_binary(y_true01: np.ndarray, p_positive: np.ndarray) -> float:
    y = np.asarray(y_true01, float)
    p = np.asarray(p_positive, float)
    return float(np.mean((p - y) ** 2))


def ece_top_label(y_true_idx: np.ndarray, proba: np.ndarray, n_bins: int = 10) -> float:
    """Expected calibration error of the top-label confidence with equal-width bins on [0, 1]."""
    proba = np.asarray(proba, float)
    y = np.asarray(y_true_idx, int)
    conf = proba.max(axis=1)
    correct = (proba.argmax(axis=1) == y).astype(float)
    bins = np.minimum((conf * n_bins).astype(int), n_bins - 1)
    ece = 0.0
    for b in range(n_bins):
        m = bins == b
        if m.any():
            ece += m.mean() * abs(correct[m].mean() - conf[m].mean())
    return float(ece)


def classification_summary(y_true: Sequence[str], y_pred: Sequence[str], labels: Sequence[str],
                           proba: np.ndarray | None = None) -> dict:
    """Accuracy, balanced accuracy, macro F1, per-class P/R/F1/support, confusion matrix, optional calibration.

    ``y_pred`` may contain labels outside ``labels`` (e.g. 'invalid' for unparseable LLM output); they count
    as errors and appear as an extra confusion-matrix column.
    """
    y_true = list(y_true)
    y_pred = list(y_pred)
    extra = sorted({p for p in y_pred if p not in labels})
    all_labels = list(labels) + extra
    p, r, f, s = precision_recall_fscore_support(y_true, y_pred, labels=list(labels), average=None, zero_division=0)
    acc = float(accuracy_score(y_true, y_pred))
    out = {
        "n": len(y_true),
        "accuracy": acc,
        "accuracy_ci95_wilson": list(wilson_interval(round(acc * len(y_true)), len(y_true))),
        "balanced_accuracy": float(balanced_accuracy_score(y_true, y_pred)) if len(set(y_true)) > 1 else math.nan,
        "macro_f1": float(f1_score(y_true, y_pred, labels=list(labels), average="macro", zero_division=0)),
        "per_class": {lab: {"precision": float(p[i]), "recall": float(r[i]), "f1": float(f[i]), "support": int(s[i])}
                      for i, lab in enumerate(labels)},
        "confusion_matrix": {"labels_true": list(labels), "labels_pred": all_labels,
                             "matrix": confusion_matrix(y_true, y_pred, labels=all_labels)[: len(labels)].tolist()},
    }
    if extra:
        out["unparseable_or_out_of_set"] = int(sum(1 for q in y_pred if q in extra))
    if proba is not None:
        idx = np.array([list(labels).index(t) for t in y_true])
        out["brier"] = brier_multiclass(idx, proba) if len(labels) > 2 else brier_binary(idx, np.asarray(proba)[:, 1])
        out["brier_definition"] = "multiclass sum over classes" if len(labels) > 2 else "binary (positive = second label)"
        out["ece_top_label"] = ece_top_label(idx, proba)
    return out
