"""Trained risk model contract (ANALYSIS_SPEC §10, docs/MODEL.md). No model ships with MoveGuard.

- An artifact is loaded only from `RISK_MODEL_PATH` (ONNX, via the optional `onnxruntime` dependency, imported
  lazily). Without it `load_risk_model` returns None, capabilities report `riskModel.available = false` and the
  development heuristic is used and labelled `heuristic-dev`.
- Input `float32[1, 60, 33, 4]`: 60 frames at 30 Hz of `x, y, z, visibility`, hip-centred and scaled by torso
  length, in windows centred on detected events (landing initial contact, squat bottom, foot strike).
  `build_windows` implements this with linear resampling on raw landmarks; a trained artifact must declare the
  same normalisation (model card / registry) before it is enabled.
- Output `classProbs[3]` (low, moderate, elevated), `tagProbs[12]` (ErrorTagId order), `calibratedConfidence`.
  Score `round(100 · (0.5·p_moderate + 1.0·p_elevated))`; window outputs are averaged; confidence is the minimum
  of tracking confidence and calibrated model confidence. No accuracy is claimed anywhere.
"""

from __future__ import annotations

import logging
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Protocol

import numpy as np

from app.schemas.common import ERROR_TAG_IDS

log = logging.getLogger("moveguard.risk")

WINDOW_FRAMES = 60
RATE_HZ = 30.0
MAX_GAP_MS = 200.0
EVENT_KEYS = ("initialContactT", "initialContactLeftT", "initialContactRightT", "bottomT", "strikeT")
MODEL_LIMITATIONS = (
    "Scored by a trained model; its evaluation and known limitations are documented in its model card.",
    "Single 2D camera view: some movement directions cannot be measured precisely.",
    "Screening indicator only. Not a diagnosis and not an injury probability.",
)


@dataclass(frozen=True)
class ModelPrediction:
    class_probs: tuple[float, float, float]
    tag_probs: dict[str, float]
    calibrated_confidence: float


class RiskModel(Protocol):
    version: str

    def predict(self, window: np.ndarray) -> ModelPrediction:
        """`window`: float32 `[1, 60, 33, 4]`."""
        ...


def _probability(value: Any) -> float:
    number = float(value)
    if not math.isfinite(number) or not 0.0 <= number <= 1.0:
        raise ValueError("model output outside [0, 1]")
    return number


class OnnxRiskModel:
    def __init__(self, path: Path) -> None:
        import onnxruntime as ort  # optional dependency

        self._session = ort.InferenceSession(str(path), providers=["CPUExecutionProvider"])
        inputs = self._session.get_inputs()
        if len(inputs) != 1 or list(inputs[0].shape)[1:] != [WINDOW_FRAMES, 33, 4]:
            raise ValueError("unexpected model input signature")
        self._input = inputs[0].name
        names = {o.name for o in self._session.get_outputs()}
        if not {"classProbs", "tagProbs", "calibratedConfidence"} <= names:
            raise ValueError("unexpected model outputs")
        meta = self._session.get_modelmeta().custom_metadata_map or {}
        self.version = str(meta.get("version") or path.stem)[:80]

    def predict(self, window: np.ndarray) -> ModelPrediction:
        class_probs, tag_probs, confidence = self._session.run(
            ["classProbs", "tagProbs", "calibratedConfidence"], {self._input: window.astype(np.float32)}
        )
        classes = np.asarray(class_probs, dtype=np.float64).reshape(-1)
        tags = np.asarray(tag_probs, dtype=np.float64).reshape(-1)
        if classes.size != 3 or tags.size != len(ERROR_TAG_IDS):
            raise ValueError("unexpected model output shape")
        return ModelPrediction(
            class_probs=(_probability(classes[0]), _probability(classes[1]), _probability(classes[2])),
            tag_probs={tag: _probability(p) for tag, p in zip(ERROR_TAG_IDS, tags, strict=True)},
            calibrated_confidence=_probability(np.asarray(confidence).reshape(-1)[0]),
        )


def load_risk_model(path: str | None) -> RiskModel | None:
    if not path:
        return None
    artifact = Path(path)
    if not artifact.is_file():
        log.warning("risk_model_missing", extra={"event": "risk_model_missing"})
        return None
    try:
        model = OnnxRiskModel(artifact)
    except ImportError:
        log.warning("risk_model_runtime_missing", extra={"event": "risk_model_runtime_missing", "detail": "onnxruntime"})
        return None
    except Exception as exc:  # noqa: BLE001 - any loader failure means "no model"; never crash startup
        log.error("risk_model_invalid", extra={"event": "risk_model_invalid", "error": type(exc).__name__})
        return None
    log.info("risk_model_loaded", extra={"event": "risk_model_loaded", "version": model.version})
    return model


