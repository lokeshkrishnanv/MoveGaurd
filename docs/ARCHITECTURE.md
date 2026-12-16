# MoveGuard — Architecture

Status: living document. Scope source of truth: [docs/brief/MASTER_PROMPT.md](brief/MASTER_PROMPT.md).
Companion specs: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) · [API.md](API.md) · [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) · [reference/](reference/).

## 1. Product shape

| Destination | Package | Dev URL | Env var | Purpose |
|---|---|---|---|---|
| Landing website | `apps/landing` | http://localhost:5173 | `MOVEGUARD_LANDING_URL` | Cinematic product introduction. Never a substitute for the app. |
| Main application | `apps/app` | http://localhost:5174 | `MOVEGUARD_APP_URL` | The working product: auth, camera assessment, analysis, results, routines, coaching, progress, Risk Passport, clinician view. |
| API | `services/api` (FastAPI) | http://localhost:8000 | `VITE_API_BASE_URL` (consumed by the app) | Authenticated REST API: assessment processing, planner, passports, clinician endpoints, TTS proxy, data export/deletion. |

`MOVEGUARD_LANDING_URL` and `MOVEGUARD_APP_URL` are read at build time by **both** Vite configs (via `loadEnv`) and injected only as the two compile-time constants `__MG_LANDING_URL__` and `__MG_APP_URL__` (see `env.d.ts` in each app). No `MOVEGUARD_*` prefix is exposed wholesale, so secrets can never leak through that prefix.

## 2. Repository layout and ownership

```
MoveGaurd/                      (folder name kept as created; product name is MoveGuard)
├─ package.json                 npm workspaces root (apps/*, packages/*)
├─ tsconfig.base.json
├─ apps/
│  ├─ landing/                  Vite + React 19 + TS · R3F/Drei/Three · anime.js
│  │  └─ src/
│  │     ├─ main.tsx, App.tsx   shell, routes (/, /privacy, /terms, *)
│  │     ├─ config.ts           app URL builder, support contact, feature flags
│  │     ├─ hero/               pendulum physics, wipe, variations, hero scene
│  │     ├─ models/             procedural 3D models (knee joint, limbs, figures, passport)
│  │     ├─ transform/          scroll-driven phone → pipeline → product 3D experience
│  │     ├─ sections/           nav, why, capabilities, demo, how, privacy, cta, faq, footer
│  │     ├─ pages/              privacy, terms, 404
│  │     ├─ search/             site search index + dialog
│  │     └─ lib/                utm, consent, scroll helpers
│  └─ app/                      Vite + React 19 + TS · MediaPipe Tasks Vision · Firebase Auth
│     └─ src/
│        ├─ main.tsx, App.tsx   shell, router, providers
│        ├─ config.ts           runtime mode detection + typed env
│        ├─ services/           NON-UI logic only (no JSX)
│        │  ├─ auth/            AuthService interface, Firebase impl, local-device impl
│        │  ├─ api/             typed API client (fetch + ID token + zod validation)
│        │  ├─ data/            Repository interface, CloudRepository (API), LocalRepository (IndexedDB)
│        │  ├─ camera/          CameraController, frame analysis (lighting/motion), lifecycle
│        │  ├─ pose/            PoseEngine (MediaPipe PoseLandmarker), model loader with real progress
│        │  ├─ session/         SessionStore (IndexedDB checkpoints), recovery, outbox
│        │  ├─ risk/            RiskService (remote model → dev heuristic fallback)
│        │  └─ audio/           AudioCoach (queue/priority), TTS providers, VoiceCommands
│        ├─ features/           route-level UI, one folder per area
│        │  ├─ auth/ onboarding/ dashboard/ assessment/ exercises/ progress/ passport/ clinician/ settings/
│        └─ components/         app-specific shared UI (layout, skeleton overlay, measurement blocks)
├─ packages/
│  ├─ core/                     @moveguard/core — pure TypeScript, no DOM, no React
│  │  ├─ data/                  JSON shared with Python: exercises, cues, error tags, thresholds
│  │  ├─ fixtures/              landmark sequences + expected outputs (TS ⇄ Python parity)
│  │  └─ src/                   types, pose (landmarks, filters, tracking), quality, protocols,
│  │                            analysis (reps, features, baseline), risk (heuristic, tags,
│  │                            explanations), exercises (library, planner), rig (synthetic poses)
│  └─ ui/                       @moveguard/ui — design tokens, fonts, theme, shared React components,
│                               accessible SVG charts, 2D pose renderer, ThemeToggle
│  └─ core-py/                  moveguard_core — Python implementation of ANALYSIS_SPEC (NumPy/SciPy), shared by
│                               services/api and ml/; parity-tested against packages/core/fixtures
├─ apps/annotate/               physiotherapist annotation workflow + consented research collection (internal tool)
├─ ml/                          moveguard_ml — dataset acquisition, adapters, pose extraction, features, training,
│                               evaluation, ONNX export, model registry (see docs/ML_ARCHITECTURE.md)
├─ services/api/                FastAPI (Python 3.13) — see services/api/README.md
├─ firebase/                    firestore.rules, firestore.indexes.json, firebase.json, rules tests
├─ infra/                       Dockerfiles, nginx config (security headers/CSP), Cloud Run notes
├─ scripts/                     shoot.mjs (headless screenshots), copy-mediapipe.mjs, fetch-models.mjs
└─ docs/                        this file, specs, references, security, testing, deployment
```

