"""Resumable, sha256-verified download of the Qwen/Qwen3.5-2B base weights into the local Hugging Face cache.

The Adaption checkpoint is a LoRA adapter; evaluating it offline (evaluate_adaption.py local) needs the 4.5 GB
base weights. huggingface_hub restarts from zero after a dropped connection on some networks, so this script
resumes with HTTP Range requests, verifies the LFS sha256 and then places the file in the cache snapshot so
transformers finds it (HF_HOME=D:\\MoveGuardData\\hf-cache, the default used by evaluate_adaption.py).
The small config/tokenizer files must already be in the snapshot (a first `snapshot_download` fetches them).

Usage: ml/adaption/.venv/Scripts/python ml/adaption/fetch_base_weights.py   (re-run to resume)
"""
from __future__ import annotations

import hashlib
import os
import sys
import time
from pathlib import Path

import httpx

REPO = "Qwen/Qwen3.5-2B"
REVISION = "15852e8c16360a2fea060d615a32b45270f8a8fc"  # pinned snapshot (2026-12-15)
FILENAME = "model.safetensors-00001-of-00001.safetensors"
SHA256 = "aa33250c4fc64891ddfaba3a314fd9542ea371843c387178b425fbcc5ed680b1"  # LFS oid of FILENAME at REVISION
HF_HOME = Path(os.environ.get("HF_HOME", r"D:\MoveGuardData\hf-cache"))
SNAPSHOT = HF_HOME / "hub" / f"models--{REPO.replace('/', '--')}" / "snapshots" / REVISION


def sha256_of(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for block in iter(lambda: f.read(1 << 24), b""):
            h.update(block)
    return h.hexdigest()


def main() -> int:
    final = SNAPSHOT / FILENAME
    if final.is_file():
        print(f"already present: {final}")
        return 0
    part = HF_HOME / f"{FILENAME}.part"
    url = f"https://huggingface.co/{REPO}/resolve/{REVISION}/{FILENAME}"
    total = None
    for attempt in range(500):
        have = part.stat().st_size if part.exists() else 0
        if total is not None and have >= total:
            break
        try:
            headers = {"Range": f"bytes={have}-"} if have else {}
            with httpx.Client(follow_redirects=True, timeout=httpx.Timeout(30.0, read=60.0)) as client:
                with client.stream("GET", url, headers=headers) as r:
                    if r.status_code == 416:  # nothing left to fetch
                        break
                    r.raise_for_status()
                    if have and r.status_code != 206:  # server ignored the range: start over
                        have = 0
                        part.write_bytes(b"")
                    total = have + int(r.headers.get("content-length", 0))
                    with part.open("ab") as f:
                        last = time.monotonic()
                        for chunk in r.iter_bytes(1 << 20):
                            f.write(chunk)
                            if time.monotonic() - last > 60:
                                print(f"{time.strftime('%H:%M:%S')} {f.tell() / 1e6:.0f}/{total / 1e6:.0f} MB", flush=True)
                                last = time.monotonic()
        except (httpx.HTTPError, OSError) as exc:
            print(f"attempt {attempt}: {type(exc).__name__}; resuming at {part.stat().st_size if part.exists() else 0} bytes",
                  flush=True)
            time.sleep(5)
    digest = sha256_of(part)
    if digest != SHA256:
        print(f"sha256 mismatch ({digest}); delete {part} and re-run", file=sys.stderr)
        return 1
    SNAPSHOT.mkdir(parents=True, exist_ok=True)
    os.replace(part, final)
    print(f"done: {final} ({final.stat().st_size} bytes, sha256 verified)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
