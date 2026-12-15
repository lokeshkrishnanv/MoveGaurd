"""MoveGuard ML pipeline: dataset registry, unified schema, joint topologies and (later) training.

Capability status (completed / partial / planned) lives in ``docs/ML_STATUS.md``.
Architecture: ``docs/ML_ARCHITECTURE.md``. Scope: ``docs/brief/AI_TRAINING_SPEC.md``.

This module stays import-light on purpose (the CLI imports it on every call).
"""

from __future__ import annotations

import functools
import importlib.util
import subprocess
from pathlib import Path

__all__ = ["__version__", "code_version", "core_available"]

__version__ = "0.1.0"


@functools.lru_cache(maxsize=1)
def code_version() -> str:
    """Package version plus the git commit when the repository is a git checkout.

    Used in provenance fields (``RecordingMeta.code_version``, run records). Never raises.
    """
    repo = Path(__file__).resolve().parents[2]
    try:
        out = subprocess.run(
            ["git", "-C", str(repo), "rev-parse", "--short=12", "HEAD"],
            capture_output=True,
            text=True,
            timeout=5,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return f"{__version__}+nogit"
    sha = out.stdout.strip()
    if out.returncode != 0 or not sha:
        return f"{__version__}+nogit"
    return f"{__version__}+git.{sha}"


def core_available() -> tuple[bool, str]:
    """Whether the shared feature package ``moveguard_core`` (packages/core-py) is importable.

    It is written in parallel by another workstream; the ML pipeline treats it as optional until then.
    Returns ``(available, detail)``.
    """
    try:
        spec = importlib.util.find_spec("moveguard_core")
    except (ImportError, ValueError) as exc:  # broken parent package or invalid spec
        return False, f"moveguard_core could not be located: {exc}"
    if spec is None:
        return False, "moveguard_core is not installed (pip install -e ../packages/core-py once it exists)"
    try:
        module = importlib.import_module("moveguard_core")
    except Exception as exc:  # noqa: BLE001 - report any import failure honestly
        return False, f"moveguard_core is installed but failed to import: {type(exc).__name__}: {exc}"
    version = getattr(module, "__version__", "unknown version")
    return True, f"moveguard_core {version} ({Path(str(module.__file__)).parent})"