Internal packages are consumed **as TypeScript source** (`"exports": {".": "./src/index.ts"}`); there is no build step for `packages/*`.

## 3. Runtime modes of the main app

The app decides its mode at startup from env (`apps/app/src/config.ts`):

| Mode | When | Identity | Data | Clinician features |
|---|---|---|---|---|
| `cloud` | Firebase web config **and** `VITE_API_BASE_URL` set | Firebase Authentication (email + password) | FastAPI → Firestore (Admin SDK). The client never writes Firestore directly. | Available to users whose custom claims mark them as verified clinicians. |
| `local` | Firebase or API not configured **and** `VITE_ENABLE_LOCAL_DEVICE_MODE !== "false"` | A local device profile (no password, no server), clearly labelled **"On this device only"** | IndexedDB on the device | Unavailable, with an honest explanation. |
| `unconfigured` | Neither of the above | none | none | A setup screen explains which env vars are missing. |

Local mode exists so the camera assessment, analysis, routines and progress can be used and tested without cloud credentials. It is never presented as an account and never claims server-side features.

## 4. Assessment data flow (the core pipeline)

```
CameraController ──frames──▶ PoseEngine (MediaPipe PoseLandmarker, VIDEO mode, on device)
      │                          │ 33 landmarks + 33 world landmarks per frame
      │ lighting/motion stats     ▼
      └──────────────▶ PoseSmoother (One Euro, visibility-gated) ─▶ TrackingMonitor (gaps, glitches, confidence)
                                     │
                                     ▼
                     QualityGate (core/quality) ──fail──▶ fix instructions (no assessment start)
                                     │ all required checks pass
                                     ▼
                     AssessmentRunner (protocol state machine + online rep detector + live cues)
                                     │ checkpoints → SessionStore (IndexedDB) every completed rep + every 2 s
                                     ▼
                     RecordedSession (keypoints only, never video)
                                     │
                     extractFeatures (core/analysis) ─▶ FeatureSet + TrackingSummary
                                     │
                     RiskService: cloud → POST /v1/assessments (server recomputes features with NumPy/SciPy,
                                  scores with the trained model if loaded, else dev heuristic flagged as such)
                                  local → scoreHeuristic (core/risk), flagged `heuristic-dev`
                                     │
                     Explanation (Gemini, grounded + validated, server side) or template explanation (core)
                                     │
                     Planner (vetted library + rules, core/exercises; mirrored in Python)
                                     │
                     Repository (cloud API | local IndexedDB) ─▶ Results, Progress, Passport, Clinician
```

Separation required by the brief (camera, pose, features, scoring, explanation, planning, audio, persistence, reporting) maps 1:1 to `services/camera`, `services/pose`, `core/analysis`, `services/risk` + `core/risk`, `core/risk/explanations` + API `explain/`, `core/exercises` + API `planner/`, `services/audio`, `services/data` + `services/session`, `features/passport`.

### Hand-off contract between capture and results

1. `LiveAssessment` (capture) writes a `RecordedSession` (core type) to `SessionStore` under its `clientSessionId`, sets status `processing`, then navigates to `/assess/session/:clientSessionId/processing`.
2. `Processing` (results) loads the session from `SessionStore`, runs features + risk via `RiskService`, persists via the Repository (idempotent on `clientSessionId`), marks the session `completed`, then navigates to `/results/:assessmentId`.
3. A session left in `recording`/`paused`/`interrupted` is offered for recovery on next launch (dashboard banner + `/assess/recover`).

## 5. Session states (brief Part 17)

`setup → ready → recording ⇄ paused → processing → completed`; side exits `interrupted` (camera lost, tab hidden, track ended, device change, low power suspension), `failed` (unrecoverable error), `abandoned` (user discarded or > 72 h old). Rules:

- Visibility hidden, `track.onended`, `track.onmute`, `devicechange` removing the active camera, or `pagehide` → immediate transition to `interrupted`, freeze recording, checkpoint.
- No frames are ever synthesised for the interrupted interval. Completed reps are preserved; the in-progress rep is discarded.
- Resume requires: camera re-acquired → pose model ready → quality gate passes again → user confirms.
- Sessions older than 72 h, or with protocol version changes, must restart (explained to the user).
- Submission is idempotent: `clientSessionId` is the idempotency key (server and local repository).
- Outbox: completed sessions processed offline are queued in IndexedDB and submitted when online (cloud mode).

