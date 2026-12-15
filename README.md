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

## How we used Google Gemini, ElevenLabs and Adaption (stage study guide)

**The one-line story:** your phone camera sees your movement, MoveGuard measures it on your device, **Gemini explains** what the numbers mean in plain language, **ElevenLabs speaks** to you while you move, and **Adaption trained our own movement-quality model** on real lab data.

```
Camera ──▶ MediaPipe (on device, 33 body points) ──▶ measurements (knee angles, landing, symmetry…)
                                                        │
   ElevenLabs voice cues guide you while you move ◀─────┤
                                                        ├──▶ Gemini: "what does this mean for me?" (explain + Q&A)
                                                        │        └──▶ ElevenLabs reads the explanation aloud ("Listen")
                                                        └──▶ Adaption-trained model: "does this repetition look correct?"
```

| | Problem it solves | What the judge sees | Status |
|---|---|---|---|
| **Gemini** | Numbers like "knee-in 14°" mean nothing to most people | Results page: **Explain my results** and **Ask the coach** | Live on the hosted app |
| **ElevenLabs** | You can't read a screen in the middle of a squat | Spoken coaching during the camera assessment and routine; **Listen** on results | Live on the hosted app |
| **Adaption** | We need our *own* model that learns what correct vs faulty movement looks like | Real training runs, results and a ready integration (report: [docs/ml/ADAPTION_MODEL.md](docs/ml/ADAPTION_MODEL.md)) | Model trained; live serving not enabled yet |

---

### 1. Google Gemini: the grounded AI movement coach

**Say this on stage (≈20 s):** "After your assessment, MoveGuard has precise measurements, but people don't think in degrees. So we built an AI coach with Gemini. It explains *your* result in plain language and answers your questions. The important part: Gemini only sees your measurements, and every sentence it writes is checked on our server. If it invents a number, mentions something we didn't measure, or uses medical language, we reject it."

**Demo moment:** finish an assessment (or open a result) → **Explain my results** → read the summary, the observation per movement pattern and the next steps → type a question in **Ask the coach**, e.g. *"Why does knee alignment matter?"* or *"Which exercise should I start with?"* → try a medical question (*"Do I have a torn ligament?"*) and show the polite decline.

**How it works, step by step:**
1. **The phone measures, not the AI.** All analysis (33 body points, knee angles, landing, symmetry) runs in the browser. Gemini is never shown video or body points.
2. **A minimal, anonymous summary goes to our server:** assessment type, score and confidence, the movement patterns found (with side and severity), the measured values, a pain flag and the exercise ids in the routine. No name, no id, no video, no timestamps.
3. **Our server function (`/api/coach`) calls Gemini** (`gemini-3.5-flash-lite`) with a strict system instruction (explain only these facts, no diagnosis, no injury prediction, only exercises from our library, calm plain language) and asks for **structured JSON** using a response schema: `summary`, `observations` per pattern, `nextSteps`.
4. **We fact-check Gemini before showing anything.** The answer is rejected if it contains a number that isn't in the measurements, a movement pattern we didn't detect, an exercise outside the library, a link, diagnostic or predictive wording, or is too long. A rejected answer is retried once with the list of problems; if it fails again the app keeps its own on-device explanation (the user never sees a bad answer).
5. **Safety rules run before the model.** Questions about pain, injury, diagnosis or treatment get a fixed, friendly reply ("please see a qualified professional") without calling Gemini at all; these replies are labelled as MoveGuard safety rules, not Gemini. If pain was reported, the first next step is always to see a professional.
6. **Labelled and protected.** Answers show "Written by Gemini from your measurements" with the model name. The API key lives only on the server; requests are rate-limited (15/min per client, 150/min overall) and cross-site calls are refused.

**Why this is a strong use of Gemini:** it turns raw biomechanics into personalised, understandable advice (the "chatbot that gives personalised advice" idea), but *grounded*: Gemini is used for what it is great at (language and explanation) while the facts come from our measurements and every output is verified.

**Likely judge questions:**
- *"What if Gemini hallucinates?"* → Every answer is validated on the server against the input; invented numbers, patterns or exercises are rejected and the app falls back to its own text.
- *"Isn't it giving medical advice?"* → No: medical questions are declined by rules before Gemini is called, diagnostic words are blocked, and the app is framed as screening, not diagnosis.
- *"What data does Google get?"* → Only an anonymous summary of measurements; never video, images, body points or identity.

**Code:** `apps/app/api/coach.ts`, `apps/app/api/_lib/{coach-handler,coach-prompt,grounding,gemini,coach-input}.ts` (server); `apps/app/src/services/ai/` (client); `apps/app/src/features/assessment/results/AiCoachPanel.tsx` (UI); tests `apps/app/src/services/ai/api-*.test.ts`.

