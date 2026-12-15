# MoveGuard ML architecture (dataset pipeline, training, evaluation, deployment)

Scope source of truth: [docs/brief/AI_TRAINING_SPEC.md](brief/AI_TRAINING_SPEC.md). Model contract and status: [MODEL.md](MODEL.md). Feature definitions: [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md). Dataset dossiers: [datasets/](datasets/).

## 0. Principles

1. **Honesty over completeness.** Every capability is labelled *completed*, *partial* or *planned* in `docs/ML_STATUS.md`. Nothing is reported as trained, integrated or validated unless it was, on genuine data, with the evaluation protocol below.
2. **Provenance everywhere.** Every processed record points back to its raw source file, dataset version, licence, preprocessing version and code version.
3. **Licences are enforced in code.** Each experiment declares a purpose (`research` or `product`); datasets whose licence does not permit the purpose are refused by the data loader unless an explicit, recorded override exists.
4. **No silent substitution.** Synthetic data (the rig) is only used for unit tests and pipeline smoke tests, never in reported results, and is tagged `synthetic` wherever it appears.
5. **Same features everywhere.** The browser app (TypeScript), the API (Python) and the ML pipeline (Python) compute features from one specification. Python implementations live in one shared package (`packages/core-py`, import name `moveguard_core`), parity-tested against the TypeScript fixtures.

## 1. Repository layout

```
packages/core-py/            moveguard_core — Python implementation of ANALYSIS_SPEC (NumPy/SciPy),
                             shared by services/api and ml/; parity tests against packages/core/fixtures
ml/                          moveguard_ml — dataset + training pipeline (Python 3.13, own venv ml/.venv)
  configs/datasets/*.yaml    acquisition/adapter settings per dataset
  configs/experiments/*.yaml training experiments (purpose, data, model, splits, seeds)
  moveguard_ml/
    cli.py                   `python -m moveguard_ml <command>` entry point
    paths.py                 data directory layout (MOVEGUARD_DATA_DIR)
    registry/                dataset registry (datasets.yaml), licence policy
    schema/                  unified dataset schema (pydantic) + Parquet/JSON IO + manifests
    acquire/                 downloaders (checksums, resume, licence gate) + manual procedures
    inspect/                 integrity/format/statistics validators, inventory reports
    video/                   video ingestion/validation, timestamped frame sampling
    pose/                    MediaPipe Pose Landmarker extraction (same .task models as the web app)
    topology/                joint conventions (MediaPipe 33, Kinect v1/v2, mocap marker sets, OpenSim) + mappings
    adapters/                one adapter per dataset → unified records (originals retained)
    features/                frame series + temporal features (wraps moveguard_core)
    labels/                  label taxonomies and cross-dataset compatibility checks
    splits/                  participant-level splits, LOPO folds, leakage checks, split manifests
    data/                    windowing, normalisation, augmentation, PyTorch datasets
    models/                  TemporalCNN1D, GRU, LSTM, small Transformer, ST-GCN; task heads
    training/                trainer, seeds/determinism, checkpoints, run records
    evaluation/              metrics, calibration, slices, LOPO aggregation, reports
    validation/              markerless (MediaPipe) vs reference (mocap) comparisons
    annotation/              task packages, annotation schema IO, agreement statistics, adjudication
    export/                  ONNX export + parity check, model cards, model registry
  tests/
apps/annotate/               physiotherapist annotation workflow + consented research collection tool (Vite/React)
services/api/app/models/     model registry loader + ONNX inference used by the assessment pipeline
docs/datasets/               dossiers per dataset + INVENTORY.md (inventory and compatibility report)
docs/ANNOTATION_GUIDE.md     labelling guide for qualified reviewers
docs/RESEARCH_COLLECTION_PROTOCOL.md  consent, data management and capture protocol for the MoveGuard dataset
docs/ML_STATUS.md            completed / partial / planned capability ledger
```

## 2. Data storage (outside the repository)

Raw datasets are large and some licences restrict redistribution, so they never live in the repository (which sits in a OneDrive-synced folder). `MOVEGUARD_DATA_DIR` sets the root; default `D:\MoveGuardData` when drive D: exists, otherwise `~/MoveGuardData`.

```
raw/<dataset_id>/<version>/          immutable original files + MANIFEST.json (source URLs, sha256, sizes, licence, acquired_at)
processed/<dataset_id>/<schema_version>/
    recordings.parquet               one row per recording (unified metadata)
    frames/<recording_id>.parquet    canonical joints per frame (t, x, y, z, confidence)
    original/<recording_id>.parquet  original joints/markers as provided (traceability)
    reference/<recording_id>.parquet reference measurements (e.g. mocap joint angles)
    features/<feature_version>/...   computed features
pose/<dataset_id>/<pose_version>/    MediaPipe outputs for video datasets (separate from video)
annotations/<task_id>/               task packages, reviewer files, adjudications (versioned)
collections/moveguard/<session_id>/  consented MoveGuard research captures
runs/<experiment>/<run_id>/          config, data/version hashes, metrics, checkpoints, logs
models/<model_id>/<version>/         model.onnx, model_card.md, metrics.json, calibration.json
models/registry.json                 deployed/active models per task
reports/                             generated inventory, inspection, training and evaluation reports
```

## 3. Unified schema (spec §4)