## 6. Configuration and secrets

- All secrets live server-side only (`services/api/.env`, Cloud Run secrets). The browser bundles only public config.
- Browser env (Vite): `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_API_BASE_URL`, `VITE_ENABLE_LOCAL_DEVICE_MODE`, `VITE_SUPPORT_EMAIL` (optional; floating contact and footer contact render only when set).
- Shared build-time: `MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL`.
- Server env: see `services/api/.env.example` (Firebase project, allowed origins, Gemini key/model, ElevenLabs key/voices, risk model path, rate limits).
- `.env*` files are git-ignored; `.env.example` files document every variable.

## 7. Cross-destination behaviour

- **Theme**: each origin persists `mg-theme` in localStorage; `public/theme-init.js` (external, CSP-friendly, blocking, tiny) applies `data-theme` before first paint. Landing → app links append `?theme=<light|dark>`; the app adopts it and strips the parameter.
- **Attribution (UTM)**: captured on the landing page only after the visitor allows "attribution" in cookie preferences; stored in `sessionStorage`; forwarded as query parameters on app links; the app stores it in `sessionStorage` and includes it once in the sign-up profile. Campaign parameters never reach the page-view statistics (below).
- **Consent**: the landing page stores only essential preferences locally unless attribution is allowed. No advertising or analytics cookies exist.
- **Page-view statistics**: Vercel Web Analytics (`@vercel/analytics`, cookieless), mounted in each site's `main.tsx`. Its `beforeSend` reduces every address to origin and path (`apps/landing/src/lib/analytics.ts`); the app also replaces assessment, session and grant IDs with `[id]` (`apps/app/src/services/analytics`). The script is served from the site's own origin (`/_vercel/insights/`), so the CSP is unchanged.

## 8. Security model (summary; details in docs/SECURITY.md)

- Firebase ID tokens verified server-side on every authenticated request (`check_revoked=True`); roles from custom claims set only by an admin script after manual clinician verification.
- The client never writes Firestore; rules deny all client writes and allow owner reads only (defence in depth). Clinician reads are mediated by the API after grant checks.
- Strict pydantic validation with explicit bounds; body size limits; per-user and per-IP rate limits; safe error envelopes; no stack traces or tokens in logs.
- TTS proxy synthesises only catalogued cue IDs with allow-listed voices (prevents key abuse).
- Gemini output is structured JSON, validated against the provided tags/measurements, filtered for diagnostic language, and replaced by template explanations on any failure.
- CSP + security headers via nginx (static apps) and middleware (API). `wasm-unsafe-eval` is allowed only on the app for MediaPipe.

## 9. Engineering conventions

- TypeScript strict; no `any` in exported APIs. Business logic in `packages/core` or `apps/app/src/services` (no JSX there). Components stay presentational where practical.
- No fabricated data in production paths. Demo data exists only on the landing product demo and is labelled on screen as demonstration data.
- Every async operation has explicit idle/loading/success/error states. No fake progress percentages; progress shown only when measurable (bytes loaded, reps completed).
- Accessibility: semantic HTML first, visible focus, `prefers-reduced-motion` honoured everywhere, risk never colour-only.
- Tests: `vitest` for TS (`npm test`), `pytest` for the API. Parity fixtures in `packages/core/fixtures` are consumed by both.

## 10. Rules for implementation agents (multi-agent build)

1. **Only edit files inside your assigned ownership paths.** If you need a change elsewhere, describe it in your final report instead of making it.
2. **Never run `npm install`, `npm ci`, `npm uninstall` or edit any `package.json` dependency lists.** All dependencies are pre-installed. If something essential is missing, report it.
3. Do not start long-running dev servers on the default ports 5173/5174/8000. For visual checks build to a private folder and preview on your assigned port:
   `npx vite build --outDir .agent-builds/<agent> && npx vite preview --outDir .agent-builds/<agent> --port <port> --strictPort` (run from the app folder, background), with env `MG_VITE_CACHE_DIR=node_modules/.vite-<agent>`.
   Stop any process you start before finishing.
4. Screenshots: `node scripts/shoot.mjs --url <url> --out <png> [--width 1440 --height 900 --wait 1500 --scroll 0 --theme dark --reduced-motion --click "<selector>"]`. It prints console errors and page errors. Read the PNG to review it visually. Put screenshots under `.agent-builds/<agent>/shots/`.
5. Verify before reporting: `npx tsc -p <your package tsconfig> --noEmit` and the relevant `vitest` suites must pass for code you own.
6. Read the relevant docs/reference notes before using anime.js v5, R3F/Drei, MediaPipe or Firebase APIs. Do not guess APIs: check the type definitions in `node_modules` when unsure.
7. Never invent statistics, testimonials, certifications, contact details, social accounts, credentials or model accuracy.
8. Final report: list files created/changed, what was verified (commands + results), what remains incomplete or untested, and any cross-module requests.
