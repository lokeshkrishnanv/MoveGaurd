"""Discovery and parsing of extracted UI-PRMD segmented Vicon episodes (comma-delimited, no header)."""
from __future__ import annotations

import re
from dataclasses import dataclass
from pathlib import Path

import numpy as np
import pandas as pd

ANGLES_RE = re.compile(r"^m(?P<ex>0[1-9]|10)_s(?P<subj>0[1-9]|10)_e(?P<ep>0[1-9]|10)_angles(?P<inc>_inc)?\.txt$")
SETS = (("correct", "Segmented Movements", ""), ("incorrect", "Incorrect Segmented Movements", "_inc"))


@dataclass(frozen=True)
class Episode:
    exercise: str  # m01..m10
    subject: str  # s01..s10
    episode: str  # e01..e10
    form: str  # correct | incorrect (performer intent, per file name)
    angles_path: Path
    positions_path: Path

    @property
    def key(self) -> str:
        return f"{self.exercise}_{self.subject}_{self.episode}_{self.form}"


def discover_episodes(extracted_dir: Path) -> list[Episode]:
    episodes: list[Episode] = []
    for form, folder, suffix in SETS:
        angle_dir = extracted_dir / folder / "Vicon" / "Angles"
        pos_dir = extracted_dir / folder / "Vicon" / "Positions"
        if not angle_dir.is_dir():
            raise FileNotFoundError(f"Missing {angle_dir}; run ml/adaption/extract_ui_prmd.py first")
        for p in sorted(angle_dir.iterdir()):
            m = ANGLES_RE.match(p.name)
            if not m or (m.group("inc") or "") != suffix:
                continue
            ex, subj, ep = f"m{m.group('ex')}", f"s{m.group('subj')}", f"e{m.group('ep')}"
            pos = pos_dir / f"{ex}_{subj}_{ep}_positions{suffix}.txt"
            episodes.append(Episode(ex, subj, ep, form, p, pos))
    return episodes


def read_matrix(path: Path, n_cols: int = 117) -> np.ndarray:
    """Read a comma-delimited numeric matrix; raises ValueError on an unexpected column count."""
    df = pd.read_csv(path, header=None, dtype=np.float64, engine="c")
    arr = df.to_numpy()
    if arr.ndim != 2 or arr.shape[1] != n_cols:
        raise ValueError(f"{path.name}: expected {n_cols} columns, got {arr.shape}")
    return arr
