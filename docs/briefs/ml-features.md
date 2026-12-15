> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: ml-features (ml/ — feature extraction and markerless validation tooling)

> **Deadline scope (2026-12-15):** implement a thin `features/` module (frame angle series + recording-level ROM/symmetry/consistency features, delegating to `moveguard_core` where available and falling back to NumPy implementations of the same formulas) and the `validation/` metrics functions (bias, RMSE, MAE, correlation, Bland–Altman, lag alignment) with focused tests. Skip plots and the report generator. Keep it under ~1 hour of work.

Runs after ml-foundation and api-parity (`packages/core-py`, import `moveguard_core`, exists and is parity-tested).

**Owns:** `ml/moveguard_ml/features/**`, `ml/moveguard_ml/validation/**`, `ml/tests/test_features_*.py`, `ml/tests/test_validation_*.py`. Update `docs/ML_STATUS.md` rows.
**Read:** AI_TRAINING_SPEC §8, §2.B (markerless evaluation), §15; ANALYSIS_SPEC (all); ML_ARCHITECTURE §3–§4, §7; `packages/core-py` public API.

## Features (`features/`)
Reusable pipeline over unified recordings (canonical joints + confidence), built on `moveguard_core` building blocks so definitions stay identical to the product:
- Frame series: joint angles (knee flexion 3D and 2D-projected, hip flexion, signed frontal-plane knee-in angle in the body frame and in camera projection, trunk inclination lateral/forward), hip-centre trajectory, joint velocities (from the smoothed series), per-joint confidence and a tracking-reliability series.
- Temporal/recording features: range of motion, peak/valley timing, left/right symmetry indices, movement velocity profiles, repetition segmentation (reuse `moveguard_core.segmentation` where the exercise matches; otherwise generic peak-based repetition detection on a chosen signal, documented), consistency across repetitions (CV), temporal change across repetitions (first vs last third, slopes), landing mechanics and stabilisation for jump/hop activities, tracking reliability summaries.
- Works for MediaPipe 33 recordings (full feature set) and MG15/mocap/Kinect recordings (the subset that the available joints support; unavailable features are NaN with a reason, never imputed).
- Versioned (`FEATURE_VERSION`), deterministic, stored under `processed/<dataset>/<schema>/features/<feature_version>/` with provenance; CLI `features`.
- Explicitly document where 2D projections approximate 3D quantities.

## Markerless validation (`validation/`)
Tools to compare MediaPipe-derived measurements with reference measurements (e.g. mocap joint angles) on synchronised recordings: time alignment (documented sync from the dataset; optional cross-correlation refinement with a bounded lag and reported lag), resampling to a common rate, per-recording and pooled metrics (bias, RMSE, MAE, Pearson/concordance correlation, Bland–Altman limits of agreement), per-activity/per-joint/per-camera-view breakdown, plots, and a Markdown report generator. No results are produced in this task unless genuine data exists; tests use constructed signals with known offsets/noise.

## Tests
Feature equality with `moveguard_core` on the TS parity fixtures (same values within tolerance), NaN propagation for missing joints, symmetry index edge cases, repetition detection on constructed signals, validation metrics against analytically known values, alignment recovers a known lag. `ml/.venv/Scripts/python -m pytest ml/tests -q` passes.
