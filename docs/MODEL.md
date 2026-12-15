# MoveGuard risk model: plan, contract and current status

## Current status (14 December 2026)

**No trained risk model exists yet.** Nothing in this repository claims model accuracy.

Until a model is trained and evaluated, every score comes from the **development heuristic** in [ANALYSIS_SPEC.md §9](ANALYSIS_SPEC.md): transparent rules over measured features with thresholds stored in `packages/core/data/thresholds.json`. The heuristic is:

- labelled everywhere it appears (`source: "heuristic-dev"`, shown to users as "Development heuristic (not validated)");
- never described as an injury probability;
- withheld (`retake_required`) when tracking confidence is low or too few measurements are available.

The server exposes `GET /v1/capabilities` → `riskModel.available: false` until an artifact is configured.

## Integration contract (ready now)

| Item | Value |
|---|---|
| Location | `services/api/app/risk/model.py` (`RiskModel` protocol + loader) |
| Configuration | `RISK_MODEL_PATH` (server env). Absent → heuristic. |
| Format | ONNX (loaded lazily with `onnxruntime`, an optional dependency) |
| Input | `float32[1, 60, 33, 4]`: 60 frames resampled at 30 Hz (the ANALYSIS_SPEC §3 preprocessing), normalised `x, y, z, visibility`, hip-centred and scaled by torso length |
| Output | `classProbs[3]` (low, moderate, elevated), `tagProbs[12]` (multi-label movement-error tags in `ErrorTagId` order), `calibratedConfidence` |
| Score mapping | `round(100 · (0.5 · p_moderate + 1.0 · p_elevated))` |
| Windows | Analysis windows are centred on detected events (landing initial contact, squat bottom, foot strike); the assessment result aggregates window outputs (mean probabilities; confidence = min of tracking confidence and calibrated model confidence) |
| Labelling in results | `source: "model"`, `modelVersion` from the artifact metadata |

The on-device web app does not run the model; it uses the same features and the heuristic in device-only mode. A native app would run the same ONNX/TFLite export on device with identical preprocessing (the feature definitions in ANALYSIS_SPEC are the shared source of truth, and the TypeScript and Python implementations are parity-tested on shared fixtures).

## Development plan (from the project proposal; targets, not results)

1. **Data**
   - Public movement datasets such as **UI-PRMD** and **KIMORE** for pretraining and feature validation. Check each dataset's licence and consent terms before use.
   - A MoveGuard collection of approximately **400 clips from approximately 40 volunteers** (jump landing, squat, single-leg squat, running), recorded with the app's own capture protocol (same camera guidance and quality gate), keypoints only, with informed consent and ethics review where required.
   - **Physiotherapist labels**: three risk classes plus multi-label movement-error tags matching `ErrorTagId`, with a written labelling guide, double labelling on a subset and inter-rater agreement reported.
2. **Model**: a compact temporal model (**1D-CNN or GRU**) over ~**60-frame windows**, multi-task heads (3-class risk + multi-label tags), small enough for on-device inference.
3. **Evaluation**
   - **Person-level** train/test separation; **leave-one-person-out** cross-validation as the primary protocol.
   - Report per-class precision/recall, macro-F1, tag-level AUROC, and calibration (reliability diagrams, expected calibration error) after **temperature scaling** or an equivalent calibration step.
   - Robustness slices required by the product brief: camera angle variation, lighting variation, clothing, occlusion, body proportions, landmark loss, tracking stability, replay consistency.
   - A pre-registered acceptance threshold agreed with the clinical advisors before the model can replace the heuristic.
4. **Release**: export to ONNX (and TFLite for native), record version, training data summary, evaluation results and known limitations in a model card next to the artifact, then set `RISK_MODEL_PATH`. Wording in the product changes only when validation supports it (for example, the score is still not an injury probability unless specifically validated as one).

## Testing matrix for the capture and analysis pipeline

| Area | How it is tested today | Still needed |
|---|---|---|
| Feature extraction accuracy | Synthetic rig sessions with known ground truth (TS) and TS⇄Python parity fixtures | Comparison against marker-based motion capture or expert-annotated video |
| Tracking robustness (angle, lighting, clothing, occlusion, proportions, landmark loss) | Quality-gate unit tests with synthetic poses and pixel statistics; dropout and glitch tests | Field recordings across the listed conditions with diverse volunteers |
| Model confidence | Heuristic confidence = tracking confidence (no inflation) | Calibration of the trained model |
| User-level data isolation | API tests (cross-user access denied), Firestore rules tests (need the emulator) | Run the rules tests in CI with the emulator; penetration test |
