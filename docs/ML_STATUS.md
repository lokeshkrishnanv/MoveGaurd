# ML status ledger

What is **completed** (built and verified), **partial** (built, something pending) and **planned** for MoveGuard's machine-learning work. Each ML agent maintains its own section. Numbers only appear here if a script produced them; see the linked reports.

---

## Adaption movement-quality model (adaption-train agent)

Report: [`docs/ml/ADAPTION_MODEL.md`](ml/ADAPTION_MODEL.md). Code: `ml/adaption/`. Last updated 2026-12-15.

### Completed
- **Data:** UI-PRMD (PDDL) segmented Vicon episodes extracted with path-traversal-safe code. 1,979 of 1,980 episodes are used; `m10_s05_e09_incorrect` (1 frame) is skipped and recorded.
- **Features:** 25 documented per-episode features. Knee flexion comes from the Vicon tibia-x channels, hip flexion from femur-x, and the remaining features are marker-based. The formulas are unit-tested on constructed arrays.
- **Participant-level split:** train s01–s08 (1,579 episodes); held-out test s09/s10 (400 episodes), never uploaded.
- **Adaption SFT dataset:** `train.csv` has 4,737 rows: each episode in 3 feature profiles (full, camera front, camera side), so the in-app model sees exactly what a phone camera measures. There is a data card and a golden rendering-fixture file shared by the Python and TypeScript suites.
- **Baselines** (logistic regression, gradient boosting): LOPO validation plus a held-out test, with per-class P/R/F1, confusion matrices, Brier and ECE (`ml/adaption/reports/baselines.md`). Held-out test results:
  - exercise classification 91.8 % (n = 400);
  - form over all exercises 89.0 % (n = 400);
  - deep-squat form 95–97.5 % (n = 40, an optimistic two-person estimate; LOPO 65–77 % ± 15–20 pp is the realistic expectation).
- **Adaption AutoScientist:**
  - dataset `de223879-685b-48c9-927f-fd2d74014b88` was uploaded and ingested (4,737 rows, raw mode, 0 test rows);
  - the first 2B run (`8156adaa`) failed with `error: null`. The most likely cause was implicit column inference onto the empty `enhanced_*` columns. After an explicit `column_mapping` to `original_prompt`/`original_completion`, every later run succeeded;
  - run `43235ec1` **succeeded**, but AutoScientist's own recipe (1 epoch, learning rate 1e-5, 21 steps) under-trained it: eval loss 2.65, **win rate 0.4319**;
  - run **`8e691965-0197-4c87-8b46-774d94e9c80a`** **succeeded** on `Qwen/Qwen3.5-2B` (LoRA r16) with our recipe overrides (3 epochs, learning rate 2e-4, batch 8): eval loss 0.143, **best win rate 0.8897**. Win rate and eval loss are training-side numbers from the 8 training participants, **not test results**;
  - both checkpoints are downloaded (zstd tar, about 44 MB) and safely extracted under `D:\MoveGuardData\runs\adaption\<run_id>\best-checkpoint`. `8e691965` is pre-registered as the model to evaluate and serve.
- **Integration:**
  - `POST /api/quality-model` takes validated numbers only and renders them exactly as in training. It makes an OpenAI-compatible call to the served adapter and returns `503 not_configured` otherwise;
  - `classifySquatQuality(record)` maps the app's FeatureSet to the model features and returns null when the model is unavailable;
  - both are covered by tests. The in-app label is "Experimental model trained with Adaption", and the result never feeds the risk score.
- **Robustness:** the poller retries transient network errors (tested). Checkpoint extraction handles the platform's zstd archives and is tested against path traversal.

### Partial
- **Held-out (s09/s10) evaluation of the Adaption model: pending, no metric claimed.**
  - Adaption has no hosted inference for trained checkpoints (re-checked via `GET /api/v1/models` on 2026-12-15), so the adapter needs the 4.5 GB base weights locally. On build day the network (0.25–2.5 MB/s, DNS drop-outs) did not deliver them before the deadline. The download resumes with `ml/adaption/.venv/Scripts/python ml/adaption/fetch_base_weights.py`.
  - Then run `ml/adaption/.venv/Scripts/python ml/adaption/evaluate_adaption.py local --run-id 8e691965-0197-4c87-8b46-774d94e9c80a --checkpoint D:\MoveGuardData\runs\adaption\8e691965-0197-4c87-8b46-774d94e9c80a\best-checkpoint --exercises m01`, then the same command with `--squat-only-camera`. Results go to `ml/adaption/reports/adaption_eval.{json,md}` and §7.1 of the report.
- **Hosted serving for the app:**
  - needs an OpenAI-compatible server for the LoRA (for example vLLM `--lora-modules moveguard=<checkpoint dir>`) and the Vercel environment variables `ADAPTION_INFERENCE_URL`, `ADAPTION_MODEL_ID` and `ADAPTION_INFERENCE_KEY` (the only token sent to the inference server; the Adaption platform key `ADAPTION_API_KEY` is never used for inference and does not belong in the Vercel environment);
  - until then the app hides the block. Do not enable it publicly before the held-out evaluation exists.

### Planned
- Side-agnostic features ("active" versus "other" side) to remove the laterality weakness seen for left-dominant participants (s07, s10).
- Per-person normalisation against the user's own baseline: differences between people in UI-PRMD are as large as the correct-versus-incorrect difference.
- Paired phone/lab recordings to measure and close the sensor domain gap (`docs/RESEARCH_COLLECTION_PROTOCOL.md`).

### Update 2026-12-15 13:00 IST (orchestrator)
- Selected Adaption run `8e691965`: succeeded, best win rate 0.8897, eval loss 0.143, checkpoint downloaded (`D:\MoveGuardData\runs\adaption\8e691965-...`).
- Held-out (s09–s10) evaluation of the Adaption model: **pending** (base weights download of 4.5 GB was too slow before the deadline; no hosted inference). No Adaption test metric is claimed.
- Not started (deferred for the deadline): ml/ foundation, adapters, pose-extraction pipeline, annotation tool, Python parity port (`packages/core-py`).
