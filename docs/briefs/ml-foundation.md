> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: ml-foundation (ml/ — package, environment, registry, licence policy, unified schema, topology framework)

**Owns:** `ml/pyproject.toml`, `ml/README.md`, `ml/moveguard_ml/__init__.py`, `cli.py`, `paths.py`, `registry/**`, `schema/**`, `topology/**` (framework + MediaPipe 33 + MG15 + generic Kinect v1/v2 definitions; dataset-specific marker/joint mappings are added later by ml-adapters inside `topology/` as new modules), `ml/configs/` (structure + examples), `ml/tests/test_foundation_*.py`, `docs/ML_STATUS.md` (initial ledger), `.gitignore` additions for `ml/.venv`.
**Read:** `docs/brief/AI_TRAINING_SPEC.md` (all), `docs/ML_ARCHITECTURE.md` (all), `docs/datasets/*.md` (verified dossiers; use them for the registry), `docs/ANALYSIS_SPEC.md` §1–§2, `packages/core/src/pose/landmarks.ts`.

## Environment
- Python 3.13 venv at `ml/.venv`. `pyproject.toml` declares the package `moveguard_ml` and dependencies (pin compatible versions): numpy, scipy, pandas, pyarrow, pydantic 2, pyyaml, matplotlib, scikit-learn, opencv-python-headless, mediapipe, ezc3d (or c3d), h5py, onnx, onnxruntime, torch (CPU wheel; document how to switch to a CUDA build for the RTX GPU), plus dev extras (pytest). Install `packages/core-py` editable when it exists (`pip install -e ../packages/core-py`; it is being written in parallel by api-parity: make the import optional at this stage and document it). Record the exact `pip freeze` in `ml/requirements.lock.txt`.
- Do not download datasets.

## paths.py
`MOVEGUARD_DATA_DIR` (default `D:\MoveGuardData` when drive D: exists, else `~/MoveGuardData`) and the layout in ML_ARCHITECTURE §2 as typed helpers; never inside the repository; create directories lazily.

## Registry and licence policy (`registry/`)
- `datasets.yaml`: one entry per dataset (and per Stanford sub-dataset if the dossier identified several) with: id, name, citation, DOI, official URLs, access type and steps, licence id + quoted key terms, permitted purposes (`research`, `product`, `redistribution` booleans or `unclear`), modalities, participants, activities, annotations, size, status (`not_acquired` | `acquired` | `adapted` | `blocked`), dossier path. Values come only from the dossiers; mark unknowns explicitly.
- `licence.py`: `check_permitted(dataset_ids, purpose)` returning allowed/blocked with reasons; experiments with `purpose: product` refuse datasets whose product use is `no` or `unclear` unless the config contains an `licence_override` block (who, when, justification), which is recorded in run metadata.

## Unified schema (`schema/`)
- Pydantic models per ML_ARCHITECTURE §3: `RecordingMeta`, `PhaseSegment`, `QualityLabel`, `DeviationLabel`, `ReferenceChannel`, `SourceFile`, `Conditions`, `DatasetManifest`.
- IO helpers: write/read `recordings.parquet`, per-recording `frames/*.parquet` (columns `t` + per canonical joint `<name>_x/_y/_z/_conf`), `original/*.parquet`, `reference/*.parquet`; validation on write (strictly increasing `t`, NaN allowed for missing, confidence in [0,1] or NaN, required provenance fields); schema version constant; JSON schema export of the pydantic models to `docs/schemas/`.
- Manifests: sha256 of files, sizes, `acquired_at`, source URLs; helper to hash a processed dataset for run records.

## Topology framework (`topology/`)
- `Topology` definition (id, joint names, axes/up direction, units, handedness), registry of topologies, `Mapping` (source joint → canonical joint, optional joint-centre estimation recipe with documentation), and `to_canonical(frames, mapping)` keeping originals.
- Definitions: `mediapipe33` (names identical to the TS module), `mg15` (nose/head, shoulders, elbows, wrists, hips, knees, ankles, foot tips), generic `kinect_v2_25` and `kinect_v1_20` joint conventions (names, indices, axes, metres, tracking-state semantics) — verify conventions against official/primary documentation and cite.
- Normalisation utilities: hip-centring, torso-length scaling, body-frame rotation (hip line → +x, up → +y), all reversible and recorded.

## CLI (`python -m moveguard_ml ...`)
Subcommands wired to stubs that later agents implement (they will fill them in): `registry list|show|check`, `acquire`, `inspect`, `extract-pose`, `adapt`, `features`, `split`, `train`, `evaluate`, `export`, `annotate export-tasks|import|agreement`, `status`. `registry` and `status` work now.

## ML_STATUS.md
A ledger table (capability → completed / partial / planned, evidence/link). Initially everything except the foundation is `planned`. Every later agent updates it.

## Tests
Schema validation (bad timestamps rejected, NaN allowed, provenance required), Parquet round trip, licence policy (product purpose blocks research-only datasets; override recorded), topology mapping keeps originals and fills only mapped joints, normalisation reversibility. `ml/.venv/Scripts/python -m pytest ml/tests -q` passes.
