> # DEFERRED BY OWNER DECISION (2026-12-15, submission deadline)
> The owner narrowed the submission to the landing page and the device-only app. **Do not implement anything from this brief. Make no file changes.** Immediately return the structured report with summary "Deferred by owner decision (deadline): no work done", empty filesChanged, and the brief's scope listed under incomplete. The full brief is kept below for later.

# Brief: api-parity (packages/core-py + services/api wrappers — NumPy/SciPy analysis, heuristic, templates, planner in parity with TypeScript)

The Python implementation of ANALYSIS_SPEC is shared by the API **and** the ML pipeline (`docs/ML_ARCHITECTURE.md` §0.5, §1), so it lives in its own installable package.

**Owns:**
- `packages/core-py/**`: Python package `moveguard_core` (`pyproject.toml`, `moveguard_core/`, `tests/`, `README.md`).
- The api-main stub modules, which become thin wrappers re-exporting `moveguard_core`: `services/api/app/analysis/**`, `services/api/app/risk/heuristic.py`, `services/api/app/explain/templates.py`, `services/api/app/planner/**`. Keep their exact function signatures (read the stubs and api-main's endpoint code first).
- `services/api/tests/test_parity_*.py` and other new tests for these modules, `services/api/tests/ts_oracle/**`, `services/api/tests/fixtures/**`.
- You may edit `services/api/requirements.txt`, `services/api/Dockerfile` and `services/api/README.md` only to install/copy `packages/core-py` (editable install for development: `pip install -e ../../packages/core-py`; Docker: copy and install it). Report any other API change you need.
**Read:** `docs/ANALYSIS_SPEC.md` (all), the TypeScript reference implementation in `packages/core/src/analysis`, `src/risk`, `src/exercises`, `packages/core/data/*.json`, `packages/core/fixtures/*.json`, `services/api` README and code, `docs/ML_ARCHITECTURE.md` §1, §4.

## moveguard_core (public API, typed, documented)
- `data.py`: loads `thresholds.json`, `error_tags.json`, `exercises.json`, `cues.json` from a configurable directory (default: the repo's `packages/core/data`, overridable via `MOVEGUARD_CORE_DATA_DIR`).
- Lower-level, reusable building blocks (the ML pipeline needs them on non-MediaPipe skeletons too): `landmarks.py` (topology constants matching the TS module), `preprocessing.py` (usable mask, body scale, glitch removal, 30 Hz resampling with the 200 ms gap rule, `scipy.signal.savgol_filter(x, 7, 2, mode='nearest')` per contiguous run, `numpy.gradient(s, dt, edge_order=1)`), `series.py` (per-frame angle/position series: knee flexion 3D/2D, signed frontal-plane knee-in angle, trunk lateral/forward lean, hip mid trajectories, velocities), `view.py`, `segmentation.py` (squat/jump/running/single-leg; running strikes with `scipy.ndimage.maximum_filter1d`/`minimum_filter1d`, `mode='nearest'`), `metrics.py`, `tracking.py`, `pipeline.py` (`analyze(submission_dict) -> FeatureSet dict`), `heuristic.py`, `templates.py` (port the TS wording exactly), `planner.py` (port the TS rules exactly), `baseline.py`, `replay.py`.
- Output camelCase dicts identical in shape to the TS types (`FeatureSet`, `RiskResult`, `Explanation`, `BaselineComparison`, `ReplayData`, `PlannerResult`, `RoutinePlan`, `AdherenceSummary`).
- Performance: a 60 s session analyses in < 300 ms.

## Parity tests
- For every `packages/core/fixtures/*.submission.json`: `analyze` + `score_heuristic` match `*.expected.json` within ANALYSIS_SPEC §14 tolerances (identical status, category and tag set). Put these in `packages/core-py/tests/`.
- Planner and explanation parity: `services/api/tests/ts_oracle/oracle.test.ts` + `vitest.config.ts` importing `@moveguard/core`; with `MG_WRITE_FIXTURES=1` it writes `packages/core-py/tests/fixtures/planner_cases.json` and `explanation_cases.json` (a dozen tag combinations, pain on/off, experience levels, fixed seeds and clock). Run with `npx vitest run --config services/api/tests/ts_oracle/vitest.config.ts` from the repo root. Python asserts identical outputs.
- End-to-end in the API: `POST /v1/assessments` with a real fixture through the real pipeline (auth override + InMemoryStore) returns a valid `AssessmentRecord` whose metrics match the TS expectations; the low-confidence fixture returns `retake_required`.
- Environments: install `moveguard_core` editable into `services/api/.venv`; `packages/core-py` tests run with that venv (`services/api/.venv/Scripts/python -m pytest packages/core-py/tests -q`) and the API suite (`cd services/api && .venv/Scripts/python -m pytest -q`) must both pass.

If you find a real discrepancy caused by a spec ambiguity or a TS bug, do not paper over it: fix Python if Python is wrong; if TS is wrong, report it precisely (file, line, expected vs actual) and make Python follow the spec.