---

### 2. ElevenLabs: hands-free voice coaching

**Say this on stage (≈20 s):** "During a squat or a jump you can't look at your phone. So MoveGuard talks to you with ElevenLabs voices: it tells you to step back until your whole body is in frame, counts you in, reminds you to keep your knees aligned and to land softly, and guides you through the routine. And on the results page, one tap reads Gemini's explanation aloud."

**Demo moment:** start a camera assessment with sound on → hear setup guidance and the countdown → do the movement and hear the cues → open the routine player and hear "Next exercise", rest and "Switch sides" → on the results page press **Listen**.

**How it works, step by step (two layers):**
1. **A pre-recorded voice pack (no delay, works offline).** A script (`scripts/generate-voice-cues.mjs`) sent every coaching line in our cue catalogue to ElevenLabs once: **59 cues** (setup guidance, countdown, rep counts, form cues such as "Keep your knees aligned." and "Try a softer landing.", rest timers, safety and completion) in **two voices, Sarah (calm) and George (warm)**, model `eleven_flash_v2_5`. They are shipped as small MP3 files with the app (`apps/app/public/voice/`).
2. **A smart audio coach plays them.** One utterance at a time (never overlapping), important/safety cues interrupt less important ones, frequent cues are throttled so it never chatters, and if a file is missing it falls back to the device's own voice. Because the files are static, the voice works offline and costs **zero credits** at runtime, and no key is ever in the browser.
3. **Live speech for dynamic text.** Gemini's explanation is new every time, so **Listen** calls our server function `/api/tts`, which calls ElevenLabs and returns the audio.
4. **Abuse-proof by design.** `/api/tts` only speaks text that carries a cryptographic signature (HMAC) issued by our own `/api/coach` endpoint, so nobody can use our key as a free text-to-speech service. Plus: a voice allow-list, a 900-character cap, rate limits (8/min per client, 60/min overall), and caching so replays don't spend credits again.
5. **Credit-aware.** We run on a fixed free-tier quota, so the pack is generated once, live speech is short and cached, and if the quota ever runs out the app quietly switches to the device voice. "Voice by ElevenLabs" is credited wherever it's used.

**Why this is a strong use of ElevenLabs:** voice is not decoration here; it makes the core experience (exercising in front of a camera) usable hands-free, and the signed-text design shows responsible use of an AI voice API.

