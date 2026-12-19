# MoveGuard

**Camera-based movement screening with on-device pose analysis, grounded AI explanation and voice coaching.**

| Resource | Location |
|---|---|
| Landing site | https://moveguard-rho.vercel.app |
| Web application (no account required) | https://moveguard-app.vercel.app |
| Source repository | https://github.com/lokeshkrishnanv/MoveGaurd |

> **Screening, not diagnosis.** MoveGuard helps people notice movement patterns. It does not diagnose injuries or medical conditions, and its scores are not injury probabilities. Anyone with pain or an injury should consult a qualified professional.

---

## Contents

1. [Overview](#1-overview)
2. [System architecture](#2-system-architecture)
3. [Movement analysis pipeline](#3-movement-analysis-pipeline)
4. [AI components](#4-ai-components)
   - 4.1 [Google Gemini: grounded movement coach](#41-google-gemini-grounded-movement-coach)
   - 4.2 [ElevenLabs: voice coaching](#42-elevenlabs-voice-coaching)
   - 4.3 [Adaption: movement-quality model](#43-adaption-movement-quality-model)
5. [Privacy, security and safety](#5-privacy-security-and-safety)
6. [Technology stack](#6-technology-stack)
7. [Repository structure](#7-repository-structure)
8. [Local development](#8-local-development)
9. [Deployment](#9-deployment)
10. [Implementation status](#10-implementation-status)
11. [Limitations and future work](#11-limitations-and-future-work)
12. [Credits and licences](#12-credits-and-licences)
13. [Further documentation](#13-further-documentation)

---

## 1. Overview

### 1.1 Problem

Movement faults such as knees collapsing inward on landing, shallow or uneven squats, and overstriding when running are linked to a higher risk of lower-limb injury. Assessing them normally needs a clinician or a motion-capture lab. Most people never get that assessment. When they do get feedback, it often arrives as numbers they cannot interpret.

### 1.2 Solution

MoveGuard turns an ordinary phone or laptop camera into a guided movement-screening tool. It works as a closed loop:

| Stage | What happens |
|---|---|
| **Scan** | A guided camera assessment. A live quality gate confirms that the camera can see the person properly before recording starts. |
| **Analyse** | Joint angles, depth, alignment, left/right differences and consistency are computed on the device from 33 body landmarks per frame. |
| **Understand** | Results are shown in plain language with the underlying measurements. An optional AI coach (Google Gemini) explains them and answers follow-up questions, using only those measurements. |
| **Correct** | A corrective routine is planned from a curated exercise library. |
| **Coach** | A routine player gives spoken guidance using ElevenLabs voices, so the user does not need to watch the screen. |
| **Re-test and track** | Later assessments are compared with the user's own baseline. A printable **Risk Passport** summarises their history. |

A movement-quality model trained with **Adaption AutoScientist** on a public rehabilitation dataset is integrated behind a feature flag (Section 4.3).

### 1.3 Design principles

- **On-device analysis.** Pose estimation, quality checks, measurement and scoring all run in the browser. Camera video never leaves the device.
- **Grounded AI.** Language models explain measured facts; they never produce the facts. Every model output is checked on the server against the input before it is shown.
- **Graceful degradation.** Each AI feature has a non-AI fallback: template explanations, a device speech engine and a hidden model block. The core assessment works with no network services at all.
- **Transparency.** The score is labelled as a development heuristic, AI output is attributed to its source, and features that are not validated are not presented as if they were.

---

## 2. System architecture

### 2.1 High-level architecture

MoveGuard is a client-heavy web application. All movement analysis runs in the browser. A small set of stateless serverless functions on Vercel acts as a secure gateway to the external AI services, so that no API key ever reaches the client.

```
┌────────────────────────────── BROWSER (user's device) ───────────────────────────────┐
│                                                                                      │
│  Camera ──> MediaPipe Pose Landmarker (WebAssembly) ──> 33 landmarks per frame       │
│             │                                                                        │
│             v                                                                        │
│  One Euro smoothing + tracking monitor (gaps, glitches, confidence)                  │
│             │                                                                        │
│             v                                                                        │
│  Quality gate (9 checks) ──fail──> corrective instruction (on screen + voice)        │
│             │ pass                                                                   │
│             v                                                                        │
│  Protocol state machine: rep / foot-strike detection + live voice cues               │
│             │                                                                        │
│             v                                                                        │
│  Feature extraction ──> development heuristic score + movement tags                  │
│             │                                                                        │
│             v                                                                        │
│  Rule-based planner (curated library) ──> corrective routine                         │
│             │                                                                        │
│             v                                                                        │
│  IndexedDB: results, keypoint replays, progress, Risk Passport                       │
│                                                                                      │
└────┬──────────────────────┬──────────────────────┬───────────────────────────────────┘
     │ measurements only    │ signed text only     │ numeric features only
     v                      v                      v
┌──────────────────────────── VERCEL SERVERLESS FUNCTIONS ─────────────────────────────┐
│  /api/coach             /api/tts               /api/quality-model    /api/ai-status  │
│  validate input         verify HMAC signature  validate features     report which    │
│  safety rules           voice allow-list       render training       services are    │
│  Gemini call            length + rate limits   text format           configured      │
│  grounding checks       ElevenLabs call        call served model     (no secrets)    │
│  sign speech text                                                                    │
└────┬──────────────────────┬──────────────────────┬───────────────────────────────────┘
     v                      v                      v
   Google Gemini API      ElevenLabs TTS API     Adaption-trained LoRA model
                                                 (serving not yet enabled)

Static assets (no key, cacheable, work offline once loaded):
  /models/*     MediaPipe pose models (self-hosted)
  /mediapipe/*  MediaPipe WebAssembly runtime (self-hosted)
  /voice/*      pre-generated ElevenLabs cue pack (59 cues × 2 voices)
```

### 2.2 Runtime components

| Component | Technology | Responsibility |
|---|---|---|
| Landing site (`apps/landing`) | React 19, Three.js / React Three Fiber, anime.js | Product presentation: 3D hero scene, a scroll-driven transformation from phone to analysis pipeline, and an interactive simulated assessment |
| Web application (`apps/app`) | React 19, MediaPipe Tasks Vision, IndexedDB | Camera assessment, results, AI coach, routine player, progress, Risk Passport, settings |
| Domain core (`packages/core`) | Pure TypeScript, no browser dependencies | Landmark model, quality gate, tracking, feature extraction, heuristic scoring, tags, planner, cue catalogue, exercise library and thresholds |
| UI kit (`packages/ui`) | TypeScript, CSS custom properties | Design tokens, fonts, accessible components, charts, light and dark themes |
| Serverless functions (`apps/app/api`) | Vercel Node.js functions, web-standard `Request`/`Response` | Secure gateway to Gemini, ElevenLabs and the Adaption model; input validation, rate limiting, output verification |
| ML pipeline (`ml/adaption`) | Python 3.13, NumPy, SciPy, scikit-learn, Adaption SDK | Dataset extraction, biomechanical features, baselines, AutoScientist training and evaluation |

### 2.3 Assessment data flow

1. The user selects a protocol and grants camera access. The front or back camera can be switched at any time from the top bar.
2. Every video frame goes to MediaPipe in the browser. Only the resulting landmarks are kept; frames are discarded right away.
3. The quality gate evaluates a rolling window of landmarks every 100 ms. When all required checks pass, a 3-second countdown starts recording.
4. During recording, the protocol state machine detects repetitions or foot strikes and triggers spoken cues.
5. When recording ends, features are computed, scored, tagged and turned into a routine. Everything is saved to IndexedDB.
6. On the results page, the user may ask the AI coach for an explanation. Only a minimal, anonymous summary of measurements is sent.

### 2.4 Runtime modes

| Mode | Storage | Accounts | Status |
|---|---|---|---|
| **Device-only** | Browser IndexedDB | None (a local profile is created silently) | Deployed |
| **Cloud** | Firestore via a FastAPI service | Firebase Authentication; passport sharing and a clinician dashboard | Built in the repository, not deployed (needs a Firebase project) |

---

## 3. Movement analysis pipeline

### 3.1 Assessment protocols

| Protocol | Camera view | Task | Principal measurements |
|---|---|---|---|
| Jump landing | Front | 3 landings from a low box or in place | Knee-in angle at landing, knee flexion, time to stabilise, trunk lean, left/right asymmetry, consistency across landings, knee-in change from the first landing to the last |
| Bodyweight squat | Front | 8 squats at a controlled pace | Knee alignment, depth, trunk lean, repetition consistency, form drift across the set |
| Single-leg squat | Front | 5 squats on each leg, with a support nearby | Standing-knee alignment, pelvic drop, depth, lateral trunk lean, left/right difference, consistency and form drift for each leg |
| Treadmill running | Side | 30–45 s at a comfortable pace | Cadence, overstride, vertical oscillation, knee flexion at foot strike, trunk lean, step-timing asymmetry, stride consistency, overstride change over the run |

The camera is placed 2.5–3.5 m away at about hip height for every protocol.

### 3.2 Pose estimation

- **Model.** MediaPipe Pose Landmarker (`pose_landmarker_lite` or `full`), run in video mode through WebAssembly. Both the model files and the runtime are self-hosted.
- **Output.** 33 image landmarks and 33 world landmarks per frame, each with visibility and presence scores.
- **Smoothing.** A visibility-gated One Euro filter reduces jitter without adding noticeable lag.
- **Tracking monitor.** Detects dropped frames, landmark glitches and tracking collapse, and produces a per-session tracking confidence.

### 3.3 Capture quality gate

The quality gate keeps unreliable recordings from being analysed. It evaluates nine checks over a rolling window of about 1 second (at least 12 frames, extended to at most 4 seconds when the frame rate is low):

| Check | Purpose | Effect on failure |
|---|---|---|
| Person present | A single person is detected | Blocks |
| Full body visible | The required joints are visible and inside the frame | Blocks |
| Distance | The person is neither too close nor too far | Blocks |
| View angle | Facing the camera (front protocols) or side-on (running) | Blocks |
| Framing | The body is roughly centred and the camera is level | Warns, and blocks only at the frame edge |
| Lighting | The scene is neither too dark nor overexposed | Blocks when dark or overexposed; warns when backlit or flat |
| Occlusion | The key joints are not hidden | Blocks |
| Camera motion | The camera is held still | Warns; blocks only when the camera moves a lot |
| Stability | The person is standing still before starting (not checked for running) | Warns; blocks only for large movement or jittery tracking |

Every failed check comes with a specific instruction, shown on screen and spoken aloud ("Step back", "Show your feet", "More light"). Recording starts once the required checks have passed for **0.7 s**, followed by a **3-second countdown**. A **0.4 s grace period** absorbs momentary detection blips, so a single noisy frame does not reset the countdown.

**Side-view handling.** In a side view, the limbs farther from the camera are naturally hidden behind the body. For the running protocol, the full-body, occlusion and tracking checks therefore use only the near-side chain (shoulder, hip, knee, ankle, heel and foot). Analysis uses the same chain.

### 3.4 Repetition detection and measurement

A protocol-specific state machine segments the recording into repetitions, landings or foot strikes as they happen, and drives live cues such as repetition counts and form reminders: knee alignment and softer landings, a steady trunk in squats, level hips in single-leg squats and quicker steps when running cadence stays low ([ANALYSIS_SPEC §12.1](docs/ANALYSIS_SPEC.md#121-live-form-cues); development thresholds, checked on synthetic data only).

- **Per-repetition metrics:** knee-in angle, knee flexion, knee-to-ankle separation ratio, squat depth, trunk lean, lateral weight shift, time to stabilise after landing, pelvic drop, cadence, overstride and vertical oscillation.
- **Derived metrics:** left/right asymmetry, movement consistency (across repetitions, landings, each leg or strides) and form drift across the set.
- **Aggregation:** each metric is the median across valid repetitions, which makes it robust to a single poor repetition.

The formulas, landmark definitions and validity rules are specified in [docs/ANALYSIS_SPEC.md](docs/ANALYSIS_SPEC.md).

### 3.5 Scoring

The score is a **development heuristic**, not a trained or validated model.

- Each metric is mapped to a concern value between 0 and 1 using documented development thresholds (`packages/core/data/thresholds.json`).
- A weighted average gives a 0–100 score, in three bands: **low** (below 35), **moderate** (35–64) and **elevated** (65 or above).
- Movement tags (for example, knee valgus on landing or limited depth) record which patterns contributed.
- The score is withheld, and a retake is requested, when tracking confidence is low or fewer than three metrics are available.
- It is shown everywhere with the label **"Development heuristic (not validated)"**.

A higher score means the measured movement differs more from the reference thresholds. It is not an injury probability.

### 3.6 Exercise planning

A deterministic rule set maps movement tags to exercises from a curated library of **19 exercises**. Each exercise has instructions, precautions, equipment, dosage and a difficulty level. All entries are marked `pending_clinical_review`.

### 3.7 Progress and Risk Passport

Each new assessment is compared with the user's own baseline, using a minimal detectable change for each metric, never a population norm. Consistency and form drift are compared too. The Risk Passport summarises assessment history in a printable format that can be saved as a PDF.

---

## 4. AI components

MoveGuard uses three AI services. Each has a separate, clearly defined role:

| Service | Role | Where it appears | Status |
|---|---|---|---|
| **Google Gemini** | Turns measured results into plain-language explanations and answers follow-up questions | Results page: *Explain my results* and *Ask the coach* | Live |
| **ElevenLabs** | Speaks to the user while they move, and reads explanations aloud | Camera assessment, routine player, *Listen* on results | Live |
| **Adaption** | Fine-tunes MoveGuard's own movement-quality model on real motion-capture data | Squat-form second opinion on the results page | Trained; serving not enabled |

```
Camera ──> MediaPipe (on device) ──> measurements (angles, landing, symmetry, cadence)
                                          │
   ElevenLabs cue pack guides the user <──┤
                                          ├──> Gemini: explanation and Q&A (server-verified)
                                          │       └──> ElevenLabs reads the explanation aloud
                                          └──> Adaption-trained model: repetition form check
```

### 4.1 Google Gemini: grounded movement coach

**Purpose.** Biomechanical measurements such as "knee-in angle 14°" mean little to most users. Gemini turns the measured results into a personalised, plain-language explanation and answers the user's follow-up questions. It is constrained so that it can only describe facts that MoveGuard actually measured.

**Model.** `gemini-3.5-flash-lite`, called from the server function `/api/coach` with structured JSON output.

**Data sent.** A minimal, anonymous summary of one assessment: assessment type and camera view, score, category and confidence, detected movement patterns (with side and severity), measured values, a pain flag and the exercise identifiers in the planned routine. *Ask* also sends the typed question and the recent conversation. No name, profile, user or record identifier, video, image, landmarks, movement replay or dates are sent. The request is made only when the user presses a coach button, and before the first request a notice shows what is sent and to whom.

**Request pipeline.**

1. **Input validation.** The request body is size-capped and validated field by field against a strict schema. Unknown fields, tags and exercises are rejected.
2. **Safety rules (before the model).** Questions about pain, injury, diagnosis or treatment get a fixed referral to a qualified professional without calling Gemini. These replies are labelled as MoveGuard safety rules, not as Gemini output. If pain was reported, the first next step is always a professional consultation.
3. **Constrained generation.** A system instruction limits Gemini to explaining the supplied facts in calm, plain language, with no diagnosis, no injury prediction and only exercises from the library. A response schema enforces the output structure: `summary`, per-pattern `observations` and `nextSteps` in *explain* mode, and a single `answer` in *ask* mode.
4. **Grounding verification (after the model).** Every response is checked before it is returned. A failed response is retried once with the list of problems. If it fails again, the app falls back to its own on-device template explanation, so the user never sees an unverified answer.

| Verification rule | A response is rejected if it… |
|---|---|
| Numeric grounding | contains a number that does not appear in the supplied measurements |
| Pattern grounding | mentions a movement pattern that was not detected |
| Exercise grounding | recommends an exercise outside the curated library |
| Treatment and dosage | gives treatment advice (for example ice, braces or supplements) or amounts and schedules of training (sets, repetitions, "twice a week") |
| Medical language | uses diagnostic or predictive wording |
| Content hygiene | contains links or exceeds the length limits |

5. **Signing.** The start of the verified summary (whole sentences, at most 300 characters once unit symbols are spelled out) is signed with an HMAC (SHA-256, valid for one hour) so that it can later be voiced by `/api/tts` (Section 4.2). Each *Ask* answer is signed together with its question, and earlier answers sent back as conversation history reach Gemini only with a valid signature.

**Attribution and protection.** Responses are labelled "Written by Gemini from your measurements" with the model name. The API key exists only as a server environment variable. Requests are rate-limited to 15 per minute per client and 150 per minute overall, Gemini calls are capped per day (`GEMINI_DAILY_REQUEST_CAP`, default 500 per function instance), and cross-site requests are refused.

**Source:** `apps/app/api/coach.ts`; `apps/app/api/_lib/{coach-handler,coach-input,coach-prompt,gemini,grounding,history,signing,speech,usage}.ts`; client in `apps/app/src/services/ai/`; UI in `apps/app/src/features/assessment/results/AiCoachPanel.tsx`.

### 4.2 ElevenLabs: voice coaching

**Purpose.** Users cannot read a screen while squatting, jumping or running. ElevenLabs voices make the assessment and the routine usable hands-free: they guide setup, count repetitions, give form cues and read the AI coach's explanation aloud.

The integration has two layers.

**Layer 1: pre-generated cue pack.**
- The build script `scripts/generate-voice-cues.mjs` synthesised every recorded line in the cue catalogue once: **59 cues** covering setup guidance, the countdown, repetition counts, form cues ("Keep your knees aligned", "Try a softer landing", "Keep your hips level", "Keep your chest up and your trunk steady", "Try slightly quicker, lighter steps"), rest timers, safety reminders and completion.
- The catalogue has one more cue, "Rest over. Start the next set." (`rest_over`), marked `"pack": false`: it is always spoken by the device voice, so adding it needed no new recordings. The generator skips such cues unless they are named with `--only`.
- There are **two voices**: Sarah (calm) and George (warm), selectable in Settings. Model: `eleven_flash_v2_5`.
- The cues ship as static MP3 files (`apps/app/public/voice/`) with a manifest. They play instantly, work offline once loaded, need no API key in the browser and use no credits at runtime.

**Audio coach.** A playback queue plays one utterance at a time and never overlaps them. Safety and high-priority cues take precedence over lower-priority ones, and frequent cues are throttled. If a file is unavailable, the device's built-in speech engine is used instead.

**Layer 2: live speech for dynamic text.** Gemini's explanations are different every time, so *Listen* calls the server function `/api/tts`, which requests audio from ElevenLabs and returns it to the browser.

**Abuse resistance.** `/api/tts` will only synthesise text that carries a valid, unexpired signature issued by `/api/coach` (valid for one hour), so the endpoint cannot be used as a general-purpose text-to-speech service. Only the start of an explanation summary is signed for speech; answers to questions are not spoken. Further controls:
- a voice allow-list;
- a 300-character limit, counted after unit symbols are spelled out (the text ElevenLabs bills), and a 4 KB request-body cap;
- rate limits of 3 requests per minute and 20 per day per client, and 60 per minute overall;
- a daily character budget (`ELEVENLABS_DAILY_CHAR_CAP`, default 2,000 characters per function instance), checked before ElevenLabs is called;
- a server-side audio cache keyed on voice, model and text, so a repeated request for the same text does not call ElevenLabs again, and concurrent requests for the same audio share one call.

**Credit management.** The service runs on a fixed quota. Pre-generating the cue pack once keeps runtime usage to short, signed explanation summaries within the daily budget. Coaching cues use no credits at runtime, and a cue that cannot be played from the pack is spoken by the device voice instead. When live speech is refused because a limit or the quota has been reached, *Listen* says so and the text stays on screen. "Voice by ElevenLabs" is credited wherever the voices are used.

**Source:** `scripts/generate-voice-cues.mjs`; `apps/app/public/voice/`; `apps/app/src/services/audio/`; `apps/app/api/tts.ts`; `apps/app/api/_lib/{tts-handler,signing,speech,usage}.ts`.

### 4.3 Adaption: movement-quality model

**Purpose.** To complement the rule-based heuristic with a model that learns what correct and faulty movement look like from real laboratory data. The model was trained with **Adaption AutoScientist**, Adaption's automated fine-tuning loop. It takes a user-supplied dataset, fine-tunes an open base model with LoRA adapters and evaluates the result against the base model with a win rate.

**Task formulation.** Adaption fine-tunes language models, so movement quality was framed as a structured-reading task. The model receives a text rendering of a repetition's biomechanical features and returns JSON:

```json
{ "exercise": "deep_squat", "form": "correct" }
```

Predicting the exercise as well as the form is a built-in sanity check. If the model does not recognise the movement as a squat, the app reports the result as uncertain.

**Dataset.** UI-PRMD (University of Idaho; public domain, Open Data Commons PDDL 1.0): 10 healthy adults performing 10 rehabilitation exercises, including the deep squat. Each exercise was performed correctly and deliberately incorrectly, and recorded with Vicon motion capture at 100 Hz. 1,979 of 1,980 repetitions were usable.

**Method.**

1. **Feature extraction.** 25 documented biomechanical features are computed per repetition with NumPy and SciPy: knee flexion range, hip and pelvis depth, trunk inclination, knee-to-ankle separation, left/right asymmetry, duration, velocity, smoothness and others.
2. **Camera-matched profiles.** Each repetition is rendered three times: with all features, with a front-camera subset and with a side-camera subset, matching what MoveGuard can measure from a phone.
3. **Participant-level split, fixed before any modelling.** Participants s01–s08 are used for training (1,579 repetitions). Participants s09–s10 are held out as the test set (400 repetitions) and were **never uploaded** to Adaption.
4. **Training data.** 4,737 real training rows (prompt: the feature text; completion: the JSON label). No synthetic data was used.
5. **Training.** Data was uploaded and runs were managed with the Adaption Python SDK (`ml/adaption/`). An explicit column mapping was added after the exported dataset showed that raw-mode upload had placed the fields in unexpected columns.

<!-- ADAPTION_RESULTS:START -->
**Training runs** (2026-12-15; full details in [§5.1 of the model report](docs/ml/ADAPTION_MODEL.md#51-run-state-at-hand-off)):

| Run | Recipe | Optimiser steps | Evaluation loss (Adaption holdout) | Win rate vs base model |
|---|---|---|---|---|
| `43235ec1` | AutoScientist default: 1 epoch, learning rate 1e-5 | 21 | 2.65 | 0.43 |
| **`8e691965`** (selected) | 3 epochs, learning rate 2e-4, batch size 8; base `Qwen/Qwen3.5-2B`, LoRA rank 16 | 63 | **0.143** | **0.89** |

The first run under-trained: 21 optimiser steps with a flat loss curve. The recipe for the second run was changed using training-side evidence only. Loss fell from 2.65 to 0.143, and the win rate rose from 0.43 to 0.89. The resulting LoRA adapter is about 44 MB.

**Reference baselines** (scikit-learn, same split, evaluated on held-out participants s09–s10):

| Task | Accuracy | n |
|---|---|---|
| Exercise classification | 91.8 % | 400 |
| Correct vs incorrect form, all exercises | 89.0 % | 400 |
| Correct vs incorrect form, deep squat | 95–97.5 % | 40 |

The deep-squat figure is optimistic because of the small sample. Leave-one-participant-out validation (about 65–77 %) is the realistic expectation for a new person. Source: `ml/adaption/reports/baselines.md`.
<!-- ADAPTION_RESULTS:END -->

**Application integration.**
- `POST /api/quality-model` accepts only validated numeric squat features: no video, landmarks or identifiers.
- The endpoint renders the features in exactly the same text format used in training. Shared fixture tests check this byte for byte.
- It calls the served model and returns the prediction.
- The results page shows the prediction as a squat-form second opinion labelled **"Experimental model trained with Adaption"**. It never changes the heuristic score.

**Current status.**
- The **win rate** is Adaption's training-side comparison against the base model. It is not a held-out test accuracy.
- Evaluation on the two held-out participants is **pending**.
- Adaption does not host trained models, so live inference needs a separate GPU server for the adapter, such as vLLM. Until one is configured, the endpoint returns `503 not_configured` and the application hides the model block instead of showing placeholder output.

**Source:** `ml/adaption/` (extraction, features, dataset builder, baselines, AutoScientist client, evaluation); `apps/app/api/quality-model.ts`; `apps/app/src/services/ai/adaption.ts`. Full report: [docs/ml/ADAPTION_MODEL.md](docs/ml/ADAPTION_MODEL.md).

---

## 5. Privacy, security and safety

### 5.1 Privacy

- **Camera video never leaves the device** and is never stored. Pose detection, quality checks, measurements, scoring, routines and progress all run in the browser; only landmarks and derived measurements are kept.
- In the hosted app (device-only mode), assessments, routines and the profile are stored only in the browser's IndexedDB. There is no account and no server copy. Settings has **Download my data** and **Delete all my data**.
- **The AI coach is the exception, and it is optional.** It runs only when the user presses a button on a results page, and before the first request a notice shows what is sent and to whom.
  - *Explain* and *Ask* send an anonymous summary of that one assessment to MoveGuard's server function, which forwards it to Google Gemini: assessment type and camera view, score, category and confidence, movement patterns and measured values, whether pain was reported, and the identifiers of the routine's exercises. *Ask* also sends the typed question and the recent conversation.
  - *Listen* sends the coach's text to ElevenLabs to generate speech.
  - Never sent: video, body landmarks, the movement replay, name or profile, dates or record identifiers.
  - MoveGuard's server functions do not store these requests. Google and ElevenLabs process them under their own terms.
- Voice commands use the browser's speech recognition. A press listens for one short window (up to about 6 seconds); there is no continuous recording. When the browser cannot recognise speech on the device, it may send the short recording to the browser maker's online speech service, and MoveGuard asks for a one-time opt-in first.
- No advertising or analytics cookies. Visits are counted with Vercel Web Analytics, which is cookieless; identifiers, campaign parameters and share tokens are removed from page addresses before they are sent. Campaign parameters from the landing site are recorded only when the visitor allowed attribution there.
- When the Terms or the Privacy Policy change, the app asks the user to accept the new version before continuing.

### 5.2 Security

- API keys exist only as server-side environment variables. They are never in client bundles or the repository.
- Every serverless function applies:
  - method checks;
  - content-type checks;
  - request-body size limits;
  - strict schema validation;
  - per-client and global rate limits, and daily caps on Gemini requests and ElevenLabs characters;
  - generic error messages that never echo input;
  - logging with no sensitive data.
- Rate limits and daily caps are counted in each function instance's memory: a cold start resets them, and instances running at the same time count separately.
- Live speech accepts only the server-signed explanation summary (HMAC-SHA-256, valid for one hour, compared in constant time). Earlier coach answers sent back as conversation history reach Gemini only with a valid server signature. The signing keys are derived from `COACH_SIGNING_SECRET` with scrypt and HKDF, one key per purpose.
- The keyword and safety checks on questions and model output run on normalised text, which folds common look-alike letters and removes invisible characters.
- A strict Content-Security-Policy and standard security headers are set (`frame-ancestors 'none'`, `object-src 'none'`, `base-uri 'self'`). `wasm-unsafe-eval` is allowed on the application only, as required by MediaPipe. The headers are generated from one policy file for Vercel, nginx and the local preview server, and unknown addresses return a real 404.
- The MediaPipe runtime and models are self-hosted, and the model downloads are checked against pinned SHA-256 hashes. The only other runtime script is Vercel Web Analytics, served from the site's own origin, so the Content-Security-Policy needs no external script sources.
- Cloud mode (not deployed): the Firestore rules deny every client read and write, so all data goes through the API, which verifies Firebase ID tokens with revocation checks. Sharing a Risk Passport and clinician access both need a verified email address.

A security review in December 2026 found no critical or high-severity issues. Its findings, fixes, residual risks and the remaining owner actions are documented in [docs/SECURITY.md](docs/SECURITY.md).

### 5.3 Safety

- Spoken and written "stop if you feel pain" reminders appear throughout the assessment and the routines.
- A pain report always leads to a recommendation to consult a qualified professional.
- Medical questions to the AI coach are declined by deterministic rules before any model is called.
- No diagnostic wording appears anywhere in the product, and the score is never presented as an injury probability.
- Risk categories are never conveyed by colour alone.

---

## 6. Technology stack

| Layer | Technologies |
|---|---|
| Front end | TypeScript 7, React 19, Vite 8, MediaPipe Tasks Vision 1.4, Three.js, React Three Fiber, drei, anime.js 5, idb, zod 4 |
| Serverless | Vercel Node.js functions (web-standard `Request`/`Response`) |
| AI services | Google Gemini API (`gemini-3.5-flash-lite`), ElevenLabs text-to-speech (`eleven_flash_v2_5`), Adaption AutoScientist (Qwen3.5-2B with LoRA) |
| Machine learning | Python 3.13, NumPy, SciPy, scikit-learn, Adaption Python SDK |
| Testing | Vitest 5, Testing Library, fake-indexeddb, pytest |
| Cloud mode (not deployed) | FastAPI, Firebase Authentication, Firestore, Docker, Cloud Run |

---

## 7. Repository structure

The repository is an npm-workspaces monorepo.

| Path | Contents |
|---|---|
| `apps/landing` | Landing site |
| `apps/app` | Web application; its serverless functions are in `apps/app/api` |
| `apps/annotate` | Internal annotation and research-collection tool (early scaffold) |
| `packages/core` | Domain logic and shared data (exercises, cues, thresholds) |
| `packages/ui` | Design system: tokens, fonts, components, charts |
| `ml/adaption` | Adaption training and evaluation pipeline |
| `ml/moveguard_ml` | General ML pipeline scaffold (registry, schema) |
| `services/api` | Cloud-mode FastAPI service |
| `firebase`, `infra` | Firestore rules and container/deployment configuration for cloud mode |
| `scripts` | Model download, voice-pack generation, deployment and screenshot tooling |
| `docs` | Architecture, specifications, ML report and dataset dossiers |

---

## 8. Local development

**Requirements:** Node.js 22 or newer and npm 11.

```bash
npm install
npm run fetch:models       # download the MediaPipe pose models into apps/app/public/models
cp .env.example .env       # optional; leave the Firebase/API values empty for device-only mode
npm run dev:landing        # http://localhost:5173
npm run dev:app            # http://localhost:5174
```

**Environment configuration.**

- **Root `.env`:** public build-time values only (`MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL`, `VITE_*`), documented in [.env.example](.env.example). It must not contain secrets.
- **Serverless functions (`apps/app/api`):** read server-side environment variables on Vercel:

  | Service | Variables |
  |---|---|
  | Gemini | `GEMINI_API_KEY`, `GEMINI_MODEL`, `GEMINI_DAILY_REQUEST_CAP` (default 500 requests a day per function instance; `0` turns the coach off) |
  | ElevenLabs | `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICES`, `ELEVENLABS_DAILY_CHAR_CAP` (default 2000 characters a day per function instance; `0` turns live speech off) |
  | Coach signatures | `COACH_SIGNING_SECRET`: 32 or more random characters, for example from `openssl rand -base64 32` (optional; otherwise a key is derived from the Gemini key) |
  | Adaption model | `ADAPTION_INFERENCE_URL`, `ADAPTION_MODEL_ID`, `ADAPTION_INFERENCE_KEY` |

  Limits and defaults are documented under [Hosted app functions](docs/API.md#hosted-app-functions-vercel) in docs/API.md. The Vite development server does not serve `/api`. Under `npm run dev:app` the coach buttons are unavailable and the application uses its on-device template explanations. The voice-cue pack still works because it is a set of static files.
- **`services/api/.env`:** cloud mode only; see `services/api/.env.example`.

**Quality checks.**

```bash
npm run typecheck          # core, ui, landing, app
npm test                   # Vitest suites
```

The ML pipeline has its own virtual environment and tests:

```bash
ml/adaption/.venv/Scripts/python -m pytest ml/adaption/tests -q
```

Setup and reproduction steps are in [§9 of the Adaption report](docs/ml/ADAPTION_MODEL.md#9-reproduce).

**Phones.** The app has been exercised in desktop Chrome with phone emulation and a fake camera fed by real recordings, not yet on real phones. [docs/TESTING-PHONES.md](docs/TESTING-PHONES.md) is the checklist for a real iPhone (Safari) and Android phone (Chrome): camera, voice cues, screen lock, interruptions, offline and touch.

---

## 9. Deployment

Both front ends are deployed to Vercel as separate projects:

| Project | URL | Contents |
|---|---|---|
| `moveguard` | https://moveguard-rho.vercel.app | Landing site (static) |
| `moveguard-app` | https://moveguard-app.vercel.app | Web application, serverless functions, self-hosted models and the voice pack |

`scripts/deploy-vercel.mjs` builds both applications in device-only mode with each other's production URLs. Only these Vercel builds include Vercel Web Analytics (`VITE_VERCEL_ANALYTICS=true`). The script:

- stages each site with a `vercel.json` generated from the shared header policy (`infra/render-vercel.mjs`): security headers, cache rules, and rewrites for the real client routes only, so an unknown address gets a real 404 status with the not-found page;
- with `--with-api`, syncs the server-side environment variables without printing their values;
- deploys to production and verifies that both URLs serve the new build.

Deploying never stages, commits or pushes anything to git. The procedure, options and exit codes are in [§13 of docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#13-vercel-live-device-only-deployment).

---

## 10. Implementation status

| Area | Status |
|---|---|
| Camera assessment (on-device pose, quality gate, repetition detection, features), 4 protocols | **Working.** Measurements come from a single 2D camera and are estimates. The screen stays on during setup, countdown and recording (Screen Wake Lock), a body-position guide shows how to stand, the camera screen shows when the microphone is listening and offers *Resume coaching* when voice coaching was interrupted, and large movement or a moving camera holds the countdown. A camera that stops sending frames pauses the assessment with the completed reps kept, and reloading during recording reopens that session. On touch screens every button, and every text link used as an action, has a tap area at least 44 px tall. |
| Front/back camera switching | **Working.** |
| Risk score | **Development heuristic, not validated.** Labelled as such everywhere; no accuracy is claimed. |
| Results page | **Working.** *Copy summary* copies a plain-text summary of the assessment (no names, identifiers or links). |
| Exercise library and planner | **Working.** 19 exercises, all `pending_clinical_review`. |
| Routine player with voice cues | **Working.** ElevenLabs cue pack (2 voices × 59 cues), with a device-voice fallback. Spoken cues can be switched off and the volume set from the player. When a rest between sets ends, the device voice says "Rest over. Start the next set." |
| Gemini AI coach (*Explain* / *Ask*) | **Working** in production, with server-side grounding verification, safety rules and a daily request cap. A notice shows what is sent, and to whom, before the first request. |
| ElevenLabs live speech (*Listen*) | **Working** in production, for the signed explanation summary only (at most 300 characters), with a daily character budget. |
| Progress, baseline comparison, Risk Passport (print/PDF) | **Working** in device-only mode. Routine adherence is counted by the device's local calendar day. |
| Offline use | **Working** in production builds (service worker). After one visit online, the app opens and changes pages without a connection; assessments work offline once one has been started online, because the camera model is then stored on the device. The AI coach and *Listen* need a connection. |
| Onboarding, privacy notice and consent | **Working.** Onboarding has three screens: a welcome with the list of assessments, an optional activity step (experience level and activities) and camera and privacy. The privacy statements in the app, on the landing site and in the privacy policy describe the optional AI coach. When the Terms or the Privacy Policy change, people accept the new version before continuing. |
| Security hardening (December 2026 review) | **Done** for the serverless functions, browser code, hosting and the cloud API; each fix has a regression test. Function rate limits and daily caps are per instance. Residual risks: [docs/SECURITY.md](docs/SECURITY.md). |
| Adaption movement-quality model | **Trained** (run `8e691965`: win rate 0.89, evaluation loss 0.143). Held-out evaluation pending; serving not enabled, so the block is hidden. |
| Trained risk model (ONNX contract, server loader) | **Planned.** The contract and loader exist; no model yet ([docs/MODEL.md](docs/MODEL.md)). |
| General ML pipeline (`ml/moveguard_ml`) | **Partially built.** Four dataset dossiers reviewed (UI-PRMD, KIMORE, BioCV, Stanford FAIR); UI-PRMD is in use. |
| Cloud accounts, passport sharing, clinician dashboard | **Built, not deployed.** Sign-up, sign-in and the API's account, storage, sharing and clinician endpoints exist and were hardened in the security review (the Firestore rules deny all client access, sharing and clinician access need a verified email address, and stored data and listings are bounded). The server's analysis, replay, baseline comparison, heuristic score, template explanations, routine planner and adherence are implemented in Python (NumPy/SciPy) and match the TypeScript implementation on every parity fixture. The Risk Passport page has a share screen: choose up to 10 assessments, which identifying details and whether the movement replay and pain answer are included (all off by default), confirm exactly what is shared, see the one-time link once, see when a link was opened, and revoke one or all. Verified clinicians get each shared assessment in detail, movement trends, review and override, and routine assignment from the vetted library. Tested with the in-memory store and mocked repositories; the Firestore emulator tests and a Cloud Run deployment have not been run, and going live needs a Firebase project ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md)). |
| Landing site | **Live.** The interactive assessment uses simulated demonstration data. |

---

## 11. Limitations and future work

**Limitations.**
- **Single-camera estimates.** Measurements from one 2D camera are approximations of 3D joint angles and are sensitive to camera placement.
- **Unvalidated score.** The heuristic thresholds are development defaults. They have not been validated against clinician ratings or injury outcomes.
- **Live cues.** The thresholds for the live form cues are development defaults, checked only on synthetic data and in a desktop browser.
- **Adaption model scope.**
  - The training cohort is small and healthy, and the incorrect movements were performed deliberately.
  - The model learned from laboratory motion capture, not phone video, so there is a domain gap between training and deployment.
  - Held-out evaluation is still pending.
- **Exercise library.** The library has not yet had clinical review.

**Future work.**
- Complete the held-out evaluation of the Adaption model and deploy the adapter on a GPU inference server.
- Close the lab-to-phone gap by collecting phone-camera recordings annotated by physiotherapists.
- Validate the scoring thresholds against clinician ratings, and train a dedicated risk model under the existing ONNX contract.
- Enable cloud mode for clinician dashboards and passport sharing.

---

## 12. Credits and licences

- **UI-PRMD dataset:** A. Vakanski, H.-p. Jun, D. Paul, R. Baker, "A Data Set of Human Body Movements for Physical Rehabilitation Exercises," *Data* 3(1):2, 2018, [doi:10.3390/data3010002](https://doi.org/10.3390/data3010002). Dataset on Zenodo: [doi:10.5281/zenodo.23104965](https://doi.org/10.5281/zenodo.23104965). Open Data Commons PDDL 1.0.
- **MediaPipe** Tasks Vision and the Pose Landmarker models: Google, Apache License 2.0.
- **Voices:** ElevenLabs (Sarah and George premade voices). "Voice by ElevenLabs" appears in the application wherever they are used.
- **Language model:** Google Gemini API.
- **Fine-tuning:** Adaption AutoScientist; base model Qwen/Qwen3.5-2B.
- **Fonts:** Newsreader, Atkinson Hyperlegible Next and Atkinson Hyperlegible Mono, SIL Open Font License 1.1, via Fontsource.

---

## 13. Further documentation

| Document | Contents |
|---|---|
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | System shape, data flow, runtime modes and security model |
| [docs/ANALYSIS_SPEC.md](docs/ANALYSIS_SPEC.md) | Quality gate, metric formulas, heuristic and explanation rules |
| [docs/API.md](docs/API.md) | Serverless and cloud API contracts |
| [docs/ml/ADAPTION_MODEL.md](docs/ml/ADAPTION_MODEL.md) | Adaption model report: data, features, training, evaluation, reproduction |
| [docs/ML_ARCHITECTURE.md](docs/ML_ARCHITECTURE.md), [docs/ML_STATUS.md](docs/ML_STATUS.md) | ML architecture and status ledger |
| [docs/MODEL.md](docs/MODEL.md) | Risk-model plan and ONNX contract |
| [docs/datasets/](docs/datasets/) | Dataset dossiers (UI-PRMD, KIMORE, BioCV, Stanford FAIR) |
| [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md) | Design tokens, typography, components and accessibility |
| [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md) | Build and deployment procedure |
| [docs/SECURITY.md](docs/SECURITY.md) | Security model, the December 2026 review (findings and fixes), residual risks and owner actions |
| [docs/TESTING-PHONES.md](docs/TESTING-PHONES.md) | Real-phone test checklist (iPhone Safari, Android Chrome) with expected results |
