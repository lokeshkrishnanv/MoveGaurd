# MoveGuard

**Phone-camera movement screening that explains what it saw and coaches you through the fix.** Pose tracking runs on your device, and the camera video never leaves it.

| | |
|---|---|
| Landing page | https://moveguard-rho.vercel.app |
| App (no login) | https://moveguard-app.vercel.app |
| Repository | https://github.com/lokeshkrishnanv/moveguard |

> **Screening, not diagnosis.** MoveGuard helps people notice movement patterns. It does not diagnose injuries or medical conditions, and its scores are not injury probabilities. Anyone with pain or an injury should see a qualified professional.

---

## What it does

MoveGuard follows the loop **scan → analyse → understand → correct → coach → re-test → track**:

1. **Scan.** A guided camera assessment: jump landing, bodyweight squat, single-leg squat or treadmill running. A live quality gate makes sure the camera can see you properly before recording starts.
2. **Analyse.** Joint angles, depth, alignment, left/right differences and consistency are measured on the device from 33 body landmarks per frame.
3. **Understand.** You see plain-language results and the measurements behind them. An optional AI coach (Google Gemini) explains them and answers follow-up questions, using only your measurements.
4. **Correct and coach.** A routine is planned from a curated exercise library. A routine player gives spoken cues (ElevenLabs voices).
5. **Re-test and track.** Later assessments are compared against your *own* baseline. A printable **Risk Passport** summarises your history.

