# MoveGuard — Architecture

Status: living document. Scope source of truth: [docs/brief/MASTER_PROMPT.md](brief/MASTER_PROMPT.md).
Companion specs: [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) · [API.md](API.md) · [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md) · [reference/](reference/).

## 1. Product shape

| Destination | Package | Dev URL | Env var | Purpose |
|---|---|---|---|---|
| Landing website | `apps/landing` | http://localhost:5173 | `MOVEGUARD_LANDING_URL` | Cinematic product introduction. Never a substitute for the app. |
| Main application | `apps/app` | http://localhost:5174 | `MOVEGUARD_APP_URL` | The working product: auth, camera assessment, analysis, results, routines, coaching, progress, Risk Passport, clinician view. |
| API | `services/api` (FastAPI) | http://localhost:8000 | `VITE_API_BASE_URL` (consumed by the app) | Authenticated REST API: assessment processing, planner, passports, clinician endpoints, TTS proxy, data export/deletion. |

`MOVEGUARD_LANDING_URL` and `MOVEGUARD_APP_URL` are read at build time by **both** Vite configs (via `loadEnv`) and injected only as the two compile-time constants `__MG_LANDING_URL__` and `__MG_APP_URL__` (see `env.d.ts` in each app). No `MOVEGUARD_*` prefix is exposed wholesale, so secrets can never leak through that prefix. The same two values build the absolute URLs in the head tags written into the HTML at build time (on the landing site the canonical, Open Graph and Twitter card tags of `index.html`, `privacy.html`, `terms.html` and `404.html`; in the app `og:url`, `og:image` and `twitter:image`). Without them the builds fall back to `http://localhost:5173` and `http://localhost:5174`, so set both for every deployment build.

## 2. Repository layout and ownership

```
MoveGaurd/                      (folder name kept as created; product name is MoveGuard)
├─ package.json                 npm workspaces root (apps/*, packages/*)
├─ tsconfig.base.json
├─ apps/
│  ├─ landing/                  Vite + React 19 + TS · R3F/Drei/Three · anime.js
│  │  └─ src/
│  │     ├─ main.tsx, Root.tsx, App.tsx   shell, error boundary, analytics, routes (/, /privacy, /terms, *)
│  │     ├─ config.ts           app URL builder, support contact, feature flags
│  │     ├─ prerender/          build-time static pages: header, hero, legal pages and 404 rendered with
│  │     │                      renderToStaticMarkup into each HTML file's #root, so text paints before the
│  │     │                      JavaScript runs; createRoot replaces them in its first commit (handover.ts keeps
│  │     │                      focus and the hero's position). parity.test.tsx and geometry.test.ts fail when Nav,
│  │     │                      Footer, HeroContent, the legal pages or hero.css change without the static copy
│  │     ├─ hero/               pendulum physics, wipe, variations, hero scene; pointer and touch input through the
│  │     │                      anime.js Draggable (drag.ts): only presses on the projected object grab it, and the
│  │     │                      pendulum alone moves the object (a release keeps the pendulum's momentum)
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
│        │  ├─ audio/           AudioCoach (queue/priority), TTS providers, VoiceCommands
│        │  └─ offline/         service worker registration, update hand-over, offline status
│        ├─ sw/                 service worker source (built to /sw.js with the precache manifest)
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
│                               (The Python implementation of ANALYSIS_SPEC lives in services/api/app/analysis,
│                               risk/heuristic.py, explain/templates.py and planner/; it is parity-tested against
│                               packages/core/fixtures and TypeScript-generated data in services/api/tests/data.)
├─ apps/annotate/               physiotherapist annotation workflow + consented research collection (internal tool)
├─ ml/                          moveguard_ml — dataset acquisition, adapters, pose extraction, features, training,
│                               evaluation, ONNX export, model registry (see docs/ML_ARCHITECTURE.md)
├─ services/api/                FastAPI (Python 3.13) — see services/api/README.md
├─ firebase/                    firestore.rules, firestore.indexes.json, firebase.json, rules tests
├─ infra/                       Dockerfiles, header policy (security headers/CSP, client routes) and the nginx and
│                               Vercel config generated from it, Cloud Run scripts
├─ scripts/                     shoot.mjs (headless screenshots), copy-mediapipe.mjs, fetch-models.mjs
└─ docs/                        this file, specs, references, security, testing, deployment
```

Internal packages are consumed **as TypeScript source** (`"exports": {".": "./src/index.ts"}`); there is no build step for `packages/*`.

## 3. Runtime modes of the main app

