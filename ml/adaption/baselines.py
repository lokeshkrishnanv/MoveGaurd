"""Local scikit-learn baselines on the UI-PRMD episode features (honest reference for the Adaption model).

Models: logistic regression (median imputation + missing indicators + standardisation) and histogram
gradient boosting (native NaN handling). Regimes:
  - LOPO: leave-one-participant-out over the 8 TRAINING subjects (mean +/- std over folds) = validation;
  - TEST: fit on all 8 training subjects, evaluate once on the 2 held-out subjects (s09, s10).
Tasks: exercise (10 classes, full profile); form correct-vs-incorrect over all exercises (full profile);
form for the deep squat only (full, camera_front and camera_side profiles).

Usage: ml/adaption/.venv/Scripts/python ml/adaption/baselines.py [--processed DIR]
Writes ml/adaption/reports/baselines.json and baselines.md.
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
import pandas as pd
from sklearn.ensemble import HistGradientBoostingClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from uiprmd_adaption.constants import DEFAULT_PROCESSED_DIR, EXERCISES, TEST_SUBJECTS, TRAIN_SUBJECTS  # noqa: E402
from uiprmd_adaption.metrics import classification_summary  # noqa: E402
from uiprmd_adaption.render import PROFILES  # noqa: E402

REPORTS = HERE / "reports"
SEED = 0

TASKS = (
    # name, target column, row filter (exercise code or None), profile
    ("exercise", "exercise", None, "full"),
    ("form_all_exercises", "form", None, "full"),
    ("form_deep_squat", "form", "m01", "full"),
    ("form_deep_squat", "form", "m01", "camera_front"),
    ("form_deep_squat", "form", "m01", "camera_side"),
)


def make_models() -> dict:
    return {
        "logistic_regression": make_pipeline(
            SimpleImputer(strategy="median", add_indicator=True, keep_empty_features=True), StandardScaler(),
            LogisticRegression(max_iter=5000, C=1.0)),
        "gradient_boosting": HistGradientBoostingClassifier(random_state=SEED, max_iter=200, learning_rate=0.1),
    }


def fit_predict(model, X_tr, y_tr, X_te, labels):
    model.fit(X_tr, y_tr)
    proba = model.predict_proba(X_te)
    classes = list(model.classes_)
    full = np.zeros((len(X_te), len(labels)))
    for j, c in enumerate(classes):  # align columns with the fixed label order
        full[:, labels.index(c)] = proba[:, j]
    pred = [labels[i] for i in full.argmax(axis=1)]
    return pred, full


def mean_std(values: list[float]) -> dict:
    arr = np.array([v for v in values if not math.isnan(v)], float)
    return {"mean": float(arr.mean()) if arr.size else math.nan, "std": float(arr.std(ddof=0)) if arr.size else math.nan,
            "folds": [float(v) for v in values]}


def run_task(df: pd.DataFrame, target: str, exercise: str | None, profile: str) -> dict:
    keys = list(PROFILES[profile]["keys"])  # type: ignore[arg-type]
    data = df if exercise is None else df[df.exercise == exercise]
    labels = list(EXERCISES) if target == "exercise" else ["correct", "incorrect"]
    train = data[data.subject.isin(TRAIN_SUBJECTS)]
    test = data[data.subject.isin(TEST_SUBJECTS)]
    result = {"profile": profile, "features": keys, "labels": labels, "n_train": int(len(train)), "n_test": int(len(test)),
              "chance_accuracy": 1.0 / len(labels), "models": {}}
    for name, _ in make_models().items():
        fold_metrics: dict[str, list[float]] = {"accuracy": [], "balanced_accuracy": [], "macro_f1": [], "brier": [],
                                                "ece_top_label": []}
        for subj in TRAIN_SUBJECTS:
            tr, va = train[train.subject != subj], train[train.subject == subj]
            if va.empty:
                continue
            pred, proba = fit_predict(make_models()[name], tr[keys].to_numpy(float), tr[target].to_numpy(),
                                      va[keys].to_numpy(float), labels)
            s = classification_summary(va[target].tolist(), pred, labels, proba)
            for k in fold_metrics:
                fold_metrics[k].append(s[k])
        pred, proba = fit_predict(make_models()[name], train[keys].to_numpy(float), train[target].to_numpy(),
                                  test[keys].to_numpy(float), labels)
        test_summary = classification_summary(test[target].tolist(), pred, labels, proba)
        per_subject = {}
        for subj in TEST_SUBJECTS:
            m = (test.subject == subj).to_numpy()
            per_subject[subj] = float(np.mean(np.array(pred)[m] == test[target].to_numpy()[m]))
        test_summary["accuracy_per_test_subject"] = per_subject
        result["models"][name] = {"lopo_validation": {k: mean_std(v) for k, v in fold_metrics.items()},
                                  "heldout_test": test_summary}
    return result


def fmt_pct(x: float) -> str:
    return "n/a" if x is None or (isinstance(x, float) and math.isnan(x)) else f"{100 * x:.1f}%"


def write_markdown(results: list[dict], path: Path, elapsed: float) -> None:
    lines = [
        "# Baselines: scikit-learn on UI-PRMD episode features (generated by baselines.py)",
        "",
        f"Training subjects: {', '.join(TRAIN_SUBJECTS)} (LOPO validation, 8 folds). Held-out test subjects: "
        f"{', '.join(TEST_SUBJECTS)} (evaluated once, models fit on all 8 training subjects). Runtime {elapsed:.0f} s.",
        "LOPO numbers are validation results; only the 'held-out test' columns are test results.",
        "",
        "| Task | Profile | Model | LOPO accuracy (mean ± sd) | LOPO macro-F1 | Test accuracy [95% CI] (n) | Test macro-F1 | Test balanced acc. | Test Brier | Test ECE | Chance |",
        "|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in results:
        for name, m in r["models"].items():
            lv, te = m["lopo_validation"], m["heldout_test"]
            lo, hi = te["accuracy_ci95_wilson"]
            lines.append(
                f"| {r['task']} | {r['profile']} | {name} | {fmt_pct(lv['accuracy']['mean'])} ± {100 * lv['accuracy']['std']:.1f} "
                f"| {fmt_pct(lv['macro_f1']['mean'])} | {fmt_pct(te['accuracy'])} [{fmt_pct(lo)}, {fmt_pct(hi)}] ({te['n']}) "
                f"| {fmt_pct(te['macro_f1'])} "
                f"| {fmt_pct(te['balanced_accuracy'])} | {te['brier']:.3f} | {te['ece_top_label']:.3f} | {fmt_pct(r['chance_accuracy'])} |")
    lines += ["", "Brier: binary Brier score for 2-class tasks, multi-class (sum over classes) for the exercise task. "
              "ECE: top-label expected calibration error, 10 equal-width bins.", ""]
    for r in results:
        best = max(r["models"].items(), key=lambda kv: kv[1]["heldout_test"]["macro_f1"])
        name, m = best
        te = m["heldout_test"]
        lines += [f"## {r['task']} ({r['profile']}): held-out test detail for {name}", "",
                  f"Accuracy per test subject: " + ", ".join(f"{s} {fmt_pct(v)}" for s, v in te["accuracy_per_test_subject"].items()), "",
                  "| Class | Precision | Recall | F1 | Support |", "|---|---|---|---|---|"]
        for lab, pc in te["per_class"].items():
            lines.append(f"| {EXERCISES.get(lab, lab)} | {pc['precision']:.2f} | {pc['recall']:.2f} | {pc['f1']:.2f} | {pc['support']} |")
        cm = te["confusion_matrix"]
        lines += ["", "Confusion matrix (rows = true, columns = predicted):", "",
                  "| true \\ pred | " + " | ".join(cm["labels_pred"]) + " |", "|---|" + "---|" * len(cm["labels_pred"])]
        for lab, row in zip(cm["labels_true"], cm["matrix"]):
            lines.append(f"| {lab} | " + " | ".join(str(v) for v in row) + " |")
        lines.append("")
    path.write_text("\n".join(lines), encoding="utf-8")


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="UI-PRMD baselines")
    ap.add_argument("--processed", type=Path, default=DEFAULT_PROCESSED_DIR)
    args = ap.parse_args(argv)
    t0 = time.time()
    df = pd.read_csv(args.processed / "episode_features.csv")
    results = []
    for task, target, exercise, profile in TASKS:
        r = run_task(df, target, exercise, profile)
        r["task"] = task
        results.append(r)
        for name, m in r["models"].items():
            print(f"{task:20s} {profile:13s} {name:20s} LOPO acc {m['lopo_validation']['accuracy']['mean']:.3f}"
                  f" ± {m['lopo_validation']['accuracy']['std']:.3f} | TEST acc {m['heldout_test']['accuracy']:.3f}"
                  f" macroF1 {m['heldout_test']['macro_f1']:.3f}")
    elapsed = time.time() - t0
    REPORTS.mkdir(parents=True, exist_ok=True)
    payload = {"generated_by": "ml/adaption/baselines.py", "train_subjects": list(TRAIN_SUBJECTS),
               "test_subjects": list(TEST_SUBJECTS), "seed": SEED, "results": results}
    (REPORTS / "baselines.json").write_text(json.dumps(payload, indent=2), encoding="utf-8")
    write_markdown(results, REPORTS / "baselines.md", elapsed)
    print(f"wrote {REPORTS / 'baselines.json'} and baselines.md in {elapsed:.0f} s")
    return 0


if __name__ == "__main__":
    sys.exit(main())
