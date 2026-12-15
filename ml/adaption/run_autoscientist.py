"""Train MoveGuard's movement-quality model with Adaption AutoScientist (LLM SFT on UI-PRMD features).

Steps: pre-flight checks on train.csv (>= 1,000 rows, training subjects only) -> upload in raw mode with
column_mapping {"prompt": "instruction", "completion": "response"} -> wait for ingestion -> list models and
pick a small base model suited to later serving -> create the run (no synthetic augmentation: every row is
real data) -> poll with logging -> download the best checkpoint when available.

The run record (ids, base model, status, iterations, best win rate; never the API key) is written to
D:\\MoveGuardData\\runs\\adaption\\<run_id>.json and ml/adaption/reports/runs/<run_id>.json.
If the run is still training when --max-wait-min elapses, resume with:
    ml/adaption/.venv/Scripts/python ml/adaption/poll_run.py --run-id <run_id>

Usage: ml/adaption/.venv/Scripts/python ml/adaption/run_autoscientist.py [--max-wait-min 30] [--dry-run]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import pandas as pd

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from uiprmd_adaption.adaption_client import (  # noqa: E402
    download_checkpoint, make_client, now_iso, poll, run_to_dict, save_record,
)
from uiprmd_adaption.constants import DEFAULT_PROCESSED_DIR, TEST_SUBJECTS, TRAIN_SUBJECTS  # noqa: E402

# Small models first: they can be served cheaply (CPU or a single small GPU) for the hosted integration.
# The runtime list is authoritative (2026-12-15 it did not offer 0.8B, gemma-3-4b-it or Llama-3.2-3B; 2B was the smallest).
PREFERRED_MODELS = ("Qwen/Qwen3.5-0.8B", "Qwen/Qwen3.5-2B", "google/gemma-3-4b-it", "meta-llama/Llama-3.2-3B-Instruct")
DATASET_NAME = "moveguard-uiprmd-movement-quality-train-v1"
COLUMN_MAPPING = {"prompt": "instruction", "completion": "response"}  # upload: our CSV headers -> prompt/completion
# Raw mode materialises the rows as original_prompt/original_completion and leaves enhanced_prompt/enhanced_completion
# EMPTY (verified by exporting the dataset, 4,737/4,737 nulls). A run without an explicit mapping (8156adaa) failed
# with error=null, consistent with the platform inferring the empty enhanced_* columns. So create() always maps:
CREATE_COLUMN_MAPPING = {"prompt": "original_prompt", "completion": "original_completion"}


def preflight(processed: Path) -> tuple[Path, int]:
    train_csv = processed / "adaption" / "train.csv"
    meta_csv = processed / "adaption" / "train_meta.csv"
    df = pd.read_csv(train_csv)
    meta = pd.read_csv(meta_csv)
    if list(df.columns) != ["instruction", "response"]:
        raise SystemExit(f"train.csv must have exactly instruction,response columns; got {list(df.columns)}")
    if len(df) < 1000:
        raise SystemExit(f"Adaption SFT needs >= 1,000 rows; train.csv has {len(df)}")
    if len(meta) != len(df) or set(meta.subject) - set(TRAIN_SUBJECTS) or set(meta.subject) & set(TEST_SUBJECTS):
        raise SystemExit("train.csv contains rows from held-out test subjects: refusing to upload")
    if df.isna().any().any():
        raise SystemExit("train.csv has empty cells")
    return train_csv, len(df)


def wait_for_ingestion(client, dataset_id: str, timeout_s: float = 1800, log=print) -> int:
    t0 = time.monotonic()
    while True:
        status = client.datasets.get_status(dataset_id)
        if status.status == "failed":
            err = getattr(status, "error_data", None)
            raise SystemExit(f"Ingestion failed: {(err and getattr(err, 'message', None)) or 'unknown error'}")
        if status.row_count is not None:
            log(f"[{now_iso()}] dataset {dataset_id}: ingested {status.row_count} rows (status={status.status})")
            return int(status.row_count)
        if time.monotonic() - t0 > timeout_s:
            raise SystemExit(f"Ingestion still running after {timeout_s:.0f} s (dataset {dataset_id}); re-run later")
        time.sleep(5)


def create_with_rate_limit_retry(client, kwargs: dict, attempts: int = 4, log=print):
    """autoscientist.create with waits on 429 (the platform rate-limits run creation and says when to retry)."""
    import re

    from adaption import RateLimitError

    for attempt in range(attempts):
        try:
            return client.autoscientist.create(**kwargs)
        except RateLimitError as exc:
            match = re.search(r"Retry after (\d+) seconds", str(exc))
            wait = int(match.group(1)) + 10 if match else 120
            if attempt == attempts - 1:
                raise
            log(f"[{now_iso()}] run creation rate-limited; waiting {wait} s before retrying")
            time.sleep(wait)
    raise RuntimeError("unreachable")


def choose_model(client, log=print) -> tuple[str | None, list[dict]]:
    response = client.autoscientist.list_models()
    models = []
    for m in response.models:
        models.append({"id": m.id, "size": getattr(m, "api_model_size", None), "methods": getattr(m, "methods", None),
                       "training_types": getattr(m, "training_types", None),
                       "context_length": getattr(m, "context_length", None)})
    available = {m["id"] for m in models}
    log(f"[{now_iso()}] AutoScientist models available: {sorted(available)}")
    for preferred in PREFERRED_MODELS:
        if preferred in available:
            return preferred, models
    return None, models  # let AutoScientist choose


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Run Adaption AutoScientist on the UI-PRMD training CSV")
    ap.add_argument("--processed", type=Path, default=DEFAULT_PROCESSED_DIR)
    ap.add_argument("--max-iterations", type=int, default=3, help="1-5; bounded so a run can finish in hours, not days")
    ap.add_argument("--target-win-rate", type=float, default=0.95,
                    help="(0.5, 1]; the platform default 0.70 vs the base model is a low bar for a classifier, so keep iterating")
    ap.add_argument("--max-wait-min", type=float, default=30.0, help="stop polling (not training) after this long")
    ap.add_argument("--poll-s", type=float, default=60.0)
    ap.add_argument("--dataset-id", default=None, help="reuse an already-uploaded dataset")
    ap.add_argument("--model", default=None, help="force a base model id (otherwise the smallest preferred listed model)")
    ap.add_argument("--hyperparams-json", default=None, help='optional recipe overrides, e.g. {"learning_rate": 1e-4, "n_epochs": 2}')
    ap.add_argument("--create-mapping-json", default=json.dumps(CREATE_COLUMN_MAPPING),
                    help="column_mapping for create(), validated against the materialised dataset schema")
    ap.add_argument("--previous-run", action="append", default=[], help="earlier run id(s) to reference in the record")
    ap.add_argument("--note", default=None, help="why this run was launched (stored in the record)")
    ap.add_argument("--cancel-run", default=None, help="cancel this earlier run first and record it as superseded")
    ap.add_argument("--cancel-reason", default="superseded by a new run")
    ap.add_argument("--dry-run", action="store_true", help="pre-flight checks only; no network")
    args = ap.parse_args(argv)

    train_csv, n_rows = preflight(args.processed)
    print(f"pre-flight OK: {train_csv} ({n_rows} rows, training subjects {', '.join(TRAIN_SUBJECTS)} only)")
    if args.dry_run:
        return 0

    client = make_client()
    record: dict = {"created_by": "ml/adaption/run_autoscientist.py", "started_at": now_iso(),
                    "train_csv": str(train_csv), "train_rows": n_rows, "column_mapping": COLUMN_MAPPING,
                    "augmentation": "none (no synthetic rows requested; every training row is real UI-PRMD data)",
                    "held_out_test_subjects": list(TEST_SUBJECTS), "test_rows_uploaded": 0, "superseded_runs": [],
                    "previous_runs": args.previous_run, "note": args.note}
    if args.cancel_run:
        old = client.autoscientist.get(args.cancel_run)
        if old.status not in ("succeeded", "failed", "cancelled"):
            client.autoscientist.cancel(args.cancel_run)
        old = client.autoscientist.get(args.cancel_run)
        record["superseded_runs"].append({"id": old.id, "model": old.model, "status": old.status,
                                          "created_at": str(old.created_at), "reason": args.cancel_reason})
        print(f"[{now_iso()}] earlier run {old.id} ({old.model}) is now {old.status}")

    dataset_id = args.dataset_id
    if not dataset_id:
        uploaded = client.datasets.upload_file(train_csv, name=DATASET_NAME, processing_mode="raw",
                                               column_mapping=COLUMN_MAPPING)
        dataset_id = uploaded.dataset_id
        print(f"[{now_iso()}] uploaded dataset {dataset_id}")
    record["dataset_id"] = dataset_id
    record["ingested_rows"] = wait_for_ingestion(client, dataset_id)

    model, models = choose_model(client)
    if args.model:
        if args.model not in {m["id"] for m in models}:
            raise SystemExit(f"{args.model} is not in the runtime model list")
        model = args.model
    record["models_listed"] = models
    record["requested_model"] = model
    hyperparams = json.loads(args.hyperparams_json) if args.hyperparams_json else None
    record["hyperparams_override"] = hyperparams
    create_mapping = json.loads(args.create_mapping_json)
    tag = (f"{model or 'auto'}-it{args.max_iterations}-tw{args.target_win_rate}-{create_mapping.get('prompt')}-"
           f"{'hp' if hyperparams else 'auto'}")
    create_kwargs = {"dataset_id": dataset_id, "training_method": "instruction", "max_iterations": args.max_iterations,
                     "target_win_rate": args.target_win_rate,
                     "idempotency_key": f"moveguard-uiprmd-v1-{dataset_id}-{tag}"}
    if model:
        create_kwargs["model"] = model
    if hyperparams:
        create_kwargs["hyperparams"] = hyperparams
    record["create_column_mapping"] = create_mapping
    run = create_with_rate_limit_retry(client, {**create_kwargs, "column_mapping": create_mapping})
    record["run"] = run_to_dict(run)
    path = save_record(record)
    print(f"[{now_iso()}] created AutoScientist run {run.id} (status={run.status}, model={run.model}); record: {path}")

    record = poll(client, record, args.poll_s, args.max_wait_min * 60)
    run = record["run"]
    if run.get("status") == "succeeded" and run.get("download_available"):
        record["checkpoint"] = download_checkpoint(client, run["id"])
        save_record(record)
        print(f"downloaded checkpoint: {record['checkpoint']['archive']} ({record['checkpoint']['bytes']} bytes)")
    elif run.get("status") not in ("succeeded", "failed", "cancelled"):
        print(f"run {run['id']} still {run.get('status')}; resume with:\n"
              f"  ml/adaption/.venv/Scripts/python ml/adaption/poll_run.py --run-id {run['id']}")
    else:
        print(f"run {run['id']} ended with status {run.get('status')}: {run.get('error')}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
