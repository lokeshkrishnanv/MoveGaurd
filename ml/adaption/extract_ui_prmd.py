"""Path-traversal-safe extraction of the UI-PRMD segmented Vicon episodes.

Only the members this pipeline needs are extracted (segmented Vicon positions + angles, correct and
incorrect sets) from the md5-verified Zenodo archives into
``D:\\MoveGuardData\\raw\\ui_prmd\\zenodo-23104965\\extracted\\``. Nothing is copied into the repository.

Safety rules applied to every member:
- the member name must match a strict allow-list pattern (no other files are written);
- absolute paths, drive letters, backslashes and ``..`` components are rejected;
- the resolved target must stay inside the destination directory;
- per-member uncompressed size is capped (zip-bomb guard) and the CRC is checked by ``zipfile`` on read.

Usage:  python ml/adaption/extract_ui_prmd.py [--raw-dir DIR] [--dest DIR]
Standard library only, so it can run before the venv exists.
"""
from __future__ import annotations

import argparse
import re
import shutil
import sys
import zipfile
from pathlib import Path, PurePosixPath

DEFAULT_RAW = Path(r"D:\MoveGuardData\raw\ui_prmd\zenodo-23104965")
ARCHIVES = ("Segmented Movements.zip", "Incorrect Segmented Movements.zip")
MEMBER_RE = re.compile(
    r"^(Incorrect )?Segmented Movements/Vicon/(Positions|Angles)/"
    r"m(0[1-9]|10)_s(0[1-9]|10)_e(0[1-9]|10)_(positions|angles)(_inc)?\.txt$"
)
MAX_MEMBER_BYTES = 8 * 1024 * 1024  # largest segmented Vicon episode is well under 2 MB


def safe_target(dest: Path, member_name: str) -> Path | None:
    """Return the safe output path for an allow-listed member name, or None if it must be skipped."""
    if "\\" in member_name or member_name.startswith("/") or re.match(r"^[A-Za-z]:", member_name):
        return None
    parts = PurePosixPath(member_name).parts
    if any(p in ("..", ".", "") for p in parts):
        return None
    if not MEMBER_RE.match(member_name):
        return None
    target = (dest / Path(*parts)).resolve()
    dest_resolved = dest.resolve()
    if dest_resolved not in target.parents:
        return None
    return target


def extract(raw_dir: Path, dest: Path) -> dict[str, int]:
    dest.mkdir(parents=True, exist_ok=True)
    counts = {"extracted": 0, "already_present": 0, "skipped_not_allowed": 0}
    for archive_name in ARCHIVES:
        archive = raw_dir / archive_name
        if not archive.is_file():
            raise FileNotFoundError(f"Missing archive: {archive}")
        with zipfile.ZipFile(archive) as zf:
            for info in zf.infolist():
                if info.is_dir():
                    continue
                target = safe_target(dest, info.filename)
                if target is None:
                    counts["skipped_not_allowed"] += 1
                    continue
                if info.file_size > MAX_MEMBER_BYTES:
                    raise ValueError(f"Member too large, refusing: {info.filename} ({info.file_size} bytes)")
                if target.is_file() and target.stat().st_size == info.file_size:
                    counts["already_present"] += 1
                    continue
                target.parent.mkdir(parents=True, exist_ok=True)
                tmp = target.with_suffix(target.suffix + ".part")
                with zf.open(info) as src, open(tmp, "wb") as out:  # zipfile verifies CRC-32 at EOF
                    shutil.copyfileobj(src, out, length=1024 * 1024)
                tmp.replace(target)
                counts["extracted"] += 1
    return counts


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--raw-dir", type=Path, default=DEFAULT_RAW)
    ap.add_argument("--dest", type=Path, default=None, help="default: <raw-dir>/extracted")
    args = ap.parse_args(argv)
    dest = args.dest or (args.raw_dir / "extracted")
    counts = extract(args.raw_dir, dest)
    print(f"UI-PRMD Vicon segmented episodes -> {dest}: {counts}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
