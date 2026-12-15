# MoveGuard

MoveGuard is a camera-based movement screening and injury-prevention platform. It uses a phone or computer camera to look at jumping and landing, squatting and running. It explains what it measured in plain language and suggests corrective exercises from a curated library. The loop is: scan, analyse, understand, correct, coach, re-test, track.

> **Screening, not diagnosis.** MoveGuard is a movement-awareness tool. It does not diagnose injuries or medical conditions, and its scores are not injury probabilities. Anyone with pain or an injury should see a qualified professional.

Pose estimation runs in the browser, so camera video stays on the device. In cloud mode only keypoints and derived measurements are sent to the API.

## Repository map

| Path | What it is |
|---|---|
| `apps/landing` | Landing website (Vite, React 19, Three.js / React Three Fiber, anime.js). Dev server on port 5173. |
| `apps/app` | The main application: sign-in, camera assessment, results, routines, progress, Risk Passport, clinician view (Vite, React 19, MediaPipe Tasks Vision, Firebase Auth). Dev server on port 5174. |
| `packages/core` | `@moveguard/core`: pure TypeScript domain logic (landmarks, quality gate, analysis, development risk heuristic, exercise planner, synthetic rig) and shared JSON data. |
| `packages/ui` | `@moveguard/ui`: design tokens, fonts, theme and accessible React components and charts. |
| `services/api` | FastAPI service: assessment processing, planner, passports, clinician endpoints, TTS proxy, data export and deletion. |
| `firebase` | Firestore security rules, indexes, Firebase CLI config and rules tests. |
| `infra` | Dockerfiles, generated nginx configs, security headers, Cloud Run deployment scripts. |
| `scripts` | Model download, MediaPipe asset copy, headless screenshots, static server for production builds. |
| `docs` | Architecture, specifications, deployment guide and reference notes. |

Internal packages are consumed as TypeScript source; there is no build step for `packages/*`.

## Prerequisites

- Node.js 22 or newer (developed with Node 26) and npm 11.
- Python 3.13 for the API.
- A current browser with WebAssembly and camera access.
- Optional: a Firebase project (cloud mode), the gcloud CLI (deployment), Java and firebase-tools (Firestore rules tests).

## Quick start

```bash
npm install                # all workspaces
npm run fetch:models       # MediaPipe pose models into apps/app/public/models (needs internet)
cp .env.example .env       # optional; leave the Firebase/API values empty for device-only mode
npm run dev:landing        # http://localhost:5173
npm run dev:app            # http://localhost:5174
```

API, in a second terminal:

```bash
cd services/api
python -m venv .venv
# Windows:      .venv/Scripts/python -m pip install -r requirements.txt -r requirements-dev.txt
# macOS/Linux:  .venv/bin/python -m pip install -r requirements.txt -r requirements-dev.txt
cp .env.example .env       # then fill in what you need
.venv/Scripts/python -m uvicorn app.main:app --reload --port 8000    # .venv/bin/python on macOS/Linux
```

## Runtime modes

The app chooses its mode at startup from its build configuration (`apps/app/src/config.ts`):

| Mode | When | Identity | Data |
|---|---|---|---|
| `cloud` | Firebase web config **and** `VITE_API_BASE_URL` are set | Firebase Authentication (email and password) | FastAPI, which writes Firestore. The browser never writes Firestore. Clinician features for verified clinicians. |
| `local` | Cloud config incomplete and `VITE_ENABLE_LOCAL_DEVICE_MODE` is not `false` | A device profile, labelled **"On this device only"** (no password, no server) | IndexedDB in the browser. No clinician or sharing features. |
| `unconfigured` | Neither of the above | None | A setup screen lists the missing variables. |

## Configuration

