"""Load KEY=VALUE secrets from D:\\MoveGuardData\\secrets\\moveguard.env without ever printing values."""
from __future__ import annotations

import os
from pathlib import Path

from .constants import DEFAULT_SECRETS_FILE


def parse_env_file(path: Path) -> dict[str, str]:
    """Minimal dotenv parser: KEY=VALUE lines, optional quotes and 'export ', '#' comments ignored."""
    values: dict[str, str] = {}
    if not path.is_file():
        return values
    for raw in path.read_text(encoding="utf-8-sig").splitlines():
        line = raw.strip()
        if not line or line.startswith("#") or "=" not in line:
            continue
        if line.startswith("export "):
            line = line[len("export "):].lstrip()
        key, _, value = line.partition("=")
        key, value = key.strip(), value.strip()
        if len(value) >= 2 and value[0] == value[-1] and value[0] in "\"'":
            value = value[1:-1]
        if key:
            values[key] = value
    return values


def load_secret(name: str, path: Path = DEFAULT_SECRETS_FILE) -> str | None:
    """Environment variable first, then the secrets file. Returns None when absent or empty."""
    value = os.environ.get(name) or parse_env_file(path).get(name)
    return value or None


def describe_secrets(path: Path = DEFAULT_SECRETS_FILE) -> dict[str, bool]:
    """Which keys are present and non-empty (names only, never values)."""
    return {k: bool(v) for k, v in parse_env_file(path).items()}