The app decides its mode at startup from env (`apps/app/src/config.ts`):

| Mode | When | Identity | Data | Clinician features |
|---|---|---|---|---|
| `cloud` | Firebase web config **and** `VITE_API_BASE_URL` set | Firebase Authentication (email + password) | FastAPI → Firestore (Admin SDK). The client never reads or writes Firestore directly. | Available to users whose custom claims mark them as verified clinicians. |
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
                                     │ checkpoints → SessionStore (IndexedDB): every completed rep (running: at most every 5 s)
                                     │ and every status change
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

`setup → ready → recording ⇄ paused → processing → completed`; side exits `interrupted` (camera lost, tab hidden, track ended, device change, low power suspension), `failed` (analysis or storing failed; can be retried), `abandoned` (user discarded or > 72 h old). Rules:

- Visibility hidden, `track.onended`, `track.onmute`, `devicechange` removing the active camera, or `pagehide` → immediate transition to `interrupted`, freeze recording, checkpoint. A camera that stops delivering frames without any event is caught by a watchdog: about 3 s without a new video frame during the countdown or recording, with the page visible, counts as `camera_ended` (never while paused, hidden or loading the model; a late timer caused by a busy page is not counted as a stall).
- **Reload.** From the first stored checkpoint, the capture address carries `?resume=<clientSessionId>` (written with `history.replaceState`, keeping `history.state`), so a reload opens the resume flow for that session; discarding the session removes the parameter, and a finished session's address offers no resume.
- No frames are ever synthesised for the interrupted interval. Completed reps are preserved; the in-progress rep is discarded.
- Resume requires: camera re-acquired → pose model ready → quality gate passes again → user confirms. Running is recorded as one continuous take, so resuming a run restarts the take (the pain answer is kept) instead of stitching two runs together.
- Sessions older than 72 h, or with protocol version changes, must restart (explained to the user).
- **Checkpoint rate.** Rep-based protocols write a checkpoint after every completed rep. Running counts every foot strike as a rep (about three a second), so it writes at most one checkpoint every 5 s. Pauses, interruptions, leaving and finishing always write at once.
- **Stale pages and other tabs.** Each capture page has its own writer ID. Every checkpoint write re-reads the stored record in the same IndexedDB transaction and is refused (`SessionConflictError`) when the stored session is already processing, completed, failed or abandoned, belongs to another account, or was taken over by another tab. The page also checks the stored status and the 72-hour age before writing, before resuming, and when it becomes visible again or returns from the back/forward cache. A refused or stale session moves the capture screen to a `blocked` phase that explains why (finished, failed, discarded, expired, protocol changed, open in another tab, another account, no longer stored).
- **Failures.** A recording becomes `failed` when on-device analysis throws, when the repository rejects it as invalid (`400`/`422`), or after 3 failed attempts to store it. The recovery list (`/assess/recover`) offers *Try analysis again*, *Start fresh* and *Discard*.
- **Retention.** Completed, discarded and expired session records keep no pose frames. (A completed assessment's movement replay is part of the assessment record in the Repository.)
- **Accounts on a shared browser (cloud mode).** Every unfinished session and outbox entry records the account that created it (`ownerUid`). Only the signed-in account's own are listed, resumed or submitted, and none while nobody is signed in. Signing in deletes the sessions and outbox entries of other accounts and those stored without an owner; an explicit sign-out deletes all of them. Device-only mode has one profile per browser, so every session is visible.
- **Screen Wake Lock.** The capture screen asks the browser to keep the screen on while the camera starts, during setup and the checks, the countdown and recording, and during an automatic tracking-lost pause. A user pause, an interruption, an error or finishing releases it. When the browser cannot keep the screen on, the screen asks the person to turn off auto-lock. A refused request is not repeated on every phase change; it is tried once more when the page becomes visible again.
- **Persistent storage.** In device-only mode, onboarding asks the browser once to keep MoveGuard's data (`navigator.storage.persist()`), so Safari's 7-day eviction of unused site data is less likely; Settings > Data shows the current answer.
- **Slow devices.** The quality gate's grace period is the larger of 400 ms and 1.5 times the recent update interval, so one late frame on a slow phone does not cancel the countdown. Below about 2 frames per second the gate never opens (the live window holds too few frames for the checks), which is intended: measurements at that rate are not reliable, and the screen reports that tracking is running slowly.
- Submission is idempotent: `clientSessionId` is the idempotency key (server and local repository).
- Outbox (cloud mode): a recording that cannot be submitted while offline stays in the session store with status `processing`, and its ID is queued in `localStorage` (`mg-outbox`) until the device is back online.

## 6. Configuration and secrets

- All secrets live server-side only (`services/api/.env`, Cloud Run secrets, and the Vercel environment of the hosted app's functions). The browser bundles only public config.
- Browser env (Vite): `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID`, `VITE_API_BASE_URL`, `VITE_ENABLE_LOCAL_DEVICE_MODE`, `VITE_SUPPORT_EMAIL` (optional; floating contact and footer contact render only when set), `VITE_VERCEL_ANALYTICS` (`true` only in builds deployed to Vercel; see §7).
- Shared build-time: `MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL`.
- Server env: see `services/api/.env.example` (Firebase project, allowed origins, Gemini key/model, ElevenLabs key/voices, risk model path, rate limits). Hosted app functions (`apps/app/api`, Vercel): see [API.md, "Hosted app functions"](API.md#hosted-app-functions-vercel).
- `.env*` files are git-ignored; `.env.example` files document every variable.

## 7. Cross-destination behaviour

- **Theme**: each origin persists `mg-theme` in localStorage; `public/theme-init.js` (external, CSP-friendly, blocking, tiny) applies `data-theme` before first paint. Landing → app links append `?theme=<light|dark>`; the app adopts it and strips the parameter.
- **Attribution (UTM)**: captured on the landing page only after the visitor allows "attribution" in cookie preferences, and removed when that consent is withdrawn; stored in `sessionStorage`. `appLink()` (`apps/landing/src/config.ts`) forwards the stored `utm_*` parameters together with the marker `mg_attr=1`, and only while consent holds: app links are rebuilt when they are clicked, so consent is checked again at that moment. The app records `utm_*` only when `mg_attr=1` is present (validated, kept in `sessionStorage` for that tab) and removes both from the address bar either way. A cloud account writes them once into its profile at the end of onboarding; device profiles never store campaign parameters. Campaign parameters never reach the page-view statistics (below).
- **Consent**: the landing page stores only essential preferences locally unless attribution is allowed. No advertising or analytics cookies exist.
- **Terms and Privacy Policy versions**: the app's `TERMS_VERSION` and `PRIVACY_VERSION` (`apps/app/src/config.ts`) equal the dates of the landing site's legal pages (`LEGAL_UPDATED` in `apps/landing/src/config.ts`). When either changes, an onboarded profile that accepted an older version is sent to `/consent` (both modes) and accepts the new version before it continues; Settings stays reachable so the person can download or delete their data instead.
- **AI coach notice**: nothing goes to the AI services until the person presses a coach button on a results page (*Explain*, *Ask*, *Listen* or the squat-model check). Before the first request a notice says what is sent and to whom. *Continue* is stored in `localStorage` under `mg-ai-coach-ack` together with the Privacy Policy version, so a new policy version shows the notice again. Settings can forget the choice, and "Delete all my data" removes it.
- **Risk Passport links (cloud mode)**: the token travels in the URL fragment (`/shared#<token>`). At start-up, before the router or any route guard reads the URL, `main.tsx` moves it into memory and clears the fragment. Return paths remembered by route guards keep only path and query, never a fragment. The claim page takes the token from memory once and claims only after the clinician confirms; the token is never stored or logged, and an unused one is forgotten after 30 minutes.
- **Offline use (app)**: a hand-written service worker (`apps/app/src/sw/`, built by a Vite plugin to an unhashed `/sw.js` with the build's precache list injected) is registered by `services/offline` only in production builds, in secure contexts, after load. It precaches the shell, every hashed `/assets/` file, `theme-init.js`, icons and the manifest (cache `mg-sw-shell-<build>`); page loads go to the network first and fall back to the cached shell offline; `/assets/` is cache-first; `/mediapipe/` and `/voice/` are cached on first use (`mg-sw-files-<content hash>`; the voice manifest is network-first). The pose models keep their own cache (`mg-pose-models-v1`, `services/pose`), which the worker leaves alone. `/api/`, `/_vercel/`, non-GET, cross-origin and Range requests are never handled, and only complete 200 responses are stored. There is no automatic `skipWaiting`: a waiting worker takes over only when a page of its own build asks and is the only MoveGuard window, otherwise when all tabs close, so files never change under a running page. Activation deletes only the worker's own old caches.
- **Page-view statistics**: Vercel Web Analytics (`@vercel/analytics`, cookieless), mounted in the app's `main.tsx` and the landing site's `Root.tsx` only when the build sets `VITE_VERCEL_ANALYTICS=true`. `scripts/deploy-vercel.mjs` sets it, because only Vercel serves the script; nginx images and local previews leave it out. Its `beforeSend` reduces every address to origin and path (`apps/landing/src/lib/analytics.ts`); the app also replaces assessment, session and grant IDs with `[id]` (`apps/app/src/services/analytics`). The script is served from the site's own origin (`/_vercel/insights/`), so the CSP is unchanged.

## 8. Security model (summary; details in docs/SECURITY.md)

The December 2026 review, its fixes, residual risks and owner actions are in [SECURITY.md](SECURITY.md).

Cloud API (`services/api`, not deployed):

- Firebase ID tokens verified server-side on every authenticated request (`check_revoked=True`), before any IP-based check; roles from custom claims set only by an operator script after manual clinician verification. The clinician role counts only with a verified email address (`email_verified`).
- All data access goes through the API, not just clinician reads: `firebase/firestore.rules` denies every client read and write, and the deploy scripts refuse to deploy the API unless the live rules match that file. The API's Admin SDK performs every read and write after its own checks (ownership, grant binding and scope, response projections).
- Strict pydantic validation with explicit bounds; body size limits; per-user and per-IP rate limits (kept per instance); safe error envelopes; no stack traces or tokens in logs. Every listing has a limit or a cursor, and shares, clinician notes, reviews and assigned routines have caps.
- Creating a Risk Passport share needs a verified email address and a sign-in less than 10 minutes old; the owner can revoke every share at once.
- The API's runtime identity can only read and delete Firebase Auth users (custom role `moveguardApiAuthUsers`), so it cannot grant clinician claims.
- TTS proxy synthesises only catalogued cue IDs with allow-listed voices (prevents key abuse).

Hosted app functions (`apps/app/api`, live on Vercel):

- Provider keys exist only in the Vercel environment. The Adaption model's inference endpoint receives only `ADAPTION_INFERENCE_KEY`; the Adaption platform key is never used.
- Per-client and shared rate limits and daily budgets (`GEMINI_DAILY_REQUEST_CAP`, `ELEVENLABS_DAILY_CHAR_CAP`) are kept in each function instance's memory: a cold start resets them, and instances running at the same time count separately. Provider-side limits are the second line of defence: a credit limit on the ElevenLabs key, and a Gemini quota with a budget alert.
- `/api/tts` speaks only the explanation summary that `/api/coach` signed: at most 300 characters after unit symbols are spelled out, with a signature valid for one hour. Every *Ask* answer is signed together with its question (`coachSig`), and a coach turn sent back as history reaches Gemini only with a valid signature.
- `COACH_SIGNING_SECRET` is stretched with scrypt once per instance and split into one key per purpose with HKDF. Use 32 or more random characters (`openssl rand -base64 32`), and replace a hand-chosen value; changing it invalidates outstanding signatures (speech within an hour, history within a day).
- Gemini output is structured JSON, validated against the provided tags/measurements and the exercise library, filtered for diagnostic, treatment and dosage language (after Unicode normalisation), and replaced by template explanations on any failure.

Both:

- CSP + security headers generated from `infra/security-headers.json` for Vercel, nginx (static apps) and `scripts/serve-static.mjs`, and set by middleware in the API. `wasm-unsafe-eval` is allowed only on the app for MediaPipe.

## 9. Engineering conventions

- TypeScript strict; no `any` in exported APIs. Business logic in `packages/core` or `apps/app/src/services` (no JSX there). Components stay presentational where practical.
- No fabricated data in production paths. Demo data exists only on the landing product demo and is labelled on screen as demonstration data.
- Every async operation has explicit idle/loading/success/error states. No fake progress percentages; progress shown only when measurable (bytes loaded, reps completed).
- Accessibility: semantic HTML first, visible focus, `prefers-reduced-motion` honoured everywhere, risk never colour-only.
- Tests: `vitest` for TS (`npm test`), `pytest` for the API. Parity fixtures in `packages/core/fixtures` are consumed by both.
- Routes: a new route in either `App.tsx` needs a matching entry in `CLIENT_ROUTES` in `infra/headers.mjs` (`infra/security-headers.test.ts` enforces it); otherwise a direct visit or reload gets status 404. Then regenerate the derived configuration with `node infra/render-nginx.mjs` and `node infra/render-vercel.mjs`. `apps/app/vercel.json` is generated, never edited by hand, and the deploy refuses an outdated copy ([DEPLOYMENT.md §7](DEPLOYMENT.md#7-security-headers-and-content-security-policy)).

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
