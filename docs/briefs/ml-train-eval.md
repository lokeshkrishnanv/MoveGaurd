> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: ml-train-eval (ml/ — datasets, models, training, splits, evaluation, export, model registry)

Runs after ml-foundation (read its schema, paths, licence policy and CLI first).

**Owns:** `ml/moveguard_ml/data/**`, `models/**`, `training/**`, `splits/**`, `evaluation/**`, `export/**`, `ml/configs/experiments/**`, `ml/tests/test_train_*.py`, `ml/tests/test_eval_*.py`, `ml/tests/test_export_*.py`. Update `docs/ML_STATUS.md` rows.
**Read:** AI_TRAINING_SPEC §9, §10, §13, §15 (critical); ML_ARCHITECTURE §6–§8; MODEL.md; ANALYSIS_SPEC §10 (input contract to update together with the orchestrator).

## Data (`data/`)
Windowing over unified recordings (default 60 frames at 30 Hz after resampling; configurable; repetition-aligned windows when segmentation exists), normalisation (hip-centred, torso-length scaled, body-frame rotation; versioned), joint-set selection (MediaPipe 33 or MG15), optional derived channels (angles from `features` when available), masks for missing joints, label attachment per task (only genuine labels; windows without labels are excluded from supervised loss), scientifically justified augmentation as configurable options (left/right mirroring **with** label side swapping, small rotations about the vertical axis, scaling, time warping, landmark dropout) that are applied to training folds only.

## Splits (`splits/`)
Participant-level train/val/test splits and LOPO folds (and grouped k-fold), stratified where possible, saved as manifests with hashes; leakage checks (no participant or recording in two partitions; also detect near-duplicate recordings by content hash); refuse to run when leakage is detected.

## Models (`models/`)
TemporalCNN1D, GRU, LSTM (uni/bi), a small temporal Transformer, ST-GCN over the skeleton graph of the chosen joint set; shared task heads: classification (exercise, quality), multi-label (deviations), per-frame sequence labelling (phases); an engineered-feature baseline (logistic regression and gradient boosting from scikit-learn) behind the same evaluation API. Small parameter counts suited to on-device inference; document sizes.

## Training (`training/`)
Config-driven (YAML: purpose, datasets, task, label definitions, joint set, window, model, optimiser, epochs, early stopping on validation, class weighting, augmentation, seeds), deterministic seeding, CPU by default (CUDA when available), checkpoints, metric logs, run directory with the resolved config, dataset manifests/hashes, split manifest hash, git commit (if available), package versions, licence check result. Class-imbalance analysis written per run. Hyperparameter search as an explicit, logged option (small grids), always selecting on validation folds only.

## Evaluation (`evaluation/`)
Precision, recall, F1 (macro, weighted, per class), confusion matrices, calibration (ECE, reliability diagrams; temperature scaling fitted on validation only), per-condition slices (from `RecordingMeta.conditions` and camera view), LOPO aggregation (mean ± std across folds and pooled), cross-dataset evaluation entry point that requires `labels.compatibility` approval. Reports (Markdown + PNG + JSON) under `reports/training/<experiment>/<run_id>/` that clearly separate training, validation and independent test results and state data versions, participant counts, seeds and limitations. Never call validation results test results.

## Export and registry (`export/`)
ONNX export (opset documented) with a numerical parity check vs PyTorch on held-out windows, model card generation (intended use, data, licences, metrics with protocol, calibration, limitations, out-of-scope uses), `models/registry.json` management (status `experimental` | `validated` | `retired`, data licence class, input spec, labels, temperature). Promotion to `validated` requires an explicit command with recorded justification; nothing is auto-promoted.

## Tests (no reported results here)
Shapes/forward/backward for every model, determinism with a seed, split leakage detection (constructed duplicate), augmentation mirror swaps side labels, metrics against hand-computed examples, temperature scaling reduces ECE on a constructed miscalibrated example, ONNX parity, licence gate blocks a product run with research-only data. Synthetic tensors are allowed in unit tests only and must never be written to `reports/`. `ml/.venv/Scripts/python -m pytest ml/tests -q` passes.