# ------------------------------------------------------------------------------------ windows


def _event_times(features: dict) -> list[float]:
    times: list[float] = []
    for rep in features.get("reps") or []:
        if not rep.get("valid"):
            continue
        events = rep.get("events") or {}
        chosen = next((events[k] for k in EVENT_KEYS if isinstance(events.get(k), (int, float))), None)
        if chosen is None:
            chosen = (float(rep.get("startT", 0.0)) + float(rep.get("endT", 0.0))) / 2.0
        times.append(float(chosen))
    return times


def build_windows(submission: dict, features: dict) -> np.ndarray | None:
    """`float32[n, 60, 33, 4]` windows centred on detected events, or None when no complete window exists."""
    frames = submission.get("frames") or {}
    t_all = np.asarray(frames.get("t") or [], dtype=np.float64)
    landmarks = frames.get("landmarks") or []
    present = [i for i, frame in enumerate(landmarks) if frame is not None]
    if len(present) < 2:
        return None
    t = t_all[present]
    data = np.asarray([landmarks[i] for i in present], dtype=np.float64).reshape(len(present), 132)
    video = submission.get("video") or {}
    width, height = float(video.get("width", 1)), float(video.get("height", 1))
    step = 1000.0 / RATE_HZ
    windows: list[np.ndarray] = []
    for centre in _event_times(features):
        targets = centre + (np.arange(WINDOW_FRAMES) - WINDOW_FRAMES // 2) * step
        if targets[0] < t[0] or targets[-1] > t[-1]:
            continue
        right = np.clip(np.searchsorted(t, targets), 1, len(t) - 1)
        if np.any(t[right] - t[right - 1] > MAX_GAP_MS):
            continue
        sampled = np.stack([np.interp(targets, t, data[:, k]) for k in range(132)], axis=1).reshape(-1, 33, 4)
        xyz = sampled[:, :, :3] * np.array([width, height, width])
        mid_hip = (xyz[:, 23] + xyz[:, 24]) / 2.0
        mid_shoulder = (xyz[:, 11] + xyz[:, 12]) / 2.0
        torso = float(np.median(np.linalg.norm((mid_shoulder - mid_hip)[:, :2], axis=1)))
        if not math.isfinite(torso) or torso <= 1e-6:
            continue
        normalised = np.concatenate([(xyz - mid_hip[:, None, :]) / torso, sampled[:, :, 3:4]], axis=2)
        windows.append(normalised.astype(np.float32))
    return np.stack(windows) if windows else None


# ------------------------------------------------------------------------------------ scoring


def _level(confidence: float) -> str:
    return "high" if confidence >= 0.8 else "medium" if confidence >= 0.6 else "low"


def risk_from_predictions(predictions: list[ModelPrediction], tracking_confidence: float, version: str) -> dict:
    """Aggregate window predictions into a `RiskResult` dict (`source: "model"`)."""
    classes = np.mean([p.class_probs for p in predictions], axis=0)
    confidence = round(min(float(tracking_confidence), float(np.mean([p.calibrated_confidence for p in predictions]))), 3)
    level = _level(confidence)
    base = {"confidence": confidence, "confidenceLevel": level, "source": "model", "modelVersion": version}
    base["limitations"] = list(MODEL_LIMITATIONS)
    if level == "low":
        return {**base, "status": "retake_required", "tags": [], "retakeReasons": ["low_confidence"]}
    score = int(round(100.0 * (0.5 * float(classes[1]) + 1.0 * float(classes[2]))))
    category = "low" if score < 35 else "moderate" if score < 65 else "elevated"
    tag_means = {tag: float(np.mean([p.tag_probs[tag] for p in predictions])) for tag in ERROR_TAG_IDS}
    tags = [
        {"id": tag, "severity": round(p, 3), "metricIds": []}
        for tag, p in sorted(tag_means.items(), key=lambda item: item[1], reverse=True)
        if p >= 0.5
    ]
    return {**base, "status": "scored", "score": score, "category": category, "tags": tags}


def score_with_model(model: RiskModel, submission: dict, features: dict) -> dict | None:
    """Model `RiskResult`, or None when no complete window could be built (caller falls back to the heuristic)."""
    windows = build_windows(submission, features)
    if windows is None:
        log.info("risk_model_no_window", extra={"event": "risk_model_no_window"})
        return None
    predictions = [model.predict(window[None, ...]) for window in windows]
    tracking_confidence = float((features.get("tracking") or {}).get("confidence", 0.0))
    return risk_from_predictions(predictions, tracking_confidence, model.version)
