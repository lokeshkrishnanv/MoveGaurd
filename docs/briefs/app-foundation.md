# Brief: app-foundation (apps/app — shell, routing, auth, API client, repositories, onboarding, settings)

> **Submission scope (owner decision, overrides below):** the hosted app runs in **local mode with no login of any kind**. In local mode: no `/welcome` gate and no sign-in/sign-up routes in the UI; on first load create the device profile silently (`startLocalProfile` automatically) and route to a **short, skippable** onboarding (one or two screens: what MoveGuard does, camera/privacy note, "Skip" and "Start") that saves a minimal profile with a default display name the user can change later in Settings; then the dashboard. Hide cloud-only navigation and settings (clinician section, account/password, sharing) in local mode. Keep the Firebase/cloud code paths compiling and working for cloud mode, but they are not part of the demo. Settings keeps: display name, appearance, audio, export data, delete all data (typed confirmation), about/scoring transparency. The rest of this brief still applies.

Runs after ui-components and ui-viz (use `@moveguard/ui` components) and research-platform (`docs/reference/firebase.md`).

**Owns:** `apps/app/src/App.tsx`, `main.tsx` (may edit), `config.ts` (may extend, keep exports), `styles/app.css`, `services/auth/**`, `services/api/**`, `services/data/**` (implement; you may add to `types.ts` but must not break the contract), `components/layout/**` and other generic app components you create under `components/` (not `VoiceCommandButton.tsx`), `features/auth/**`, `features/onboarding/**`, `features/settings/SettingsPage.tsx`, `features/system/**`, tests.
Other agents will build the remaining feature pages against the scaffold placeholders; keep their file paths and default exports in your router exactly.
**Read:** ARCHITECTURE §3–§7, API.md, DESIGN_SYSTEM, MASTER_PROMPT Parts 6.1–6.3, 12, 16, 17, 18, 22.
**Port:** preview 4184.

## Routes (React Router 8, lazy-loaded chunks with a calm Suspense fallback)
| Path | Page (default export) | Layout | Guard |
|---|---|---|---|
| `/` | redirect | — | → `/sign-in` (signed out, cloud), `/welcome` (local, no profile), `/onboarding`, or `/dashboard` |
| `/welcome` | `features/auth/WelcomeLocalPage` (create; local mode start screen) | auth | local mode only |
| `/sign-in`, `/sign-up`, `/reset-password` | `features/auth/*Page` | auth | cloud mode only (local → `/welcome`) |
| `/onboarding` | `features/onboarding/OnboardingPage` | focus | signed in |
| `/dashboard` | `features/dashboard/DashboardPage` | shell | signed in + onboarded |
| `/assess` | `features/assessment/SelectAssessmentPage` | shell | 〃 |
| `/assess/recover` | `features/assessment/RecoverSessionPage` | shell | 〃 |
| `/assess/session/:clientSessionId/processing` | `features/assessment/ProcessingPage` | focus | 〃 |
| `/assess/:type` | `features/assessment/ProtocolPage` | shell | 〃 |
| `/assess/:type/capture` | `features/assessment/CapturePage` | **capture** (full-screen, no nav) | 〃 |
| `/results/:assessmentId` | `features/assessment/ResultsPage` | shell | 〃 |
| `/routine` | `features/exercises/RoutinePage` | shell | 〃 |
| `/routine/play` | `features/exercises/RoutinePlayerPage` | focus | 〃 |
| `/exercises`, `/exercises/:exerciseId` | `features/exercises/LibraryPage`, `ExerciseDetailPage` | shell | 〃 |
| `/progress` | `features/progress/ProgressPage` | shell | 〃 |
| `/passport` | `features/passport/PassportPage` | shell | 〃 |
| `/passport/report` | `features/passport/PassportReportPage` | print-friendly minimal | 〃 |
| `/shared` | `features/clinician/ClaimSharedPage` | shell | signed in (cloud) |
| `/clinician`, `/clinician/athletes/:grantId` | `features/clinician/*Page` | shell | role clinician + verified (else explain) |
| `/settings` | `features/settings/SettingsPage` | shell | signed in |
| `*` | `features/system/NotFoundPage` | minimal | — |
In `unconfigured` mode every route renders `features/system/SetupRequiredPage` (lists missing env vars from `missingCloudConfig()`, explains local mode is disabled).

## Layouts
- **Shell**: desktop side navigation (Dashboard, Assess, Routine, Progress, Passport, Exercises, Settings; Clinician section when verified clinician), mobile bottom navigation (Dashboard, Assess, Routine, Progress, More) + compact top bar, skip link, `ThemeToggle`, a clear mode badge in local mode ("On this device only"), offline banner (`useOnlineStatus`), toast provider. Calm, editorial, not card-heavy.
- **Focus**: minimal header (logo, exit/back), no nav. **Capture**: nothing but the page (the capture agent controls the full screen).
- Global `ErrorBoundary` with recovery; route-level boundaries.