- `.env` at the repository root is read by both Vite apps (`MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL` and `VITE_*`). Every variable is documented in [`.env.example`](.env.example). Browser values are public by nature; never put secrets in them.
- `services/api/.env` holds the API settings and secrets; `services/api/.env.example` documents them.
- `.env` files are git-ignored. The full build-time and runtime matrix, including which values are secrets, is in [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#2-configuration-matrix).

## Scripts

| Command | What it does |
|---|---|
| `npm run dev:landing`, `npm run dev:app` | Vite dev servers (5173, 5174) |
| `npm run build`, `npm run build:landing`, `npm run build:app` | Production builds into `apps/*/dist` |
| `npm run typecheck` | TypeScript checks for core, ui, landing and app |
| `npm test` | Vitest suites for core, ui, landing and app |
| `npm run fetch:models` | Download the MediaPipe pose models |
| `npm run shoot -- --url <url> --out <png>` | Headless screenshot and console audit ([`scripts/shoot.mjs`](scripts/shoot.mjs)) |
| `node scripts/serve-static.mjs --app landing\|app --dir <dist> [--port 4190] [--api-origin <origin>]` | Serve a production build with the production security headers and SPA fallback |
| `node infra/render-nginx.mjs [--check]` | Regenerate (or verify) the nginx templates from `infra/security-headers.json` |

## Testing

```bash
npm run typecheck
npm test
npx tsc -p infra --noEmit && npx vitest run --config infra/vitest.config.ts       # headers, nginx templates, static server
npx tsc -p firebase --noEmit && npx vitest run --config firebase/vitest.config.ts # Firestore rules and indexes
cd services/api && .venv/Scripts/python -m pytest -q                              # API (.venv/bin/python on macOS/Linux)
```

The Firestore rules suite has two parts. The static checks (no client writes, conditional rules only, index shape) run anywhere. The emulator tests in `firebase/tests/rules.test.ts` evaluate the rules for owners, other users, unauthenticated clients and clinicians (bound, active, expired, revoked, unverified). They need the Firestore emulator, which needs Java and firebase-tools:

```bash
npx firebase-tools emulators:exec --config firebase/firebase.json --only firestore \
  --project demo-moveguard "npx vitest run --config firebase/vitest.config.ts"
```

Without an emulator these tests are reported as skipped. **They have been written but not executed in the development environment, which has no Java.** Set `MG_REQUIRE_FIRESTORE_EMULATOR=1` in CI so that a missing emulator fails the run.

To check a production build under the real Content-Security-Policy:

```bash
npm run build:landing
node scripts/serve-static.mjs --app landing --dir apps/landing/dist --port 4190
```

## What is real, and what is development or demo

- **Risk scores** come from a transparent **development heuristic**, labelled "Development heuristic (not validated)" wherever it appears. No trained risk model exists yet, and nothing claims model accuracy. Plan and integration contract: [docs/MODEL.md](docs/MODEL.md).
- **Exercise library**: curated, but **pending clinical review** (`reviewStatus: "pending_clinical_review"` from `GET /v1/exercises`).
- **Explanations and voice**: Gemini explanations and ElevenLabs voice are used only when their keys are configured on the server. Otherwise the API uses template explanations and reports TTS as not configured.
- **Measurements** come from a single camera. They are estimates whose quality depends on camera angle, lighting, clothing and occlusion. The app asks for a retake when tracking confidence is too low.
- **Device-only mode** keeps data in the browser only. It is labelled as such and offers no account, sharing or clinician features.
- **Landing product demo**: uses demonstration data, labelled on screen.
- **Clinician access** is granted manually after the clinician's professional registration has been checked ([docs/DEPLOYMENT.md](docs/DEPLOYMENT.md#4-clinician-verification-manual)).
- **Not executed in the development environment**: the Firestore emulator tests, Docker image builds, nginx with the generated configs, and the Cloud Run scripts. They are checked statically and documented for staging.

## Documentation

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): system shape, data flow, runtime modes, security model, conventions
- [docs/DESIGN_SYSTEM.md](docs/DESIGN_SYSTEM.md): colours, typography, components, motion, accessibility
- [docs/API.md](docs/API.md): REST contract and Firestore layout
- [docs/ANALYSIS_SPEC.md](docs/ANALYSIS_SPEC.md): quality gate, features, development heuristic, explanation rules
- [docs/MODEL.md](docs/MODEL.md): risk model plan, contract and current status
- [docs/ML_ARCHITECTURE.md](docs/ML_ARCHITECTURE.md) and [docs/datasets/](docs/datasets/): ML pipeline design and dataset dossiers
- [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md): environments, configuration, Firebase setup, Cloud Run, security headers, monitoring, backups, incidents
- [docs/reference/](docs/reference/): technical reference notes used during development
- [docs/brief/MASTER_PROMPT.md](docs/brief/MASTER_PROMPT.md): the full product brief (scope source of truth)