An experimental movement-quality model, trained with **Adaption AutoScientist** on a public rehabilitation dataset, is integrated behind a feature flag. See [Adaption](#adaption-movement-quality-model).

---

## 2-minute demo for judges

You need a device with a camera and about 3 m of floor space.

1. **Open the app** at https://moveguard-app.vercel.app. There is no sign-up. A device-only profile is created silently, and the short introduction can be skipped.
2. **Start an assessment** and choose **Bodyweight squat** (8 squats) or **Jump landing** (3 landings). Allow camera access.
3. **Set up.** Place the device 2.5–3.5 m away at about hip height, then face it. The quality gate tells you what to fix, on screen and by voice ("Step back", "Show your feet", "More light"). Once every check has passed for 1.5 s, a 3-second countdown starts the recording. Reps are counted aloud.
4. **Results.** You get the score and category (labelled *Development heuristic (not validated)*), the confidence, the patterns that stood out, the measurements, a left/right comparison and a replay of key moments.
5. **AI coach**, on the results page:
   - **Explain my results** gives a Gemini explanation grounded in your measurements.
   - **Ask the coach** answers follow-up questions, for example "What does knee-in angle mean?". Try "Is my knee injured?" to see the safety decline.
   - **Listen** reads the explanation or answer aloud with ElevenLabs.
6. **Routine.** Open the planned routine and press play. Spoken cues ("Next exercise", rest timers, "Stop if you feel pain") come from the pre-generated Sarah/George voice pack. Every voice command also has a button. You can switch voices in Settings.
7. **Passport.** Open the Passport and choose **Print or save as PDF**.

Everything in this path is stored only in the browser (IndexedDB). Settings has **Download my data** and **Delete all my data**.

---

## Prize integrations

### Google Gemini: grounded AI coach

- **What:** "Explain my results" and "Ask the coach" on the results page.
- **Why:** numbers like "knee-in angle 14°" mean little on their own. The coach turns them into plain language without inventing facts, giving medical advice or recommending exercises outside the library.
- **How:**
  - **Minimal input.** The browser sends a non-identifying summary: assessment type and view, score, category and confidence, movement tags, measured values, a pain flag and the routine's exercise ids. It never sends video, landmarks, ids, names or timestamps.
  - **Grounded prompt.** A server-side function puts these facts in the system instruction and requests **structured JSON** with a response schema. The default model is `gemini-3.5-flash-lite`; `GEMINI_MODEL` overrides it.
  - **Server-side validation of every answer.** An answer is rejected if:
    - a number does not match a measured value (rounding is allowed for);
    - it mentions a tag the analysis did not produce;
    - it names an exercise outside the MoveGuard library;
    - it uses diagnostic or predictive language;
    - it contains links;
    - it exceeds the length limits.

    If pain was reported, the next steps always start with seeing a professional. A rejected answer is retried once, with the list of problems. After that the app keeps its on-device template explanation.
  - **Safety declines.** Questions about pain, injuries, diagnosis or treatment are declined by rules **before** the model is called. The schema also lets Gemini decline off-topic or medical questions itself.
  - **Protection.** The key stays on the server. Requests are rate-limited (15/min per client, 150/min global), cross-site browser calls are refused, and errors are safe. Answers are labelled "Written by Gemini from your measurements" with the model name.
- **Where:**
  - Server: `apps/app/api/coach.ts`, `apps/app/api/_lib/{coach-handler,coach-prompt,grounding,gemini,coach-input}.ts`.
  - Client: `apps/app/src/services/ai/{client,coach-input}.ts`.
  - UI: `apps/app/src/features/assessment/results/AiCoachPanel.tsx`.
  - Tests: `apps/app/src/services/ai/api-{grounding,validation,security,handlers}.test.ts`.

### ElevenLabs: voice coaching

- **What:**
  1. A **pre-generated cue pack**: 59 catalogued cues (setup guidance, rep counts, rest timers, safety and completion cues) in two ElevenLabs voices, **Sarah (calm)** and **George (warm)**, made with `eleven_flash_v2_5` and shipped as static MP3s.
  2. **Live speech** ("Listen") for the coach's explanations and answers.
- **Why:** you cannot read a screen in the middle of a squat. Voice makes setup and routines hands-free.
- **How (credit protection):**
  - **The cue pack costs no credits at runtime.** A script generates it once and skips files that already exist. It works offline and in device-only mode, and no key ever reaches the browser.
  - **Live speech accepts only signed text.** `/api/tts` speaks only text that carries an HMAC signature issued by `/api/coach`, valid for 24 h, so it cannot be used as an open text-to-speech proxy.
  - **Further limits.** Live speech also has:
    - a voice allow-list;
    - a 900-character cap and a 4 KB body limit;
    - rate limits of 8/min per client and 60/min global;
    - an in-memory cache, so replaying the same text does not spend credits again;
    - refusal of cross-site calls.
  - **Fallback.** Cue playback falls back from ElevenLabs to the device's built-in voice. "Voice by ElevenLabs" attribution is shown wherever ElevenLabs audio is used.
- **Where:**
  - Generator: `scripts/generate-voice-cues.mjs`.
  - Pack: `apps/app/public/voice/` (`manifest.json` plus `sarah/` and `george/`).
  - Playback: `apps/app/src/services/audio/{voicePack,coach,remoteProviders}.ts`.
  - Live speech: `apps/app/api/tts.ts`, `apps/app/api/_lib/{tts-handler,signing}.ts`.

### Adaption: movement-quality model

Full report: [docs/ml/ADAPTION_MODEL.md](docs/ml/ADAPTION_MODEL.md). Code: `ml/adaption/`.

- **What:** a small language model, fine-tuned with **Adaption AutoScientist**, that reads a text summary of one repetition's biomechanical features and answers `{"exercise": …, "form": "correct" | "incorrect"}`. In the app it would add a second opinion on squat form, labelled **"Experimental model trained with Adaption"**. It never changes the risk score.
- **Why:** to learn, from real expert-designed recordings, whether a repetition looks like the correct way to do an exercise or like a known faulty pattern. Predicting the exercise as well gives an out-of-distribution guard: if the model does not see a deep squat, the app shows "uncertain".
- **Data:** **UI-PRMD** (University of Idaho; PDDL 1.0): 10 healthy adults, 10 rehabilitation exercises, each performed correctly and deliberately "non-optimally". The model uses Vicon motion capture at 100 Hz, and 1,979 of 1,980 episodes are usable.
  - The split is by participant and was fixed before modelling: **train s01–s08** (1,579 episodes), **held-out test s09–s10** (400 episodes). Test rows were never uploaded to Adaption.
  - 25 documented features are computed per episode. Each episode is rendered three ways: all features, a front-camera subset and a side-camera subset. The camera subsets match what MoveGuard measures from a phone.
  - This gives **4,737 training rows**, all real data, with no synthetic augmentation. The Python training renderer and the TypeScript serving renderer produce byte-identical text, checked by shared fixtures.
- **AutoScientist run:**
  - The final run (`43235ec1-…`) used base model **`Qwen/Qwen3.5-2B`**, the smallest SFT model listed, with LoRA instruction tuning. It **succeeded** after 1 of 2 iterations.
  - The platform's **best win rate was 0.4319 against a target of 0.9**. By Adaption's own head-to-head metric, the adapted model did **not** beat the base model.
  - That metric compares free-text answers on rows from the training participants. It is not label accuracy and not a participant-level test.
  - Two earlier runs are documented: a cancelled 4B run, and a failed run caused by a column-mapping issue that was diagnosed and fixed.
- **Local baselines (same split, scikit-learn):**
  - Held-out test: exercise classification 91.8 % and form over all exercises 89.0 % (n = 400).
  - Deep-squat form: 95–97.5 % on the two test people (n = 40). That figure is optimistic. Leave-one-participant-out validation (about 65–77 % ± 15–20 pp) is the realistic expectation for a new person.
  - Source: `ml/adaption/reports/baselines.md`.
- **Integration:**
  - `POST /api/quality-model` takes strictly validated numbers only (no video, landmarks or ids), renders the same text as training and calls an OpenAI-compatible endpoint serving the LoRA.
  - Without configuration it returns `503 not_configured` and the UI hides the block.
  - Adaption does not host inference for trained checkpoints, so serving needs our own endpoint (for example vLLM with the downloaded LoRA). **This is not enabled on the demo deployment.**
- **Where:** `ml/adaption/` (extraction, features, dataset, baselines, AutoScientist client, evaluation), `apps/app/api/quality-model.ts`, `apps/app/src/services/ai/adaption.ts` and its tests.

<!-- ADAPTION_RESULTS:START -->
**Adaption AutoScientist results (real runs, 2026-12-15; details in [§5.1 of the report](docs/ml/ADAPTION_MODEL.md#51-run-state-at-hand-off)):**

| Run | Recipe | Optimiser steps | Eval loss (Adaption holdout) | Best win rate vs base model |
|---|---|---|---|---|
| `43235ec1` | AutoScientist default (1 epoch, lr 1e-5) | 21 | 2.65 | 0.43 |
| **`8e691965`** (selected) | our overrides (3 epochs, lr 2e-4, batch 8) on `Qwen/Qwen3.5-2B`, LoRA r16 | 63 | **0.143** | **0.89** (target 0.90) |

The win rate is Adaption's own head-to-head comparison on rows from the training participants: a training-side signal, **not** a test accuracy. **Held-out evaluation on participants s09–s10 is still pending**: Adaption does not host trained checkpoints, and running the downloaded LoRA needs the 4.5 GB base model plus a GPU server, which did not fit before the submission. Until it is served, the app keeps the "Experimental model trained with Adaption" block hidden; the integration code (`apps/app/api/quality-model.ts`, `apps/app/src/services/ai/adaption.ts`) is ready and tested.
<!-- ADAPTION_RESULTS:END -->

**Known limits:**
- Small, homogeneous cohort, with errors performed deliberately rather than by patients.
- A lab-to-phone sensor gap: the model has never seen phone-camera data.
- Laterality: left-dominant performers score worse.

---

## How the camera analysis works

1. **Pose on the device.** MediaPipe Pose Landmarker (WebAssembly, `pose_landmarker_lite` or `full`) runs in the browser in video mode. It gives 33 image landmarks and 33 world landmarks per frame. Frames are smoothed with a visibility-gated One Euro filter and monitored for gaps and glitches.
2. **Quality gate.** Nine checks run over a rolling 1.5 s window: person present, full body visible, distance, framing and camera roll, lighting and backlight, occlusion, standing still, camera motion, and view angle. Each failure comes with a specific fix. Recording starts only when every check has passed continuously for 1.5 s.
3. **Reps and features.** A protocol state machine detects reps live.
   - **Metrics:** knee-in angle, knee flexion, knee-to-ankle separation ratio, squat depth, trunk lean, lateral weight shift, time to stabilise after landing, pelvic drop, cadence, overstride and others.
   - **Derived:** left/right asymmetry, movement consistency and form drift across the set.
   - Each value is the median across valid reps. The formulas are in [docs/ANALYSIS_SPEC.md](docs/ANALYSIS_SPEC.md).
4. **Score: a development heuristic, clearly labelled.** Each metric gets a concern from 0 to 1, using thresholds in `packages/core/data/thresholds.json`. The weighted average becomes a 0–100 score with categories low (< 35), moderate (35–64) and elevated (≥ 65), plus movement tags.
   - The score is shown everywhere as **"Development heuristic (not validated)"**. It is not a trained model and not an injury probability.
   - It is withheld (retake required) when tracking confidence is low or fewer than 3 metrics are available.
5. **Plan.** Rules map tags to exercises from a curated library of 19 exercises, which is pending clinical review.

Only keypoints are recorded, never video. Progress compares each result with your own baseline, using minimal detectable change, never a population norm.

---

## Privacy and safety

- **Camera video never leaves the device** and is never stored. Only keypoints and derived measurements are kept.
- **Device-only mode** (the demo) keeps everything in the browser's IndexedDB, with no account and no server-side storage. Settings has download and delete options. There are no third-party analytics and no advertising cookies.
- **AI calls carry a minimal summary** (measurements and tags, no identifiers), sent only when you press a coach button. Keys exist only as server environment variables, never in client code or the repository.
- **Security:** strict input validation, body-size caps, rate limits, safe error messages and no sensitive data in logs. A Content-Security-Policy and security headers are set; `wasm-unsafe-eval` is allowed on the app only, for MediaPipe.
- **Safety:**
  - Spoken and written "stop if you feel pain" cues.
  - Pain reports always lead to "see a qualified professional".
  - Medical questions to the coach are declined.
  - No diagnostic wording.
  - Risk is never shown by colour alone.

---

## Architecture

```
 BROWSER (on the device)                                  VERCEL (moveguard-app)
 ─────────────────────────────────────────────            ──────────────────────────────────────
 Camera
   └─▶ MediaPipe Pose (WASM) ── 33 landmarks/frame
         └─▶ smoothing + tracking monitor
               └─▶ quality gate ──fail──▶ fix instructions (text + voice)
                     └─▶ rep detection + live cues
                           └─▶ features ─▶ dev heuristic score + tags
                                 └─▶ planner (curated library) ─▶ routine
                                       └─▶ IndexedDB: results, progress, passport

 Results page ── summary (numbers/tags only) ───────────▶ /api/coach ─▶ Gemini
              ◀── validated JSON + speech signature ────    (schema + grounding checks)
              ── signed text ───────────────────────────▶ /api/tts ──▶ ElevenLabs
              ◀── audio/mpeg ───────────────────────────
              ── squat features (numbers only) ─────────▶ /api/quality-model ─▶ served Adaption LoRA
                                                            (not enabled: returns 503, UI hides block)
 Routine/assessment cues ◀── static /voice/*.mp3 (ElevenLabs pack, no key, works offline)
 Coach availability      ◀── /api/ai-status (what is configured, never secrets)
```

The repository also contains a **cloud mode**: Firebase Authentication plus a FastAPI service backed by Firestore, with passport sharing and a clinician dashboard. It is implemented, but **not enabled in the submitted demo**. See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md).

| Path | What it is |
|---|---|
| `apps/landing` | Landing site (React 19, Three.js / React Three Fiber, anime.js) |
| `apps/app` | Main app (React 19, MediaPipe Tasks Vision, IndexedDB) and its Vercel functions in `apps/app/api` |
| `packages/core` | Pure TypeScript domain logic: landmarks, quality gate, features, heuristic, planner, plus shared JSON data (exercises, cues, thresholds) |
| `packages/ui` | Design tokens, fonts, accessible components and charts |
| `ml/adaption` | Adaption training pipeline (Python) |
| `ml/moveguard_ml` | General ML pipeline scaffold (registry, schema) |
| `services/api`, `firebase`, `infra` | Cloud-mode API, Firestore rules, Docker/nginx/Cloud Run (not used by the demo) |
| `apps/annotate` | Internal physiotherapist annotation and research-collection tool |
| `docs` | Architecture, specifications, ML report, dataset dossiers |

## Tech stack

- **Front end:** TypeScript 7, React 19, Vite 8, MediaPipe Tasks Vision 1.4, Three.js / React Three Fiber / drei (landing), anime.js 5, idb, zod 4, Vitest 5.
- **Serverless:** Vercel Node.js functions (web-standard `Request`/`Response`).
- **AI:** Google Gemini API, ElevenLabs text-to-speech (`eleven_flash_v2_5`), Adaption AutoScientist (Qwen3.5-2B LoRA).
- **ML:** Python 3.13, NumPy, SciPy, scikit-learn.
- **Cloud mode (not deployed):** FastAPI, Firebase Authentication, Firestore.

---

## Running locally

Needs Node.js 22 or newer (developed on Node 26) and npm 11.

```bash
npm install
npm run fetch:models       # downloads the MediaPipe pose models into apps/app/public/models
cp .env.example .env       # optional; leave Firebase/API values empty for device-only mode
npm run dev:landing        # http://localhost:5173
npm run dev:app            # http://localhost:5174
```

**Environment files:**
- **Root `.env`:** public build-time values only (`MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL`, `VITE_*`), documented in [.env.example](.env.example). Never put secrets in it.
- **AI functions (`apps/app/api`):** these run on Vercel and read server-side environment variables. Only the names are listed here:
  - `GEMINI_API_KEY`, `GEMINI_MODEL`;
  - `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICES`;
  - `COACH_SIGNING_SECRET` (optional);
  - `ADAPTION_INFERENCE_URL`, `ADAPTION_MODEL_ID`, `ADAPTION_API_KEY` or `ADAPTION_INFERENCE_KEY`.

  The Vite dev server does not serve `/api`. Under `npm run dev:app` the coach buttons are therefore unavailable, and the app shows its on-device template explanations. The voice-cue pack works because it is a set of static files.
- **`services/api/.env`:** cloud-mode API only; see `services/api/.env.example`.

**Checks:**

```bash
npm run typecheck          # core, ui, landing, app, annotate
npm test                   # Vitest suites
```

The ML pipeline has its own virtual environment and tests: `ml/adaption/.venv/Scripts/python -m pytest ml/adaption/tests -q`. To set it up, see [§9 of the Adaption report](docs/ml/ADAPTION_MODEL.md#9-reproduce).

---

## Project status

| Area | Status |
|---|---|
| Camera assessment (pose on device, quality gate, rep detection, features) | **Working** in the demo, with 4 protocols. Measurements come from a single 2D camera, so they are estimates. |
| Risk score | **Development heuristic, not a validated model.** Labelled as such everywhere. No accuracy is claimed. |
| Exercise library and planner | **Working.** 19 exercises, all marked `pending_clinical_review`. |
| Routine player with voice cues | **Working.** ElevenLabs cue pack (2 voices × 59 cues), with the device voice as fallback. |
| Gemini AI coach (Explain / Ask) | **Working** on the demo deployment, with server-side grounding checks and safety declines. |
| ElevenLabs live speech (Listen) | **Working** on the demo deployment, for signed coach text only. |
| Progress, baseline comparison, Risk Passport (print/PDF) | **Working** in device-only mode. |
| Adaption movement-quality model | **Trained** (AutoScientist run succeeded, win rate 0.4319). Held-out evaluation **pending**. Serving **not enabled**, so the block is hidden. |
| Trained risk model (ONNX contract, server loader) | **Planned.** The contract and loader exist; there is no model yet ([docs/MODEL.md](docs/MODEL.md)). |
| General ML pipeline (`ml/moveguard_ml`) | **Partially built.** Four dataset dossiers reviewed (UI-PRMD, KIMORE, BioCV, Stanford FAIR); only UI-PRMD is used so far. |
| Cloud accounts, passport sharing, clinician dashboard | **Implemented in code, not enabled in the demo.** Firestore emulator tests and Cloud Run deployment have not been run. |
| Landing page | **Live.** Its product demo uses demonstration data, labelled on screen. |

---

## Credits

- **UI-PRMD dataset:** A. Vakanski, H.-p. Jun, D. Paul, R. Baker, "A Data Set of Human Body Movements for Physical Rehabilitation Exercises," *Data* 3(1):2, 2018, [doi:10.3390/data3010002](https://doi.org/10.3390/data3010002). Dataset on Zenodo: [doi:10.5281/zenodo.23104965](https://doi.org/10.5281/zenodo.23104965). Released under the **Open Data Commons PDDL 1.0**.
- **MediaPipe** Tasks Vision and the Pose Landmarker models, by Google, under the **Apache License 2.0**.
- **Voices** by **ElevenLabs** (Sarah and George premade voices). "Voice by ElevenLabs" appears in the app wherever they are used.
- **Google Gemini** API for coach explanations. **Adaption** AutoScientist for fine-tuning, with base model Qwen/Qwen3.5-2B.
- **Fonts:** Newsreader, Atkinson Hyperlegible Next and Atkinson Hyperlegible Mono, all under the **SIL Open Font License 1.1**, via Fontsource.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system shape, data flow, runtime modes, security model
- [docs/ANALYSIS_SPEC.md](docs/ANALYSIS_SPEC.md): quality gate, metrics, heuristic, explanation rules
- [docs/ml/ADAPTION_MODEL.md](docs/ml/ADAPTION_MODEL.md): Adaption model report. [docs/ML_STATUS.md](docs/ML_STATUS.md): ML status ledger.
- [docs/MODEL.md](docs/MODEL.md): risk-model plan and contract. [docs/datasets/](docs/datasets/): dataset dossiers.
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md), [docs/API.md](docs/API.md), [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)
- [docs/brief/MASTER_PROMPT.md](docs/brief/MASTER_PROMPT.md): the full product brief
