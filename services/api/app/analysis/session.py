"""The API wire format (`AssessmentSubmission`) as arrays: `fromSubmission` (packages/core/src/analysis/submission.ts)
and `sanitizeFrames` (features.ts).

A frame's landmarks are kept only when they are a list of exactly 132 numbers (33 × x, y, z, visibility); anything
else becomes a frame without a pose, never an error.
"""

from __future__ import annotations

import math
from dataclasses import dataclass
from typing import Any

import numpy as np

from app.analysis.constants import LANDMARK_COUNT, NUMBERS_PER_FRAME


_PLAIN_NUMBER_TYPES = frozenset((float, int))


def _is_number(value: Any) -> bool:
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _is_flat(frame: Any) -> bool:
    """A list of exactly 132 numbers (bool is not a number, as in JavaScript)."""
    if not isinstance(frame, (list, tuple)) or len(frame) != NUMBERS_PER_FRAME:
        return False
    # Fast path for JSON input (plain floats and ints); other number types (subclasses) take the slow check.
    return set(map(type, frame)) <= _PLAIN_NUMBER_TYPES or all(_is_number(v) for v in frame)


def _time(value: Any) -> float:
    return float(value) if _is_number(value) else math.nan


@dataclass(frozen=True)
class Frames:
    """Frames on their own clock. `image` / `world` are `(F, 33, 4)` arrays (x, y, z, visibility), NaN where a frame
    has no landmarks; `has_image` / `has_world` flag the frames that have them."""

    t: np.ndarray
    image: np.ndarray
    has_image: np.ndarray
    world: np.ndarray
    has_world: np.ndarray

    @property
    def count(self) -> int:
        return int(self.t.size)

    def take(self, keep: np.ndarray) -> Frames:
        return Frames(self.t[keep], self.image[keep], self.has_image[keep], self.world[keep], self.has_world[keep])


def _stack(entries: list[Any], count: int) -> tuple[np.ndarray, np.ndarray]:
    present = np.zeros(count, dtype=bool)
    data = np.full((count, NUMBERS_PER_FRAME), np.nan, dtype=np.float64)
    rows = [i for i in range(min(count, len(entries))) if _is_flat(entries[i])]
    if rows:
        present[rows] = True
        data[rows] = np.asarray([entries[i] for i in rows], dtype=np.float64)
    return data.reshape(count, LANDMARK_COUNT, 4), present


def frames_from_submission(submission: dict[str, Any]) -> Frames:
    """Every frame of the submission (`fromSubmission`): times as given, malformed landmark arrays as missing."""
    frames = submission.get("frames") if isinstance(submission.get("frames"), dict) else {}
    raw_t = frames.get("t") if isinstance(frames.get("t"), list) else []
    count = len(raw_t)
    landmarks = frames.get("landmarks") if isinstance(frames.get("landmarks"), list) else []
    world = frames.get("world") if isinstance(frames.get("world"), list) else None
    image, has_image = _stack(landmarks, count)
    if world is None:
        world_data = np.full((count, LANDMARK_COUNT, 4), np.nan, dtype=np.float64)
        has_world = np.zeros(count, dtype=bool)
    else:
        world_data, has_world = _stack(world, count)
    t = np.asarray([_time(v) for v in raw_t], dtype=np.float64)
    return Frames(t, image, has_image, world_data, has_world)


def sanitize_frames(frames: Frames) -> Frames:
    """Frames with finite, strictly increasing timestamps; the others are dropped, never reordered."""
    keep = np.zeros(frames.count, dtype=bool)
    previous = -math.inf
    for i, value in enumerate(frames.t.tolist()):
        if math.isfinite(value) and value > previous:
            keep[i] = True
            previous = value
    return frames.take(keep)


@dataclass(frozen=True)
class Video:
    width: float
    height: float
    mirrored: bool

    @property
    def valid(self) -> bool:
        return math.isfinite(self.width) and math.isfinite(self.height) and self.width > 0 and self.height > 0


def video_from_submission(submission: dict[str, Any]) -> Video:
    video = submission.get("video") if isinstance(submission.get("video"), dict) else {}
    width = video.get("width")
    height = video.get("height")
    return Video(
        width=float(width) if _is_number(width) else math.nan,
        height=float(height) if _is_number(height) else math.nan,
        mirrored=bool(video.get("mirrored")),
    )
