"""Resume polling an Adaption AutoScientist run, update its record and download the best checkpoint.

Usage:
  ml/adaption/.venv/Scripts/python ml/adaption/poll_run.py [--run-id ID] [--max-wait-min 30] [--poll-s 60] [--no-download]
Without --run-id the run in ml/adaption/reports/adaption_run.json is used.
"""
from __future__ import annotations

import argparse
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from uiprmd_adaption.adaption_client import download_checkpoint, load_record, make_client, poll, save_record  # noqa: E402


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description="Poll an AutoScientist run and download its checkpoint")
    ap.add_argument("--run-id", default=None)
    ap.add_argument("--max-wait-min", type=float, default=30.0)
    ap.add_argument("--poll-s", type=float, default=60.0)
    ap.add_argument("--no-download", action="store_true")
    args = ap.parse_args(argv)

    record = load_record(args.run_id)
    run_id = args.run_id or record.get("run", {}).get("id")
    if not run_id:
        raise SystemExit("No run id given and no ml/adaption/reports/adaption_run.json record found")
    record.setdefault("run", {})["id"] = run_id
    client = make_client()
    record = poll(client, record, args.poll_s, args.max_wait_min * 60)
    run = record["run"]
    if run.get("status") == "succeeded" and run.get("download_available") and not args.no_download:
        if not record.get("checkpoint"):
            record["checkpoint"] = download_checkpoint(client, run_id)
            save_record(record)
        print(f"checkpoint: {record['checkpoint']['archive']} ({record['checkpoint']['bytes']} bytes); files: "
              f"{record['checkpoint']['files']}")
    elif run.get("status") in ("failed", "cancelled"):
        print(f"run {run_id} ended with status {run.get('status')}: {run.get('error')}")
    else:
        print(f"run {run_id} is {run.get('status')} (iterations {run.get('iterations_completed')}/"
              f"{run.get('max_iterations')}); poll again later with the same command")
    return 0


if __name__ == "__main__":
    sys.exit(main())
