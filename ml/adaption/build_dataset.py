"""Build the UI-PRMD episode feature table, the participant-level split and the Adaption SFT CSVs.

Outputs (never inside the repository; data stays under D:\\MoveGuardData):
  <processed>/episode_features.csv      one row per usable Vicon episode (features + labels + subject)
  <processed>/skipped_episodes.json     defective/missing episodes and the reason
  <processed>/adaption/train.csv        instruction,response  (8 training subjects; the ONLY file uploaded)
  <processed>/adaption/train_meta.csv   row metadata for train.csv (local only)
  <processed>/adaption/test.csv         instruction,response  (2 held-out subjects; kept local, never uploaded)
  <processed>/adaption/test_meta.csv    row metadata for test.csv
Repository outputs (small, no raw data): ml/adaption/reports/DATA_CARD.md, data_summary.json,
render_fixtures.json (golden rendering cases shared with the TypeScript port).

Usage: ml/adaption/.venv/Scripts/python ml/adaption/build_dataset.py [--extracted DIR] [--processed DIR]
"""
from __future__ import annotations

import argparse
import json
import math
import sys
from pathlib import Path

import numpy as np
import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from uiprmd_adaption.constants import (  # noqa: E402
    DEFAULT_EXTRACTED_DIR, DEFAULT_PROCESSED_DIR, EXERCISES, MIN_FRAMES, TEST_SUBJECTS, TRAIN_SUBJECTS,
)
from uiprmd_adaption.features import FEATURE_DOCS, FEATURE_KEYS, episode_features  # noqa: E402
from uiprmd_adaption.io import discover_episodes, read_matrix  # noqa: E402
from uiprmd_adaption.render import PROFILE_NAMES, PROFILES, render_instruction, render_response  # noqa: E402

REPORTS = HERE / "reports"
SEED = 20261215


def build_feature_table(extracted: Path) -> tuple[pd.DataFrame, list[dict]]:
    rows, skipped = [], []
    for ep in discover_episodes(extracted):
        base = {"key": ep.key, "exercise": ep.exercise, "subject": ep.subject, "episode": ep.episode, "form": ep.form}
        if not ep.positions_path.is_file():
            skipped.append({**base, "reason": "positions file missing"})
            continue
        pos, ang = read_matrix(ep.positions_path), read_matrix(ep.angles_path)
        n = min(len(pos), len(ang))
        if n < MIN_FRAMES:
            skipped.append({**base, "reason": f"defective: {n} frame(s) (< {MIN_FRAMES})"})
            continue
        feats = episode_features(pos, ang)
        rows.append({**base, "n_frames": n, "frame_mismatch": int(len(pos) != len(ang)), **feats})
    return pd.DataFrame(rows), skipped


def render_rows(df: pd.DataFrame, seed: int) -> tuple[pd.DataFrame, pd.DataFrame]:
    out, meta = [], []
    for rec in df.to_dict("records"):
        feats = {k: (None if not math.isfinite(rec[k]) else float(rec[k])) for k in FEATURE_KEYS}
        for profile in PROFILE_NAMES:
            out.append({"instruction": render_instruction(feats, profile), "response": render_response(rec["exercise"], rec["form"])})
            meta.append({"key": rec["key"], "subject": rec["subject"], "exercise": rec["exercise"], "form": rec["form"], "profile": profile})
    order = np.random.default_rng(seed).permutation(len(out))
    return pd.DataFrame(out).iloc[order].reset_index(drop=True), pd.DataFrame(meta).iloc[order].reset_index(drop=True)


def balance_table(df: pd.DataFrame) -> pd.DataFrame:
    t = df.pivot_table(index="exercise", columns="form", values="key", aggfunc="count", fill_value=0)
    t = t.reindex(index=list(EXERCISES), columns=["correct", "incorrect"], fill_value=0)
    t["total"] = t.sum(axis=1)
    t.loc["all"] = t.sum(axis=0)
    return t.astype(int)