Recording-level metadata (`RecordingMeta`, pydantic):
`dataset_id`, `dataset_version`, `participant_id` (pseudonymous, `<dataset_id>:<original>`), `recording_id`, `exercise_type` (canonical) + `exercise_label_original`, `side`/`variant`, `recording_format` (`rgb_video` | `depth_video` | `skeleton_kinect_v1` | `skeleton_kinect_v2` | `mocap_markers` | `mocap_kinematics` | `mediapipe_landmarks` | …), `camera_angle` (`frontal` | `sagittal` | `oblique` | `multi` | `unknown`, optional degrees), `frame_rate`, `n_frames`, `duration_s`, `topology` (joint convention id), `movement_phases` (segments `[start_s, end_s, phase, source]`), `annotation_source` (`dataset_original` | `moveguard_reviewer` | `adjudicated`; automatic heuristics are never ground truth), `movement_quality_label` (original scale + value; optional normalised ordinal only when justified and documented), `observable_deviation_labels` (MoveGuard taxonomy, only from genuine annotations), `annotation_confidence`, `reference_measurements` (list of available reference channels), `dataset_source` (citation + URL), `licence_information` (licence id + permitted purposes), `source_files` (paths relative to raw + sha256), `preprocessing_version`, `conditions` (lighting, clothing, occlusion, camera distance, environment when known).

Frame-level data: `frame_timestamp` (seconds, strictly increasing), canonical joint coordinates + `landmark_confidence` (NaN when not provided; never fabricated), plus the original representation stored separately. Optional fields stay empty when a dataset does not provide them.

## 4. Joint conventions and normalisation

- `topology/` defines each source convention (joint names, axes, units, handedness) and a mapping to MoveGuard's canonical joints. The canonical set is the MediaPipe 33-landmark topology; sources fill only the joints they genuinely provide (e.g. Kinect has no heel; mocap marker sets need joint-centre estimation, which must be documented and versioned).
- `MG15` cross-source core set: nose/head, shoulders, elbows, wrists, hips, knees, ankles, foot tips. Cross-dataset models use only MG15.
- Normalisation for models: hip-centred, scaled by torso length, rotated into a body frame (hip line → +x, up → +y) so models are less sensitive to camera orientation; original coordinates are retained.
- Confidence semantics differ by source: MediaPipe visibility/presence, Kinect tracking state (tracked/inferred/not tracked), mocap gaps/residuals. Each adapter documents how it fills `landmark_confidence`.

## 5. Pose extraction

`pose/` runs MediaPipe Pose Landmarker (Tasks API, Python package `mediapipe`) with the **same model files** the web app serves (`pose_landmarker_full.task`, `pose_landmarker_lite.task`), VIDEO running mode, strictly increasing timestamps from the source video, configurable frame sampling and resizing, raw output (33 image + 33 world landmarks with visibility/presence) stored per recording with the model hash and pose version. Corrupted/incomplete videos are detected (decode failures, frame count mismatches, timestamp gaps) and reported, not silently skipped.

## 6. Tasks and models (spec §9)

Separate tasks, each trained only where genuine labels exist:
1. Exercise classification (sequence → exercise class).
2. Movement-phase detection (per-frame phase labels; needs genuine phase annotations, not heuristic segments).
3. Movement-quality classification (dataset-specific quality labels/scores, never pooled across incompatible scales).
4. Observable deviation classification (MoveGuard taxonomy; requires reviewer annotations).
5. Movement-risk categorisation (**not trained** unless defensible labels and validation exist; the product keeps the labelled development heuristic until then).

Architectures compared under identical protocols: TemporalCNN1D, GRU, LSTM, a small temporal Transformer, and ST-GCN where skeletal graphs justify it; plus a simple engineered-feature baseline (logistic regression / gradient boosting) so gains are measured against something meaningful.

## 7. Evaluation protocol (spec §10)

- Participant-level splits only; split manifests saved with hashes; automated leakage checks (participant and recording overlap across train/val/test).
- Leave-one-participant-out (LOPO) where data size permits; otherwise grouped k-fold by participant. Test folds are never used for model selection, early stopping, calibration or thresholding (those use validation folds inside the training participants).
- Report precision, recall, F1 (macro and per class), confusion matrices, calibration (ECE, reliability diagram; temperature scaling fitted on validation only), class-imbalance statistics, performance by recording condition where metadata exists, cross-dataset results where labels are compatible.
- Reports clearly separate training, validation and independent test numbers, list dataset versions, participant counts, seeds and code versions, and state limitations (domain gap between lab sensors and phone-camera MediaPipe landmarks, healthy vs clinical populations, intentionally performed errors vs natural variation).

## 8. Deployment and inference

- Models are exported to ONNX with a parity check against PyTorch, documented in a model card, and registered in `models/registry.json` with task, version, input spec (topology, window length, sample rate, normalisation version, feature version), labels, calibration temperature, evaluation summary, data licence class and status (`experimental` | `validated` | `retired`).
- The API (`services/api/app/models/`) loads only registry entries whose data licence class permits product use and whose status the operator enabled; outputs enter the assessment pipeline with calibrated confidence and are withheld when confidence is insufficient or tracking was unreliable. `GET /v1/models` exposes public model metadata for transparency.
- Until a model meets its acceptance criteria, the product shows the labelled development heuristic. Simulated demonstrations stay labelled as simulated.

## 9. Annotation and collection

- `apps/annotate`: reviewers load annotation task packages (pose sequences + metadata; the original video only from local files, never uploaded), review frames, landmarks and trajectories, mark phases, label observable deviations using the MoveGuard taxonomy plus `correct_or_expected`, `insufficient_evidence`, `unreliable_tracking`, `unclassifiable`, record movement quality, confidence and comments, and export versioned annotation files with provenance (pseudonymous reviewer id, tool version, timestamps). Conflicts are reviewed and adjudicated with recorded decisions; agreement statistics are computed by `ml/annotation`.
- Research collection: a consented capture mode records video and landmarks locally with condition metadata, following `docs/RESEARCH_COLLECTION_PROTOCOL.md`. Product assessments are never used for training without explicit, informed, separate consent and an approved data-handling workflow (the product app does not record video at all).