## Auth (`services/auth`)
Implements `AuthContextValue` (`services/auth/types.ts`) and exports `AuthProvider`, `useAuth`.
- Cloud: Firebase Auth (email/password) with `browserLocalPersistence`, `onIdTokenChanged`, token refresh, `sendPasswordResetEmail` (always show the same success message whether or not the account exists), optional `sendEmailVerification` after sign-up, `reauthenticateWithCredential` for sensitive actions, error mapping to `AuthErrorCode` with friendly copy, sign-out clears in-memory caches. After sign-in, load `/v1/me` into `me`. Never log tokens.
- Local: `startLocalProfile()` creates a device profile record in the LocalRepository; `user.isLocal = true`; `signOut` returns to `/welcome` without deleting data (deletion is explicit in Settings).
- Sign-up requires an explicit, unchecked-by-default consent checkbox linking to the Terms and Privacy Policy (landing URLs from config) and states that MoveGuard is a screening tool, not a diagnosis.
- Forms: labels, inline validation (email format, password ≥ 10 chars with a strength hint, not only length), password visibility toggle, success and error states, disabled double-submit.

## API client (`services/api`)
`createApiClient({ baseUrl, getIdToken })`: fetch wrapper, JSON, 20 s timeout (AbortController), one retry on 401 with a forced token refresh, maps error envelopes to `ApiError`, network failures to `OfflineError`, honours `Retry-After`. Validate important responses with zod (Capabilities, MeResponse, AssessmentRecord core fields, Page shapes) and fail closed with a safe error. Never log request/response bodies or tokens.

## Repositories (`services/data`)
Export `RepositoryProvider`, `useRepository` (and keep `NotSupportedError`, `ApiError`, `OfflineError`).
- `CloudRepository`: every method per docs/API.md.
- `LocalRepository` (IndexedDB via `idb`, database `moveguard-local`; stores: profile, assessments (index on clientSessionId and createdAt), baselines, routines, routineLogs, meta): `createAssessment` runs the core pipeline on device — reuse `clientFeatures` when its `analysisVersion` equals `ANALYSIS_VERSION`, else `extractFeatures`; `scoreHeuristic`; `buildTemplateExplanation`; baseline comparison when a baseline is set (`compareToBaseline`); `planRoutine` unless pain reported (store as the current routine); `buildReplay`; idempotent on `clientSessionId`. `buildOwnReport` assembles a `PassportReport` from local data. Passports/clinician/TTS → `NotSupportedError`. `getCapabilities` returns local capabilities (template explanations, no model, no TTS provider). `exportData` → JSON Blob. `deleteAllData` deletes the IndexedDB databases `moveguard-local`, `moveguard-sessions` (capture agent's session store) and `moveguard-audio` (coach agent's cache) and `mg-*` localStorage keys except `mg-theme`.
- An outbox for cloud mode is owned by the results agent; you only need to surface `OfflineError`.

## Onboarding (`features/onboarding`)
Steps (with `Steps` indicator, back/next, resumable): welcome → basic profile (display name only as identifying info; explain why) → activity context (multi-select `ActivityContext`) + experience level → camera explanation (why, on-device processing, rear camera on phones, nothing requested yet) → microphone explanation (only requested when you turn on voice commands; push-to-talk; never continuous) → privacy explanation (video never leaves the device; in cloud mode keypoints and measurements are sent to the MoveGuard server; delete anytime; screening not diagnosis) → assessment introduction (what the three assessments are) → finish: save `UserProfile` (consent versions from `config.ts`, `attribution` from sessionStorage `mg-attribution` if present) → `/dashboard`. Collect nothing else (no age, weight, medical history).

## Settings (`features/settings/SettingsPage.tsx`)
Profile edit; appearance (ThemeToggle); audio: render `features/settings/AudioSettingsPanel` (owned by the coach agent; just import its default export); privacy & data: download my data (JSON), delete all my data (ConfirmDialog with typed "DELETE"; cloud requires re-entering the password then `DELETE /v1/me`; shows real success only after the call succeeds), what is stored where; scoring transparency (from capabilities: "Development heuristic, not validated" vs trained model version); links to privacy/terms; sign out; app mode and version.

## Other
- Capture `utm_*` query params on first load into sessionStorage `mg-attribution` (validated, ≤ 100 chars each) and strip them from the URL.
- `features/system`: NotFoundPage (helpful links), SetupRequiredPage.
- Tests (vitest, jsdom, `fake-indexeddb/auto`): LocalRepository end-to-end with a synthesized session from `@moveguard/core` (`synthesizeSession`) → record created, idempotent replay, routine planned, export/delete; API client error mapping with mocked fetch (401 retry, 429 Retry-After, offline); auth error mapping; route guard decisions as pure functions.
- Verify visually: build to `.agent-builds/app-foundation`, preview on 4184, screenshot sign-up/sign-in (cloud mode can't be exercised without Firebase; local mode is the default here), welcome, onboarding steps, dashboard placeholder within the shell, settings, 404, at 1440×900 and 390×844, light and dark.
