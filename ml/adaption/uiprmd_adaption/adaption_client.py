"""Thin helpers around the Adaption Python SDK (``adaption``): client, run records, checkpoint download.

The API key is read from the environment or D:\\MoveGuardData\\secrets\\moveguard.env and is never printed,
logged or written to any record.
"""
from __future__ import annotations

import datetime as dt
import json
import tarfile
from pathlib import Path
from typing import Any

from .constants import DEFAULT_RUNS_DIR
from .secrets import load_secret

REPO_RUNS_DIR = Path(__file__).resolve().parent.parent / "reports" / "runs"  # one JSON per run (no secrets)
TERMINAL = {"succeeded", "failed", "cancelled"}


def make_client():
    from adaption import Adaption  # imported lazily so offline tooling works without the SDK

    key = load_secret("ADAPTION_API_KEY")
    if not key:
        raise SystemExit(
            "ADAPTION_API_KEY is not set (env var or D:\\MoveGuardData\\secrets\\moveguard.env). "
            "Add it, then re-run this command.")
    return Adaption(api_key=key)


def now_iso() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def run_to_dict(run: Any) -> dict:
    """Serialise an AutoscientistRun (pydantic model) to plain JSON-safe data."""
    data = run.model_dump(mode="json") if hasattr(run, "model_dump") else dict(run)
    return {k: v for k, v in data.items() if v is not None or k in ("best_win_rate", "error", "completed_at")}


def record_path(run_id: str, runs_dir: Path = DEFAULT_RUNS_DIR) -> Path:
    return runs_dir / f"{run_id}.json"


def load_record(run_id: str | None = None, runs_dir: Path = DEFAULT_RUNS_DIR) -> dict:
    """Record for run_id (D: first, then the repo copy); without run_id, the most recently updated repo record."""
    if run_id:
        for p in (record_path(run_id, runs_dir), REPO_RUNS_DIR / f"{run_id}.json"):
            if p.is_file():
                return json.loads(p.read_text(encoding="utf-8"))
        return {"run": {"id": run_id}}
    records = sorted(REPO_RUNS_DIR.glob("*.json"), key=lambda q: q.stat().st_mtime, reverse=True)
    return json.loads(records[0].read_text(encoding="utf-8")) if records else {}


def save_record(record: dict, runs_dir: Path = DEFAULT_RUNS_DIR) -> Path:
    """Persist the run record to D:\\MoveGuardData\\runs\\adaption\\<run_id>.json and the repo report copy."""
    run_id = record["run"]["id"]
    record["updated_at"] = now_iso()
    runs_dir.mkdir(parents=True, exist_ok=True)
    text = json.dumps(record, indent=2, default=str)
    p = record_path(run_id, runs_dir)
    p.write_text(text, encoding="utf-8")
    REPO_RUNS_DIR.mkdir(parents=True, exist_ok=True)
    (REPO_RUNS_DIR / f"{run_id}.json").write_text(text, encoding="utf-8")
    return p


def safe_extract_tgz(archive: Path, dest: Path) -> list[str]:
    """Extract a checkpoint archive with the stdlib 'data' filter (blocks traversal, links, devices)."""
    dest.mkdir(parents=True, exist_ok=True)
    with tarfile.open(archive, "r:*") as tf:
        tf.extractall(dest, filter="data")
        return sorted(m.name for m in tf.getmembers() if m.isfile())


def download_checkpoint(client, run_id: str, runs_dir: Path = DEFAULT_RUNS_DIR) -> dict:
    out_dir = runs_dir / run_id
    out_dir.mkdir(parents=True, exist_ok=True)
    archive = out_dir / "best-checkpoint.tgz"
    part = archive.with_suffix(".tgz.part")
    with client.autoscientist.with_streaming_response.download(run_id) as response:
        response.stream_to_file(part)
    part.replace(archive)
    files = safe_extract_tgz(archive, out_dir / "best-checkpoint")
    return {"archive": str(archive), "bytes": archive.stat().st_size, "extracted_to": str(out_dir / "best-checkpoint"),
            "files": files, "downloaded_at": now_iso()}


def _is_transient(exc: Exception) -> bool:
    """Connection failures, timeouts, 429 and 5xx are worth retrying; auth/validation errors are not."""
    try:
        from adaption import APIConnectionError, APIStatusError
    except ImportError:  # pragma: no cover - SDK always present when polling
        return False
    if isinstance(exc, APIConnectionError):  # includes APITimeoutError
        return True
    return isinstance(exc, APIStatusError) and (exc.status_code == 429 or exc.status_code >= 500)


def poll(client, record: dict, interval_s: float, max_wait_s: float, log=print) -> dict:
    """Poll a run until it is terminal or max_wait_s elapses; saves the record after every poll."""
    import time

    run_id = record["run"]["id"]
    deadline = time.monotonic() + max_wait_s
    last = None
    failures = 0
    while True:
        try:
            run = client.autoscientist.get(run_id)
        except Exception as exc:  # transient network/API errors: the run keeps training server-side, keep polling
            if not _is_transient(exc) or failures >= 20 or time.monotonic() >= deadline:
                raise
            failures += 1
            log(f"[{now_iso()}] poll error ({type(exc).__name__}); retry {failures}/20 in {interval_s:.0f} s")
            time.sleep(interval_s)
            continue
        failures = 0
        record["run"] = run_to_dict(run)
        save_record(record)
        state = (run.status, run.iterations_completed, run.max_iterations, run.best_win_rate, run.download_available)
        if state != last:
            log(f"[{now_iso()}] run {run_id}: status={run.status} iterations={run.iterations_completed}/"
                f"{run.max_iterations} best_win_rate={run.best_win_rate} download_available={run.download_available}")
            last = state
        if run.status in TERMINAL or time.monotonic() >= deadline:
            return record
        time.sleep(interval_s)
