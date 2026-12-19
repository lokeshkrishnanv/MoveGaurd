# MoveGuard API contract (v1)

Implemented by `services/api` (FastAPI). Consumed by `apps/app/src/services/api` (cloud mode).
The hosted app's AI functions (`/api/*` on Vercel, used in device-only mode) are described in [Hosted app functions](#hosted-app-functions-vercel) at the end.
JSON field names are **camelCase** on the wire. Shapes named in `PascalCase` refer to the TypeScript types in [packages/core/src/types.ts](../packages/core/src/types.ts); the Python service mirrors them with pydantic models (camelCase aliases).

## Conventions

- Base path `/v1`. TLS everywhere in production.
- Auth: `Authorization: Bearer <Firebase ID token>`. The server verifies with Firebase Admin (`check_revoked=True`). No cookies are used, so CSRF does not apply; CORS allows only `ALLOWED_ORIGINS`.
- Roles come from Firebase custom claims: `role: "clinician"` + `clinicianVerified: true`, set only by `services/api/scripts/set_clinician_claims.py` after manual verification. The clinician role counts only when the token also shows a verified email address (`email_verified`); `clinicianVerified` in responses is this effective status. Everyone else is `athlete`.
- Recent sign-in: account deletion and creating a share link need a token whose `auth_time` is at most 10 minutes old (`RECENT_AUTH_MAX_AGE_S`), otherwise `401 reauth_required`.
- Errors: `{"error": {"code": "<snake_case>", "message": "<safe human text>", "requestId": "<id>"}}`.
  Codes: `bad_request` 400, `unauthenticated` 401, `reauth_required` 401, `forbidden` 403, `email_verification_required` 403, `not_found` 404, `method_not_allowed` 405, `conflict` 409, `gone` 410, `payload_too_large` 413, `validation_error` 422 (`details: [{path, issue}]`, values never echoed), `rate_limited` 429 (+ `Retry-After`), `not_configured` 503, `service_unavailable` 503, `internal` 500.
- Body limits: 64 KiB default; 1.5 MiB for `POST /v1/assessments`.
- Rate limits (defaults, env-configurable, sliding windows kept per instance): 120/min per user; `POST /v1/assessments` 20/hour per user; `POST /v1/tts` 60/min per user; `POST /v1/shared/claim` 10/hour per user; `POST /v1/passports` 20/day per user; `POST /v1/routines/{routineId}/logs` 30/day per user; unauthenticated 60/min per IP. Failed token verifications are counted per IP (30/min); beyond that they get `429` instead of `401`. The token is verified before any IP-based check, so a valid token is never refused because of other requests from the same address. IPv6 clients are counted per /64 network.
- Idempotency: `clientSessionId` (assessments) and `clientLogId` (routine logs) are UUIDv4 idempotency keys. Replays return the original resource with `200`.
- Timestamps: ISO-8601 UTC strings.

## Public

| Method | Path | Response |
|---|---|---|
| GET | `/v1/health` | `{"status":"ok","version":"0.1.0"}` |
| GET | `/v1/capabilities` | `Capabilities` (below) |
| GET | `/v1/exercises` | `{"libraryVersion": str, "reviewStatus": "pending_clinical_review", "items": Exercise[]}` |

```jsonc
// Capabilities
{
  "auth": {"configured": true},
  "riskModel": {"available": false, "version": null},          // true only when a trained artifact is loaded
  "explanations": {"provider": "template"},                     // "gemini" when GEMINI_API_KEY is set
  "tts": {"provider": null, "voices": []},                      // "elevenlabs" + allow-listed voices when configured
  "limits": {"maxAssessmentBytes": 1572864}
}
```