def golden_fixtures(df: pd.DataFrame) -> list[dict]:
    """A few real episodes plus constructed edge cases (n/a values, rounding ties, negatives)."""
    cases = []
    picks = df.sort_values("key").groupby("exercise").head(1).head(4)
    for rec in picks.to_dict("records"):
        feats = {k: (None if not math.isfinite(rec[k]) else float(rec[k])) for k in FEATURE_KEYS}
        for profile in PROFILE_NAMES:
            cases.append({"name": f"{rec['key']}/{profile}", "profile": profile, "features": feats,
                          "instruction": render_instruction(feats, profile)})
    edge = {k: None for k in FEATURE_KEYS}
    edge.update({"duration_s": 2.25, "knee_flex_range_l": 130.5, "knee_flex_range_r": -0.4, "pelvis_drop_ll": 0.125,
                 "knee_asym_pct": 2.5, "knee_ankle_sep_ratio": 1.005, "trunk_incl_peak": 0.49999})
    for profile in PROFILE_NAMES:
        cases.append({"name": f"edge/{profile}", "profile": profile, "features": edge,
                      "instruction": render_instruction(edge, profile)})
    return cases


def write_data_card(df: pd.DataFrame, skipped: list[dict], train_meta: pd.DataFrame, test_meta: pd.DataFrame) -> dict:
    train_df, test_df = df[df.subject.isin(TRAIN_SUBJECTS)], df[df.subject.isin(TEST_SUBJECTS)]
    summary = {
        "source": "UI-PRMD (University of Idaho), Zenodo record 23104965, segmented Vicon episodes",
        "licence": "PDDL 1.0 (public domain dedication; commercial use allowed)",
        "episodes_found": int(len(df) + len(skipped)),
        "episodes_used": int(len(df)),
        "skipped": skipped,
        "train_subjects": list(TRAIN_SUBJECTS),
        "test_subjects": list(TEST_SUBJECTS),
        "train_episodes": int(len(train_df)),
        "test_episodes": int(len(test_df)),
        "train_rows": int(len(train_meta)),
        "test_rows": int(len(test_meta)),
        "profiles": {k: {"title": v["title"], "features": list(v["keys"])} for k, v in PROFILES.items()},
        "frame_mismatch_episodes": int(df.frame_mismatch.sum()),
        "feature_missing_counts": {k: int(df[k].isna().sum()) for k in FEATURE_KEYS if df[k].isna().any()},
    }
    bt_train, bt_test = balance_table(train_df), balance_table(test_df)
    lines = [
        "# Data card: UI-PRMD movement-quality dataset for Adaption (generated by build_dataset.py)",
        "",
        "- **Source:** UI-PRMD, University of Idaho (Vakanski et al., 2018), Zenodo record 23104965, md5-verified archives.",
        "- **Licence:** PDDL 1.0 (public domain dedication); commercial use allowed.",
        "- **Participants:** 10 healthy adults (5 F, 5 M), 10 exercises, 10 repetitions each, performed correctly and "
        "deliberately 'non-optimally' (labels = performer intent from file names, not clinician ratings).",
        "- **Modality used:** Vicon optical motion capture (39 Plug-in Gait markers + 117 angle channels, 100 Hz), "
        "segmented episodes (one repetition each). Kinect data are not used.",
        f"- **Episodes:** {summary['episodes_found']} found, {summary['episodes_used']} used, {len(skipped)} skipped "
        "(Vicon m03_s03 is absent from the archive itself: 20 episodes never existed).",
        f"- **Split (participant level, fixed before modelling):** train = {', '.join(TRAIN_SUBJECTS)} "
        f"({len(train_df)} episodes); held-out test = {', '.join(TEST_SUBJECTS)} ({len(test_df)} episodes). "
        "The test subjects' rows are never uploaded to Adaption.",
        f"- **Rows:** each episode is rendered in 3 feature profiles ({', '.join(PROFILE_NAMES)}): "
        f"train.csv {len(train_meta)} rows, test.csv {len(test_meta)} rows. Rows are shuffled with seed {SEED}.",
        "",
        "## Skipped episodes",
        "",
        *([f"- `{s['key']}`: {s['reason']}" for s in skipped] or ["- none"]),
        "",
        "## Class balance: training subjects (episodes)",
        "",
        bt_train.to_markdown() if hasattr(bt_train, "to_markdown") and _has_tabulate() else _md_table(bt_train),
        "",
        "## Class balance: held-out test subjects (episodes)",
        "",
        bt_test.to_markdown() if hasattr(bt_test, "to_markdown") and _has_tabulate() else _md_table(bt_test),
        "",
        "## Features (per episode)",
        "",
        *[f"- `{k}`: {v}" for k, v in FEATURE_DOCS.items()],
        "",
        "## Feature profiles",
        "",
        *[f"- `{k}` ({v['title']}): {', '.join(f'`{x}`' for x in v['keys'])}" for k, v in PROFILES.items()],
        "",
        "## Missing feature values (rendered as n/a)",
        "",
        *([f"- `{k}`: {n} episodes" for k, n in summary["feature_missing_counts"].items()] or ["- none"]),
        "",
        "## Known limitations",
        "",
        "- 10 healthy young adults; errors were performed intentionally and the specific error is not recorded.",
        "- Lab motion capture (skin markers) differs from phone-camera pose estimation (MediaPipe); see the report.",
        "- Episode boundaries are the authors' cut points (method undocumented).",
    ]
    REPORTS.mkdir(parents=True, exist_ok=True)
    (REPORTS / "DATA_CARD.md").write_text("\n".join(lines) + "\n", encoding="utf-8")
    summary["class_balance_train"] = bt_train.to_dict()
    summary["class_balance_test"] = bt_test.to_dict()
    (REPORTS / "data_summary.json").write_text(json.dumps(summary, indent=2), encoding="utf-8")
    return summary


