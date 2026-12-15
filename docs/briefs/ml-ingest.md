> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: ml-ingest (ml/ — acquisition, inspection/validation, video preprocessing, pose extraction)

> **Deadline scope (2026-12-15):** UI-PRMD (Zenodo record 23104965) and FSHD/DM (Zenodo 13788592) are already downloaded by the orchestrator into `D:\MoveGuardData\raw\ui_prmd\zenodo-23104965\` and `D:\MoveGuardData\raw\stanford_fair_fshd_dm\zenodo-13788592\` with a `MANIFEST.json` (published md5 verified). Priorities: (1) an `acquire --import` path that re-verifies and registers those existing files, plus safe ZIP extraction into the raw version folder; (2) the inspection report for UI-PRMD; (3) video validation + MediaPipe pose extraction, smoke-tested on `D:\MoveGuardData\test-media\jump_front.y4m`. The generic HTTP downloader may be minimal (no local-server test matrix).

Runs after ml-foundation (read its code first: paths, registry, schema, licence policy, CLI).

**Owns:** `ml/moveguard_ml/acquire/**`, `inspect/**`, `video/**`, `pose/**`, `ml/configs/datasets/*.yaml` (acquisition sections), `ml/tests/test_ingest_*.py`, test media generated under `ml/tests/data/` (tiny, synthetic, clearly marked test-only). Update `docs/ML_STATUS.md` rows for your capabilities.
**Read:** AI_TRAINING_SPEC §3, §5, §13, §15; ML_ARCHITECTURE §2, §5; `docs/datasets/*.md`; `docs/reference/mediapipe-pose.md`.

## Acquisition (`acquire/`)
- Per-dataset acquisition configs derived from the dossiers: for directly downloadable datasets, the exact verified URLs, expected sizes and published checksums; for gated datasets (registration/request/agreement), a `manual` procedure with the documented steps and a `place files here` import command that verifies and registers files the user obtained legitimately.
- Downloader: streaming with resume (HTTP range), retries with backoff, size and sha256 verification, writes only under `raw/<dataset_id>/<version>/`, atomic `MANIFEST.json` (URLs, sha256, sizes, acquired_at, licence id), refuses to run unless `registry.licence.check_permitted(dataset, purpose='research')` passes and the user passes `--accept-licence <licence_id>` (records acceptance). Extracts archives safely (no path traversal, size limits) into the raw folder, keeping the original archive.
- **Do not download any dataset in this task.** Test the downloader against a local HTTP server serving generated files (and range requests) in tests.

## Inspection and validation (`inspect/`)
Walk a raw dataset folder: file inventory (types, sizes, counts), format detection (CSV/TXT skeleton tables, C3D, TRC/MOT, MP4/AVI, JSON, MAT, HDF5), per-format validators (parse headers, frame counts, rates, NaN/gap statistics, value ranges, duplicate files, truncated/corrupted files), and a Markdown + JSON inspection report under `reports/inspection/<dataset_id>/`. Nothing is modified in raw.

## Video preprocessing (`video/`)
OpenCV-based ingestion: metadata (codec, fps, frame count, duration, resolution, rotation), validation (decode every frame or a stride; detect corrupted/incomplete files, timestamp gaps, variable frame rate), timestamped frame iteration with configurable sampling rate and resize (keeping aspect ratio, optional letterbox), no frames written to disk by default (stream into pose extraction); optional thumbnail export for annotation.

## Pose extraction (`pose/`)
- MediaPipe Pose Landmarker (Tasks API, Python `mediapipe` package) in VIDEO mode using the **same** model files the app serves: `apps/app/public/models/pose_landmarker_full.task` (default) and `_lite.task`; record the model sha256 and `pose_version` (model + parameters + code version).
- Strictly increasing timestamps from the source video; one pose; store image landmarks (x, y, z, visibility, presence) and world landmarks per frame, frames with no detection as NaN rows (never dropped silently), plus per-recording summary (detection rate, mean visibility of lower-limb joints, gap lengths).
- Output under `pose/<dataset_id>/<pose_version>/<recording_id>.parquet` + `index.parquet`; resumable batch runner with a worker pool sized to CPU cores, a `--limit` for smoke runs, and failure logging.
- CLI wiring: `acquire`, `inspect`, `extract-pose`.

## Tests
Downloader (resume, checksum mismatch, licence gate, manifest), safe extraction (rejects path traversal), inspectors on generated CSV/C3D-like fixtures, video validator on a generated MP4 (OpenCV writer) including a deliberately truncated copy, and pose extraction smoke test on a short generated clip (assert the output schema and NaN handling; detection quality is not asserted on synthetic frames). Real-person test clips prepared separately for local testing live in `D:\MoveGuardData\test-media\` (`jump_front.y4m` true front view with ~15 squat-jump landings, CC BY 3.0; `squat_front.y4m` front-oblique, 3 half squats, public domain; `run_side.y4m` side-view jogging in place; sources and licences in `SOURCES.md` there). Y4M is a raw format, so read it with your own small parser or OpenCV if it supports it. Run pose extraction on them as a smoke test and report detection rates; never copy them into the repository.