## Account

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/v1/me` | | `{"uid", "email", "emailVerified", "role": "athlete"\|"clinician", "clinicianVerified": bool, "profile": Profile\|null}`. `clinicianVerified` is true only with the clinician claims and a verified email address. |
| PUT | `/v1/me/profile` | `Profile` | `Profile` |
| GET | `/v1/me/export` | | All of the user's data as one JSON document (`"format": "moveguard-export-v1"`, `Content-Disposition: attachment`), streamed page by page: account, profile, baselines, assessments with their replays, routines, routine logs, reviews, passports, and what the user wrote as a clinician on shares still bound to them (`clinicianNotes`, `clinicianReviews`). Notes a clinician wrote about the user are the clinician's working notes and are not included. |
| DELETE | `/v1/me` | `{"confirm": "DELETE"}` | `{"deleted": true}` . Requires a token whose `auth_time` is under 10 minutes old, otherwise `reauth_required`. Revokes all the user's passports; releases the shares bound to the user as a clinician (revoked and unbound, their notes deleted; reviews stay with the athlete without any reference to the clinician); deletes the Firestore data, then the Firebase Auth user, then sweeps once more for writes that raced the deletion. |

`Profile` (see `UserProfile` in core types): `displayName` (1–60 chars), `activityContexts` (≤ 5 of the enum), `experienceLevel`, `units`, `reassessmentIntervalDays` (7–90), `consents` (`termsVersion`, `privacyVersion`, `acceptedAt`), optional `attribution` (≤ 5 utm keys, ≤ 100 chars each), optional `onboardingCompletedAt`.

## Assessments

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/v1/assessments` | `AssessmentSubmission` | `201 AssessmentRecord` (or `200` on idempotent replay) |
| GET | `/v1/assessments?limit=20&cursor=` | | `{"items": AssessmentSummary[], "nextCursor": str\|null}`. `limit` 1–50 (default 20). |
| GET | `/v1/assessments/{id}` | | `AssessmentRecord` |
| DELETE | `/v1/assessments/{id}` | | `204` |

Server processing of `POST /v1/assessments`:
1. Validate shape and ranges (`x,y ∈ [-0.5, 1.5]`, `z ∈ [-5, 5]`, `visibility ∈ [0, 1]`, world coords `∈ [-3, 3]` m, `t` strictly increasing, ≤ 3600 frames, 132 numbers per non-null frame).
2. Recompute tracking summary, rep segmentation and features with NumPy/SciPy per [ANALYSIS_SPEC.md](ANALYSIS_SPEC.md). Client features are only compared for parity logging.
3. If confidence is `low` or required metrics are missing → `risk.status = "retake_required"` (stored, excluded from trends).
4. Score: trained model if loaded (`source: "model"`), else the development heuristic (`source: "heuristic-dev"`).
5. Explanation: Gemini (structured, grounded, validated) or templates (`explanation.source`).
6. Baseline comparison when a baseline exists for the type.
7. Routine plan from the vetted library unless `painReported` is true (then `nextSteps` advises a qualified professional and no routine is created).
8. Persist and return.

## Baselines

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/v1/baselines` | | `{"items": [{"type", "assessmentId", "setAt"}]}` |
| PUT | `/v1/baselines/{type}` | `{"assessmentId"}` | baseline item (assessment must be own, scored, same type) |
| DELETE | `/v1/baselines/{type}` | | `204` |

## Routines and adherence

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/v1/routines/current` | | `RoutinePlan` or `404 not_found` |
| POST | `/v1/routines` | `{"assessmentId"}` | `RoutinePlan` (planned from that assessment) |
| POST | `/v1/routines/{routineId}/logs` | `RoutineLogInput` | `RoutineLog`. At most 30 a day per user. |
| GET | `/v1/routines/logs?days=&limit=100&cursor=` | | `{"items": RoutineLog[], "nextCursor": str\|null}`: the caller's own logs, newest first (`startedAt`, then id). `days` (optional, 1–365) keeps logs that started in the last `days` × 24 hours; without it, logs of any age. `limit` 1–200 (default 100); follow `nextCursor` for older logs. |
| GET | `/v1/adherence?days=28&timeZone=` | | `AdherenceSummary` over the last `days` calendar days (`days` 1–365). `timeZone` (optional, at most 64 characters) is an IANA zone name such as `Europe/London` or a `±HH:MM` offset; days are then the person's own calendar days, so a late-evening session counts on the day it was done. Without it, or with a zone the server does not know, days are UTC days; any other value is `422 validation_error`. The app sends the device's zone. |

Routine planning (`POST /v1/routines`, the routine planned with a new assessment), clinician-assigned routines and `GET /v1/adherence` come from the server's planner module, a port of `packages/core/src/exercises` with the same rules. When it cannot run on a server (a function not implemented there: "Routine planning is not available on this server yet.", or a missing exercise library), these answer `503 not_configured` and store nothing; access, scope and input checks are still answered first.

