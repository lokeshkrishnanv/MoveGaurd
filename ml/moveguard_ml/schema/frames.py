"""Frame-level data container shared by the schema IO and the topology code.

A :class:`FrameSet` holds per-frame joint positions and confidences for one recording in one joint
convention (topology). Conventions:

- ``t``: seconds, strictly increasing, finite (``frame_timestamp`` in AI_TRAINING_SPEC §4).
- ``positions``: shape ``(T, J, 3)``. NaN means *missing* (not provided or not tracked). Values are
  never fabricated. Within a frame, x and y are either both present or both NaN; z may be NaN on its own
  (depth unavailable).
- ``confidence``: shape ``(T, J)``, in [0, 1] or NaN when the source gives no confidence. Its meaning is
  source specific (MediaPipe visibility, Kinect tracking state, mocap gaps); adapters document it.

Wide table layout (Parquet): column ``t`` plus ``<joint>_x``, ``<joint>_y``, ``<joint>_z``, ``<joint>_conf``
for every joint, in topology order.
"""

from __future__ import annotations

import re
from collections.abc import Sequence
from dataclasses import dataclass, field
from typing import TYPE_CHECKING

import numpy as np

if TYPE_CHECKING:
    import pandas as pd

__all__ = ["COORD_SUFFIXES", "FrameSet", "frame_columns", "validate_frame_arrays"]

COORD_SUFFIXES = ("x", "y", "z")
_JOINT_NAME = re.compile(r"^[A-Za-z0-9_]+$")


def frame_columns(joint_names: Sequence[str]) -> list[str]:
    """Column order of the wide frame table for ``joint_names``."""
    cols = ["t"]
    for name in joint_names:
        cols.extend([f"{name}_x", f"{name}_y", f"{name}_z", f"{name}_conf"])
    return cols


def validate_frame_arrays(
    t: np.ndarray, positions: np.ndarray, confidence: np.ndarray, joint_names: Sequence[str]
) -> list[str]:
    """Return a list of human-readable problems (empty when valid)."""
    issues: list[str] = []
    names = list(joint_names)
    if len(set(names)) != len(names):
        issues.append("joint names are not unique")
    bad = [n for n in names if not _JOINT_NAME.fullmatch(n)]
    if bad:
        issues.append(f"joint names must match [A-Za-z0-9_]+: {bad[:5]}")
    if t.ndim != 1:
        issues.append(f"t must be 1-D, got shape {t.shape}")
        return issues
    n_frames, n_joints = t.shape[0], len(names)
    if n_frames == 0:
        issues.append("no frames")
    if positions.shape != (n_frames, n_joints, 3):
        issues.append(f"positions shape {positions.shape} != {(n_frames, n_joints, 3)}")
    if confidence.shape != (n_frames, n_joints):
        issues.append(f"confidence shape {confidence.shape} != {(n_frames, n_joints)}")
    if issues:
        return issues
    if not np.all(np.isfinite(t)):
        issues.append("t contains NaN or infinite values (timestamps are required for every frame)")
    elif n_frames > 1:
        steps = np.diff(t)
        if np.any(steps <= 0):
            first = int(np.argmax(steps <= 0))
            issues.append(
                f"t must be strictly increasing; t[{first}]={t[first]!r} >= t[{first + 1}]={t[first + 1]!r}"
            )
    if np.any(np.isinf(positions)):
        issues.append("positions contain infinite values (use NaN for missing)")
    xy_nan = np.isnan(positions[..., :2])
    mixed = xy_nan[..., 0] != xy_nan[..., 1]
    if np.any(mixed):
        f, j = np.argwhere(mixed)[0]
        issues.append(f"x and y must be both present or both NaN (frame {f}, joint {names[j]!r})")
    if np.any(np.isinf(confidence)):
        issues.append("confidence contains infinite values")
    finite_conf = confidence[np.isfinite(confidence)]
    if finite_conf.size and (finite_conf.min() < 0.0 or finite_conf.max() > 1.0):
        issues.append(
            f"confidence must be in [0, 1] or NaN (found range {finite_conf.min():.4g}..{finite_conf.max():.4g})"
        )
    return issues


