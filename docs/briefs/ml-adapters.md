> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: ml-adapters (ml/ — dataset adapters, joint mappings, reference measurements)

Runs after ml-foundation and the dataset research (read `docs/datasets/*.md`, the samples under `.agent-builds/dataset-samples/`, and ml-foundation's schema/topology code).

**Owns:** `ml/moveguard_ml/adapters/**`, dataset-specific modules under `ml/moveguard_ml/topology/` (e.g. `kinect_ui_prmd.py`, `vicon_ui_prmd.py`, `biocv_markers.py`, `opensim_*.py`), `ml/moveguard_ml/labels/**`, `ml/configs/datasets/*.yaml` (adapter sections), `ml/tests/test_adapters_*.py`, small test fixtures copied/derived from the downloaded samples **only if the licence permits** (otherwise generate structurally identical fake fixtures clearly marked synthetic). Update `docs/ML_STATUS.md` rows.
**Read:** AI_TRAINING_SPEC §2, §4, §5, §9 (label compatibility), §15; ML_ARCHITECTURE §3–§4, §6.

## Adapters (one module per dataset or sub-dataset)
Each adapter: discovers recordings in `raw/<dataset_id>/<version>/` (per the real folder structure documented in the dossier and observed in samples), parses the original files, maps joints/markers to the canonical topology through a documented `Mapping` (joint-centre estimation from markers must be explicit and versioned), converts units/axes, keeps the original representation in `original/*.parquet`, fills `landmark_confidence` according to the source's semantics (documented), writes `RecordingMeta` with every available field and **only** genuine labels (original exercise labels, correct/incorrect episodes, clinical scores, phases if provided), extracts reference measurements where present (e.g. mocap joint angles) into `reference/*.parquet`, and records licence/provenance. Datasets that provide video are handled by pose extraction (ml-ingest) and linked to their reference mocap by recording id and synchronised timestamps where the dataset documents synchronisation.
- Missing information stays missing. Never synthesise labels or measurements to make datasets look compatible.
- If a dataset is gated and no files are present, the adapter raises a clear error pointing to the manual acquisition procedure.

## Labels (`labels/`)
- Canonical exercise taxonomy with per-dataset mapping tables (e.g. UI-PRMD "deep squat" → `squat_bilateral_deep`; keep the original label) and explicit `incompatible` markers.
- Quality labels kept on their original scales (binary correct/incorrect, clinical scores with their definitions); any normalisation is a separate, documented derived field.
- MoveGuard deviation taxonomy (`ErrorTagId`s from `packages/core/data/error_tags.json` plus `correct_or_expected`, `insufficient_evidence`, `unreliable_tracking`, `unclassifiable`) for reviewer annotations.
- `compatibility.py`: checks whether two datasets' labels for a task can be pooled (same task definition, scale and population assumptions); used by training to refuse invalid pooling.

## Tests
Each adapter parses the sample/fixture files into valid unified records (schema validation), mapping keeps originals, units/axes conversions verified on known values, labels preserved exactly, gated-dataset error path. `ml/.venv/Scripts/python -m pytest ml/tests -q` passes.