def _has_tabulate() -> bool:
    try:
        import tabulate  # noqa: F401
        return True
    except ImportError:
        return False


def _md_table(t: pd.DataFrame) -> str:
    cols = [str(c) for c in t.columns]
    head = "| " + " | ".join([t.index.name or ""] + cols) + " |"
    sep = "|" + "---|" * (len(cols) + 1)
    body = ["| " + " | ".join([str(i)] + [str(v) for v in row]) + " |" for i, row in zip(t.index, t.to_numpy())]
    return "\n".join([head, sep, *body])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Build UI-PRMD features + Adaption CSVs")
    ap.add_argument("--extracted", type=Path, default=DEFAULT_EXTRACTED_DIR)
    ap.add_argument("--processed", type=Path, default=DEFAULT_PROCESSED_DIR)
    args = ap.parse_args(argv)

    df, skipped = build_feature_table(args.extracted)
    args.processed.mkdir(parents=True, exist_ok=True)
    df.to_csv(args.processed / "episode_features.csv", index=False)
    (args.processed / "skipped_episodes.json").write_text(json.dumps(skipped, indent=2), encoding="utf-8")

    out_dir = args.processed / "adaption"
    out_dir.mkdir(parents=True, exist_ok=True)
    train_rows, train_meta = render_rows(df[df.subject.isin(TRAIN_SUBJECTS)], SEED)
    test_rows, test_meta = render_rows(df[df.subject.isin(TEST_SUBJECTS)], SEED + 1)
    assert not set(train_meta.subject) & set(test_meta.subject), "participant leakage between train and test"
    train_rows.to_csv(out_dir / "train.csv", index=False)
    train_meta.to_csv(out_dir / "train_meta.csv", index=False)
    test_rows.to_csv(out_dir / "test.csv", index=False)
    test_meta.to_csv(out_dir / "test_meta.csv", index=False)

    summary = write_data_card(df, skipped, train_meta, test_meta)
    (REPORTS / "render_fixtures.json").write_text(json.dumps(golden_fixtures(df), indent=2), encoding="utf-8")
    print(json.dumps({k: summary[k] for k in ("episodes_found", "episodes_used", "train_episodes", "test_episodes",
                                                "train_rows", "test_rows", "frame_mismatch_episodes")}, indent=2))
    print(f"skipped: {[s['key'] + ' (' + s['reason'] + ')' for s in skipped]}")
    print(f"wrote {out_dir}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