## Voice output (TTS proxy)

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/v1/tts/voices` | | `{"provider": "elevenlabs"\|null, "voices": [{"id","label"}]}` |
| POST | `/v1/tts` | `{"cueId", "voiceId"}` | `audio/mpeg` bytes. Only cue IDs from `packages/core/data/cues.json` and allow-listed voices are accepted. `503 not_configured` when ElevenLabs is not configured. |

## Risk Passport (owner)

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/v1/passports` | `PassportCreate` | `201 PassportGrant` **including the one-time `token`**. Needs a verified email address (`403 email_verification_required`) and a sign-in less than 10 minutes old (`401 reauth_required`). At most 20 a day per user. |
| GET | `/v1/passports?limit=50&cursor=` | | `{"items": PassportGrant[], "nextCursor": str\|null}` (no tokens; newest first; `limit` 1–50, default 50) |
| GET | `/v1/passports/{id}/report` | | `PassportReport` (the report a clinician sees for this share; the clinician can also open each shared assessment, see [Shared access](#shared-access-clinician)) |
| POST | `/v1/passports/{id}/revoke` | | `PassportGrant` with `status: "revoked"`. The share's clinician notes are deleted. |
| POST | `/v1/passports/revoke-all` | | `{"revoked": n}`, the number of shares that were active. Revokes every share of the owner and deletes their clinician notes. Needs no recent sign-in, because it only removes access (for example after recovering an account). |

`PassportCreate`: `{"scope": "selected"|"all", "assessmentIds": string[] (1–10 when selected), "include": {"displayName": bool, "activityContexts": bool, "experienceLevel": bool, "replay"?: bool, "painReported"?: bool}, "expiresInDays": 1–90, "label"?: one line of plain text ≤ 60 characters}`. `replay` (each shared assessment's movement replay: body keypoints, never video) and `painReported` (the answer to the pain question) default to `false`. A recent sign-in and a verified email are checked before the daily share limit is charged, so a refused attempt does not use it up.

`PassportGrant`: `id`, `createdAt`, `expiresAt`, `status` (`active`, `revoked` or `expired`), `scope`, `assessmentIds`, `include` (always all five flags; a share created before a flag existed reports it as `false`), `label` when set, `claimed`, and for the owner's information `claimedAt` (when the first verified clinician opened the link) and `lastViewedAt` (when that clinician last opened the report), each only once it happened.
Tokens are 32 random bytes (base64url); only `sha256(token)` is stored. The share link is built by the client: `${MOVEGUARD_APP_URL}/shared#<token>` (fragment, so it never reaches server logs; the app moves it into memory and out of the address bar at start-up).

Share caps (env-configurable): at most 20 active shares per owner (`PASSPORT_MAX_ACTIVE`; revoked and expired ones do not count; beyond it `409 conflict`) and at most 50 kept per owner (`PASSPORT_MAX_STORED`). Creating a share deletes, with their notes, the owner's revoked or expired shares that ended more than 30 days ago (`PASSPORT_RETENTION_DAYS`) and the oldest inactive ones beyond the kept cap.

`PassportReport` reads are bounded: at most 100 assessments and 200 reviews, and routine activity from the last 365 days (`completedSessions` counts the routine sessions completed in that window).

## Shared access (clinician)

All endpoints require `role == "clinician"`, `clinicianVerified == true` and a verified email address, otherwise `403 forbidden`.

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/v1/shared/claim` | `{"token"}` | `{"grantId"}`. First verified clinician to claim binds the grant; others get `403`. Revoked/expired → `410 gone`. |
| GET | `/v1/clinician/athletes` | | `{"items": ClinicianAthlete[]}` (active grants bound to the caller, at most 200) |
| GET | `/v1/clinician/athletes/{grantId}/report` | | `PassportReport` |
| GET | `/v1/clinician/athletes/{grantId}/assessments/{assessmentId}` | | `ClinicianAssessment`, only within grant scope (below) |
| GET | `/v1/clinician/athletes/{grantId}/notes` | | `{"items": ClinicianNote[]}` |
| POST | `/v1/clinician/athletes/{grantId}/notes` | `{"text"}` (1–2000 chars, plain text) | `ClinicianNote`. At most 200 notes per grant (`409 conflict` beyond). |
| POST | `/v1/clinician/athletes/{grantId}/routine` | `{"exerciseIds": string[] (1–8, library only), "note"?: string ≤ 500}` | `RoutinePlan` with `source: "clinician"` (becomes the athlete's current routine). One assigned routine per grant: a later assignment replaces the earlier one. |
| POST | `/v1/clinician/athletes/{grantId}/assessments/{assessmentId}/review` | `{"decision": "agree"\|"override", "overrideCategory"?: RiskCategory, "rationale": string 1–1000}` | `ClinicianReview` (stored separately; the original result is never mutated). One review per grant and assessment: a later review replaces the earlier one. The athlete sees the newest review of an assessment with its `reviewerLabel` (for example "Your physiotherapist"; a profession is named only when one was verified). |

`ClinicianAssessment` (an allow-listed view of one shared `AssessmentRecord`): `id`, `type`, `view`, `createdAt`, `status`, `risk`, `features` (only `analysisVersion`, `assessmentType`, `view`, `metrics`, `tracking` and `failure`), `explanation` (only `source`, `summary`, `observations` and `disclaimer`: the next steps are the athlete's own instructions and would reveal the pain answer), `baselineComparison` only when its baseline assessment is shared under the same grant, and `review`, the review written under this share, if any (every review of the shared assessments is in the report). `replay` is included only when the share's `include.replay` is true and `painReported` only when `include.painReported` is true. Never included: `clientSessionId`, the exact recording times (`startedAt`, `completedAt`), `protocolVersion`, `routineId`, rep timings and body-scale measurements.

## Firestore layout (server-written)

```
users/{uid}                                         profile, createdAt, updatedAt, currentRoutineId
users/{uid}/assessments/{assessmentId}              id, clientSessionId, type, view, createdAt, status, summary,
                                                    record (AssessmentRecord without replay), replayChunks
users/{uid}/assessments/{assessmentId}/replay/{i}   zlib-compressed JSON chunks of the replay
users/{uid}/baselines/{type}
users/{uid}/routines/{routineId}                    RoutinePlan
users/{uid}/routineLogs/{logId}
users/{uid}/reviews/{reviewId}                      ClinicianReview (+ internal grantId; id derived from grant and
                                                    assessment, so a later review replaces the earlier one)
passports/{sha256(token)}                           grant: ownerUid, createdAt, expiresAt, status, scope, assessmentIds,
                                                    include (displayName, activityContexts, experienceLevel, replay,
                                                    painReported), label?, clinicianUid, claimedAt, lastViewedAt,
                                                    revokedAt
passports/{grantHash}/notes/{noteId}                ClinicianNote
```
Every timestamp (`createdAt`, `expiresAt`, `claimedAt`, …) is an ISO-8601 UTC string with millisecond precision and a trailing `Z`, which sorts in time order. Raw submission frames are never stored.

Rules: `firebase/firestore.rules` denies every client read and write. Every read and write goes through the API (Admin SDK) after authorization, and the deploy scripts refuse to deploy the API unless the live rules match that file. The composite indexes the API's queries need are in `firebase/firestore.indexes.json`.

## Hosted app functions (Vercel)

Same-origin serverless functions in `apps/app/api`, called by `apps/app/src/services/ai` when a person presses a coach button. They keep no data. Errors are `{"error": {"code", "message"}}`; responses carry `Cache-Control: no-store`; a browser request marked `Sec-Fetch-Site: cross-site` gets `403 forbidden`.

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/api/ai-status` | | `{"gemini": {"available", "model"}, "elevenlabs": {"available", "voices": [{"id", "label"}], "cuePack"}, "adaption": {"available", "modelLabel"}}`. A feature whose daily cap is `0` is reported unavailable. |
| POST | `/api/coach` | explain: `{"mode": "explain", "assessment"}`. Ask: `{"mode": "ask", "assessment", "question"` (≤ 400 chars)`, "history": [{"role": "user"\|"coach", "text"` (≤ 900 chars)`, "sig"?}]` (≤ 6 turns)`}`. `assessment` is the `CoachAssessmentInput` of `apps/app/src/services/ai/types.ts`. | Explain: `{"summary", "observations": [{"tagId", "side"?, "text"}], "nextSteps": string[], "model", "speechText"?, "speechSig"?}`. Ask: `{"answer", "model", "declined": bool, "coachSig"}`. |
| POST | `/api/tts` | `{"text", "sig", "voiceId"?}` | `audio/mpeg` |
| POST | `/api/quality-model` | `{"view", "features"}` | `{"label", "modelLabel", "caveat"}` |

**Speech.** Only the explanation summary can be spoken. `speechText` is the start of the summary in whole sentences, at most 300 characters once unit symbols are spelled out (`14°` becomes `14 degrees`; ElevenLabs bills the spelled-out text). Both speech fields are left out when even the first sentence is longer. `speechSig` (`v2.<expiry>.<mac>`) is valid for one hour. Answers to questions, declined or not, carry no speech signature. `/api/tts` answers `400 bad_request` for text over 300 characters before or after unit expansion or for a voice outside `ELEVENLABS_VOICES`, and `403 invalid_signature` for a wrong, expired or too far-dated signature. Repeated text is served from a per-instance audio cache, and concurrent requests for the same audio share one ElevenLabs call. The browser client also keeps spoken audio for the page session.

**Conversation history.** Every answer carries `coachSig` (`c1.<expiry>.<mac>`, valid for a day), a server signature over that answer and the question it answers. A `coach` turn of `history` reaches Gemini only when its `sig` matches its exact text and the `user` turn before it; any other coach turn is left out. History questions the medical pre-screen would decline are left out together with their answers. The browser client remembers the signatures it received and sends them back, so a page can pass role and text only.

**Checks on model output.** Text is normalised first (compatibility forms such as fullwidth or styled letters and digits, accents, invisible format characters and look-alike letters from other scripts are folded). Output is rejected for numbers not in the assessment, diagnostic, injury, medication or treatment wording (ice, heat, braces, taping, massage, injections, surgery, supplements, insoles), advice to train through pain or to skip a professional, claims about MoveGuard's data handling, links, e-mail addresses or phone prompts, exercises, sports or equipment outside the library (library names and their short forms are allowed), and amounts or schedules (sets, repetitions, durations, "daily", "twice a week"). The function retries once with a correction, then answers `502 invalid_output` and the app keeps its on-device text. When pain was reported, explanations lead their next steps with seeing a qualified professional and answers end with the same advice.

**Limits.** Counters are kept in each function instance's memory: they reset on a cold start or a new deployment, and instances running at the same time count separately. A durable store can be added by implementing `CounterStore` in `apps/app/api/_lib/usage.ts`. Shared limits are charged only by requests that passed the client's own limit and validation and are about to call the provider, so refused or invalid requests from one client never use them up.

| Function | Per client (every request) | Shared (calls to the provider) |
|---|---|---|
| `/api/coach` | 15 a minute | 150 requests a minute; `GEMINI_DAILY_REQUEST_CAP` `generateContent` calls per UTC day, retries and compatibility fallbacks included |
| `/api/tts` | 3 a minute and 20 a UTC day | 60 calls a minute; `ELEVENLABS_DAILY_CHAR_CAP` characters per UTC day, counted after unit expansion and given back when ElevenLabs answers with an error |
| `/api/quality-model` | 20 a minute | 300 requests a minute |

Over a limit the answer is `429 rate_limited` with `Retry-After` (for a daily limit, the seconds until 00:00 UTC). A medical question is declined by MoveGuard's safety rules without a Gemini call. A prompt Gemini blocked is not sent again, and an API compatibility fallback that worked is remembered by the instance.

**Environment** (server-side only, never returned or logged):

| Variable | Used by | Notes |
|---|---|---|
| `GEMINI_API_KEY`, `GEMINI_MODEL` | coach | Model default `gemini-3.5-flash-lite`. |
| `GEMINI_DAILY_REQUEST_CAP` | coach | Default `500` per instance per UTC day. `0` turns the coach off. |
| `ELEVENLABS_API_KEY`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICES` | tts, status | Model default `eleven_flash_v2_5`; `ELEVENLABS_VOICES` is a JSON allow-list. |
| `ELEVENLABS_DAILY_CHAR_CAP` | tts | Default `2000` characters per instance per UTC day. `0` turns runtime speech off. |
| `COACH_SIGNING_SECRET` | coach, tts | Any value of 16 or more characters is accepted; use 32 or more random characters (for example `openssl rand -base64 32`) and replace a hand-chosen value. It is stretched with scrypt and split into one key per purpose with HKDF. Without it, a key derived from `GEMINI_API_KEY` is used. Changing it invalidates outstanding signatures (speech after at most an hour, history after a day). |
| `ADAPTION_INFERENCE_URL`, `ADAPTION_MODEL_ID`, `ADAPTION_INFERENCE_KEY` | quality-model | `ADAPTION_INFERENCE_KEY` is the only token sent to the inference endpoint. The Adaption platform key (`ADAPTION_API_KEY`) is never used by these functions and does not belong in the Vercel environment. |

Provider-side limits are a second line of defence: a credit limit on the ElevenLabs key (if the plan offers one), and a per-day request quota and a budget alert for the Generative Language API in Google Cloud.
