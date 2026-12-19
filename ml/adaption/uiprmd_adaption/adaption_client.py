"""Thin helpers around the Adaption Python SDK (``adaption``): client, run records, checkpoint download.

The API key is read from the environment or D:\\MoveGuardData\\secrets\\moveguard.env and is never printed,
logged or written to any record.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import tarfile
from pathlib import Path, PurePosixPath, PureWindowsPath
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


ZSTD_MAGIC = b"\x28\xb5\x2f\xfd"


def _is_zstd(path: Path) -> bool:
    with path.open("rb") as fh:
        return fh.read(4) == ZSTD_MAGIC


def _bsdtar() -> str | None:
    """libarchive's bsdtar (ships with Windows 10+ as System32\\tar.exe) reads zstd archives."""
    import os
    import shutil

    windows_tar = Path(os.environ.get("SystemRoot", r"C:\\Windows")) / "System32" / "tar.exe"
    return str(windows_tar) if windows_tar.is_file() else shutil.which("bsdtar")


def _zstd_to_tar(archive: Path) -> Path:
    """Decompress a .tar.zst to a plain .tar WITHOUT extracting it (members are only written by tarfile below)."""
    out = archive.with_name(archive.name.split(".")[0] + ".unpacked.tar")
    try:
        import zstandard  # optional dependency

        with archive.open("rb") as src, out.open("wb") as dst:
            zstandard.ZstdDecompressor().copy_stream(src, dst)
        return out
    except ImportError:
        pass
    import subprocess

    tar = _bsdtar()
    if not tar:
        raise SystemExit(f"{archive} is zstd-compressed: pip install zstandard, or install bsdtar, then re-run")
    # "-cf out @in" re-archives the members of `in` into an uncompressed tar; nothing is extracted to disk here.
    subprocess.run([tar, "-cf", str(out), f"@{archive}"], check=True, capture_output=True)
    return out


class UnsafeArchiveError(tarfile.FilterError):
    """A checkpoint archive member that is not a plain file or folder inside the destination."""


def check_member(member: tarfile.TarInfo, dest: Path) -> None:
    """Accept only a regular file or a folder whose relative name stays inside ``dest``.

    The archive comes from a third party. The stdlib 'data' filter alone is not enough: CPython 3.13.3, which the
    local virtual environments use, lacks the 2025 tarfile fixes (CVE-2025-4517, CVE-2025-4330, CVE-2025-4138,
    CVE-2024-12718, CVE-2025-4435), whose exploits need link members. So links, devices and every other special
    member are refused, as are absolute names, drive or stream names (":"), ".." segments (either separator) and,
    on Windows, reserved device names; the resolved target path must lie inside ``dest``.
    """
    name = member.name
    if not (member.isreg() or member.isdir()):
        raise UnsafeArchiveError(f"{name!r}: links, devices and other special members are not allowed")
    segments = re.split(r"[\\/]", name)
    if (
        not name
        or "\x00" in name
        or ":" in name
        or PurePosixPath(name).is_absolute()
        or PureWindowsPath(name).anchor
        or ".." in segments
    ):
        raise UnsafeArchiveError(f"{name!r}: absolute names, drive or stream names and '..' are not allowed")
    if os.name == "nt" and any(segment and os.path.isreserved(segment) for segment in segments):
        # CON, NUL, COM1 and friends would address a device instead of creating a file.
        raise UnsafeArchiveError(f"{name!r}: reserved Windows device names are not allowed")
    root = dest.resolve()
    target = (root / name).resolve()
    if target != root and root not in target.parents:
        raise UnsafeArchiveError(f"{name!r}: resolves outside the destination folder")


def safe_extract_tgz(archive: Path, dest: Path) -> list[str]:
    """Extract a checkpoint archive (gzip/bz2/xz/plain tar or zstd tar).

    Every member is checked first (``check_member``); one unsafe member rejects the whole archive before anything
    is written. The checked members are then extracted with the stdlib 'data' filter as a second line of defence.
    """
    dest.mkdir(parents=True, exist_ok=True)
    source = _zstd_to_tar(archive) if _is_zstd(archive) else archive
    try:
        with tarfile.open(source, "r:*") as tf:
            members = tf.getmembers()
            for member in members:
                check_member(member, dest)
            tf.extractall(dest, members=members, filter="data")
            return sorted(m.name for m in members if m.isfile())
    finally:
        if source != archive:
            source.unlink(missing_ok=True)


def download_checkpoint(client, run_id: str, runs_dir: Path = DEFAULT_RUNS_DIR) -> dict:
    """Download (once) and safely extract the best checkpoint. The platform serves a zstd-compressed tar
    (magic 28 b5 2f fd, verified for run 43235ec1), so the archive is named .tar.zst when it is one."""
    out_dir = runs_dir / run_id
    out_dir.mkdir(parents=True, exist_ok=True)
    existing = [p for p in (out_dir / "best-checkpoint.tar.zst", out_dir / "best-checkpoint.tgz") if p.is_file()]
    if existing:
        archive = existing[0]
    else:
        part = out_dir / "best-checkpoint.download.part"
        with client.autoscientist.with_streaming_response.download(run_id) as response:
            response.stream_to_file(part)
        archive = out_dir / ("best-checkpoint.tar.zst" if _is_zstd(part) else "best-checkpoint.tgz")
        part.replace(archive)
    if archive.suffix == ".tgz" and _is_zstd(archive):  # an earlier download may be zstd despite the old .tgz name
        archive = archive.replace(archive.with_name("best-checkpoint.tar.zst"))
    files = safe_extract_tgz(archive, out_dir / "best-checkpoint")
    return {"archive": str(archive), "format": "tar+zstd" if archive.name.endswith(".zst") else "tar (gzip/other)",
            "bytes": archive.stat().st_size, "extracted_to": str(out_dir / "best-checkpoint"),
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
