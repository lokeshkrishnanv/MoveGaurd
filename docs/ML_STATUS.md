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
  - dataset `de223879-685b-48c9-927f-fd2d74014b88` uploaded and ingested (4,737 rows, raw mode);
  - run **`8156adaa-b3d8-48b1-b353-81e4b06df8b8`** created on `Qwen/Qwen3.5-2B` (LoRA SFT, no synthetic augmentation, max 3 iterations);
  - an auto-selected 4B run (`3548d37b-…`) was cancelled within minutes in favour of the smaller model.
- **Integration:** `POST /api/quality-model` (validated numbers only, rendering identical to training, OpenAI-compatible call to the served adapter, `503 not_configured` otherwise) and `classifySquatQuality(record)` (FeatureSet → model features, null when unavailable). Covered by tests.

### Partial
- **AutoScientist run status / best win rate / checkpoint:** see §5.1 of the report and `ml/adaption/reports/adaption_run.json`. Resume with `ml/adaption/.venv/Scripts/python ml/adaption/poll_run.py --run-id 8156adaa-b3d8-48b1-b353-81e4b06df8b8`.
- **Held-out evaluation of the Adaption model:** Adaption documents no hosted inference for trained checkpoints, so the LoRA must be served by us (`evaluate_adaption.py local|endpoint`). Results are in §7.1 of the report once they exist. Until then **no Adaption test metric is claimed**.
- **Hosted serving for the app:** needs an OpenAI-compatible server for the LoRA (e.g. vLLM) plus the Vercel environment variables `ADAPTION_INFERENCE_URL`, `ADAPTION_MODEL_ID` and `ADAPTION_API_KEY`/`ADAPTION_INFERENCE_KEY`. Until then the app hides the block.

### Planned
- Side-agnostic features ("active" versus "other" side) to remove the laterality weakness seen for left-dominant participants (s07, s10).
- Per-person normalisation against the user's own baseline: differences between people in UI-PRMD are as large as the correct-versus-incorrect difference.
- Paired phone/lab recordings to measure and close the sensor domain gap (`docs/RESEARCH_COLLECTION_PROTOCOL.md`).