@dataclass(eq=False)
class FrameSet:
    """Per-frame joints of one recording in one topology. See module docstring for conventions."""

    t: np.ndarray
    positions: np.ndarray
    confidence: np.ndarray
    joint_names: tuple[str, ...]
    topology: str
    _index: dict[str, int] = field(init=False, repr=False, compare=False)

    def __post_init__(self) -> None:
        self.t = np.asarray(self.t, dtype=np.float64)
        self.positions = np.asarray(self.positions, dtype=np.float64)
        self.confidence = np.asarray(self.confidence, dtype=np.float64)
        self.joint_names = tuple(self.joint_names)
        self._index = {name: i for i, name in enumerate(self.joint_names)}

    @classmethod
    def empty_like(cls, t: np.ndarray, joint_names: Sequence[str], topology: str) -> FrameSet:
        """All-missing frames (NaN positions and confidence) on the time base ``t``."""
        n = len(t)
        return cls(
            t=np.array(t, dtype=np.float64),
            positions=np.full((n, len(joint_names), 3), np.nan),
            confidence=np.full((n, len(joint_names)), np.nan),
            joint_names=tuple(joint_names),
            topology=topology,
        )

    @property
    def n_frames(self) -> int:
        return int(self.t.shape[0])

    @property
    def n_joints(self) -> int:
        return len(self.joint_names)

    def joint_index(self, name: str) -> int:
        try:
            return self._index[name]
        except KeyError:
            raise KeyError(f"joint {name!r} is not in topology {self.topology!r}") from None

    def joint(self, name: str) -> np.ndarray:
        """Positions of one joint, shape ``(T, 3)`` (a view)."""
        return self.positions[:, self.joint_index(name), :]

    def copy(self) -> FrameSet:
        return FrameSet(self.t.copy(), self.positions.copy(), self.confidence.copy(), self.joint_names, self.topology)

    def validate(self) -> list[str]:
        return validate_frame_arrays(self.t, self.positions, self.confidence, self.joint_names)

    def joints_with_data(self) -> list[str]:
        """Joints that have at least one present (non-NaN x/y) frame."""
        present = ~np.isnan(self.positions[..., 0])
        return [name for j, name in enumerate(self.joint_names) if bool(present[:, j].any())]

    def select(self, joint_names: Sequence[str], topology: str | None = None) -> FrameSet:
        """A copy restricted to ``joint_names`` (e.g. the MG15 subset of canonical frames)."""
        idx = [self.joint_index(n) for n in joint_names]
        return FrameSet(
            self.t.copy(),
            self.positions[:, idx, :].copy(),
            self.confidence[:, idx].copy(),
            tuple(joint_names),
            topology or self.topology,
        )

    def to_dataframe(self) -> pd.DataFrame:
        """Wide table: ``t`` + ``<joint>_x/_y/_z/_conf`` columns (float64)."""
        import pandas as pd

        data: dict[str, np.ndarray] = {"t": self.t}
        for j, name in enumerate(self.joint_names):
            data[f"{name}_x"] = self.positions[:, j, 0]
            data[f"{name}_y"] = self.positions[:, j, 1]
            data[f"{name}_z"] = self.positions[:, j, 2]
            data[f"{name}_conf"] = self.confidence[:, j]
        return pd.DataFrame(data, columns=frame_columns(self.joint_names))

    @classmethod
    def from_dataframe(cls, df: pd.DataFrame, topology: str, joint_names: Sequence[str] | None = None) -> FrameSet:
        """Inverse of :meth:`to_dataframe`. Joint names are inferred from ``*_conf`` columns if not given."""
        if joint_names is None:
            joint_names = [c[: -len("_conf")] for c in df.columns if c.endswith("_conf")]
        expected = frame_columns(joint_names)
        missing = [c for c in expected if c not in df.columns]
        if missing:
            raise ValueError(f"frame table is missing columns: {missing[:8]}")
        extra = [c for c in df.columns if c not in set(expected)]
        if extra:
            raise ValueError(f"frame table has unexpected columns: {extra[:8]}")
        n = len(df)
        positions = np.empty((n, len(joint_names), 3), dtype=np.float64)
        confidence = np.empty((n, len(joint_names)), dtype=np.float64)
        for j, name in enumerate(joint_names):
            for k, axis in enumerate(COORD_SUFFIXES):
                positions[:, j, k] = df[f"{name}_{axis}"].to_numpy(dtype=np.float64, na_value=np.nan)
            confidence[:, j] = df[f"{name}_conf"].to_numpy(dtype=np.float64, na_value=np.nan)
        t = df["t"].to_numpy(dtype=np.float64, na_value=np.nan)
        return cls(t, positions, confidence, tuple(joint_names), topology)