**Likely judge questions:**
- *"Why pre-generate instead of calling the API live?"* → Coaching must be instant (no network delay mid-squat), work offline, and not burn credits; only truly dynamic text (Gemini's explanation) is synthesised live.
- *"Can someone abuse your key?"* → No: live speech only accepts text signed by our own coach endpoint, with rate limits and length caps.
- *"Does MoveGuard record my voice?"* → No. Speaker output (ElevenLabs) is separate from the optional push-to-talk voice commands, which are never continuous and never stored.

**Code:** `scripts/generate-voice-cues.mjs`, `apps/app/public/voice/` (manifest + `sarah/` + `george/`), `apps/app/src/services/audio/` (voice pack, coach queue), `apps/app/api/tts.ts`, `apps/app/api/_lib/{tts-handler,signing}.ts`.

---

### 3. Adaption: training MoveGuard's own movement-quality model

**Say this on stage (≈30 s):** "We didn't want to rely only on hand-written rules, so we trained our own AI model with Adaption's AutoScientist. We took UI-PRMD, a real public dataset where 10 people performed 10 exercises both correctly and incorrectly in a motion-capture lab. We turned every repetition into a biomechanics summary and asked a model to answer: which exercise is this, and was the form correct? We split the data by person, so two people were never shown to the model. Adaption fine-tuned a Qwen 2B model for us. Our first run under-trained; we diagnosed it from the loss curve, changed the recipe, and the second run reached a 0.89 win rate against the base model, with the loss dropping from 2.65 to 0.14."

**What AutoScientist is (one sentence):** Adaption's automated training loop; you upload your own data, it picks or accepts a training recipe, fine-tunes an open model (here with LoRA adapters), and evaluates the result against the base model with a **win rate**.

**How we did it, step by step:**
1. **Real data, legally usable.** UI-PRMD (University of Idaho; public domain, PDDL 1.0): 10 healthy adults × 10 rehabilitation exercises (including the deep squat), each done correctly and deliberately "non-optimally", recorded with Vicon motion capture at 100 Hz. 1,979 of 1,980 repetitions were usable.
2. **Biomechanics features.** For each repetition we compute 25 documented features with NumPy/SciPy (knee flexion range, hip/pelvis depth, trunk inclination, knee-to-ankle separation, left/right asymmetry, duration, speed, smoothness…). Each repetition is written three ways: all features, a *front-camera* subset and a *side-camera* subset, matching what MoveGuard can measure from a phone.
3. **Fair split, fixed before training.** Participants s01–s08 for training (1,579 repetitions), **s09–s10 held out as the test set (400 repetitions) and never uploaded** to Adaption.
4. **Training data for a language model.** Each row is a text summary of the features (prompt) and the answer as JSON (`{"exercise": …, "form": "correct" | "incorrect"}`): **4,737 real training rows**, no synthetic data.
5. **Uploaded and trained with the Adaption Python SDK** (`ml/adaption/`). Along the way we found and fixed a real pipeline issue: in raw upload mode the platform stored our rows in different columns, so the first attempt trained on empty fields; we diagnosed it from the exported dataset and fixed it with an explicit column mapping.
6. **Run 1 (AutoScientist's default recipe, 1 epoch):** succeeded but under-trained: 21 optimiser steps, loss 2.65, **win rate 0.43** (it did not beat the base model).
7. **Run 2 (our recipe: 3 epochs, learning rate 2e-4, batch 8, chosen from the training-side evidence only):** 63 optimiser steps, loss **0.143**, **win rate 0.89** (target 0.90). The trained LoRA adapter (about 44 MB) was downloaded.
8. **Integrated into the app, ready to switch on.** `POST /api/quality-model` takes only validated numbers (no video, no body points, no ids), writes them in exactly the same text format as training (checked byte-for-byte by shared tests) and calls the served model; the results page then shows a squat-form second opinion labelled **"Experimental model trained with Adaption"**. It never changes the risk score.

<!-- ADAPTION_RESULTS:START -->
**Results (real runs, 2026-12-15; details in [§5.1 of the report](docs/ml/ADAPTION_MODEL.md#51-run-state-at-hand-off)):**

| Run | Recipe | Optimiser steps | Eval loss (Adaption holdout) | Best win rate vs base model |
|---|---|---|---|---|
| `43235ec1` | AutoScientist default (1 epoch, lr 1e-5) | 21 | 2.65 | 0.43 |
| **`8e691965`** (selected) | our overrides (3 epochs, lr 2e-4, batch 8) on `Qwen/Qwen3.5-2B`, LoRA r16 | 63 | **0.143** | **0.89** (target 0.90) |

**Reference baselines on the same split (scikit-learn, held-out test people s09–s10):** exercise classification **91.8 %** (n = 400), correct-vs-incorrect form over all exercises **89.0 %** (n = 400), deep-squat form 95–97.5 % (n = 40, optimistic: leave-one-person-out validation of about 65–77 % is the realistic expectation for a new person). Source: `ml/adaption/reports/baselines.md`.
<!-- ADAPTION_RESULTS:END -->

**Be honest about these on stage (judges respect it):**
- The **win rate is Adaption's own training-side comparison** (on rows from the training participants), not a test accuracy. **Testing the Adaption model on the two held-out people is still pending**.
- **Adaption doesn't host trained models**, so showing it live needs our own GPU server for the adapter (for example vLLM). Until then the app keeps the Adaption block hidden instead of faking it; the endpoint and UI are built and tested.
- The cohort is small and healthy, the "incorrect" movements were performed on purpose, and the model has learned from lab motion capture, not phone cameras (the lab-to-phone gap is the next thing to close).

**Likely judge questions:**
- *"Why a language model for a classification task?"* → Adaption's platform fine-tunes language models, so we framed movement quality as "read a structured biomechanics summary, answer in JSON". A 2B model with a 44 MB LoRA adapter is small, and the same model can later learn to explain its answer. We also predict the exercise, which works as a sanity check: if the model doesn't recognise a squat, the app shows "uncertain".
- *"How do you know it's not cheating?"* → The split is by person, fixed before training, and the two test people were never uploaded.
- *"What did you learn from run 1?"* → That the default recipe under-trained (21 steps, flat loss); we changed epochs and learning rate based on training-side evidence only and the loss fell from 2.65 to 0.14.

**Code and report:** `ml/adaption/` (extraction, features, dataset, baselines, AutoScientist client, evaluation), `apps/app/api/quality-model.ts`, `apps/app/src/services/ai/adaption.ts`, full write-up in [docs/ml/ADAPTION_MODEL.md](docs/ml/ADAPTION_MODEL.md).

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
| Adaption movement-quality model | **Trained** (selected AutoScientist run 8e691965 succeeded: win rate 0.89, eval loss 0.143). Held-out evaluation **pending**. Serving **not enabled**, so the block is hidden. |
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
