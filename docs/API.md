# MoveGuard API contract (v1)

Implemented by `services/api` (FastAPI). Consumed by `apps/app/src/services/api` (cloud mode).
JSON field names are **camelCase** on the wire. Shapes named in `PascalCase` refer to the TypeScript types in [packages/core/src/types.ts](../packages/core/src/types.ts); the Python service mirrors them with pydantic models (camelCase aliases).

## Conventions

- Base path `/v1`. TLS everywhere in production.
- Auth: `Authorization: Bearer <Firebase ID token>`. The server verifies with Firebase Admin (`check_revoked=True`). No cookies are used, so CSRF does not apply; CORS allows only `ALLOWED_ORIGINS`.
- Roles come from Firebase custom claims: `role: "clinician"` + `clinicianVerified: true`, set only by `services/api/scripts/set_clinician_claims.py` after manual verification. Everyone else is `athlete`.
- Errors: `{"error": {"code": "<snake_case>", "message": "<safe human text>", "requestId": "<id>"}}`.
  Codes: `unauthenticated` 401, `reauth_required` 401, `forbidden` 403, `not_found` 404, `conflict` 409, `gone` 410, `payload_too_large` 413, `validation_error` 422 (`details: [{path, issue}]`, values never echoed), `rate_limited` 429 (+ `Retry-After`), `not_configured` 503, `service_unavailable` 503, `internal` 500.
- Body limits: 64 KiB default; 1.5 MiB for `POST /v1/assessments`.
- Rate limits (defaults, env-configurable): 120/min per user; `POST /v1/assessments` 20/hour per user; `POST /v1/tts` 60/min per user; `POST /v1/shared/claim` 10/hour per user; unauthenticated 60/min per IP.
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
| GET | `/v1/me` | | `{"uid", "email", "emailVerified", "role": "athlete"\|"clinician", "clinicianVerified": bool, "profile": Profile\|null}` |
| PUT | `/v1/me/profile` | `Profile` | `Profile` |
| GET | `/v1/me/export` | | All of the user's data as JSON (`Content-Disposition: attachment`) |
| DELETE | `/v1/me` | `{"confirm": "DELETE"}` | `{"deleted": true}` . Requires a token whose `auth_time` is under 10 minutes old, otherwise `reauth_required`. Deletes Firestore data, revokes all passports, deletes the Firebase Auth user. |

`Profile` (see `UserProfile` in core types): `displayName` (1–60 chars), `activityContexts` (≤ 5 of the enum), `experienceLevel`, `units`, `reassessmentIntervalDays` (7–90), `consents` (`termsVersion`, `privacyVersion`, `acceptedAt`), optional `attribution` (≤ 5 utm keys, ≤ 100 chars each), optional `onboardingCompletedAt`.

## Assessments

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/v1/assessments` | `AssessmentSubmission` | `201 AssessmentRecord` (or `200` on idempotent replay) |
| GET | `/v1/assessments?limit=20&cursor=` | | `{"items": AssessmentSummary[], "nextCursor": str\|null}` |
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
| POST | `/v1/routines/{routineId}/logs` | `RoutineLogInput` | `RoutineLog` |
| GET | `/v1/adherence?days=28` | | `AdherenceSummary` |

## Voice output (TTS proxy)

| Method | Path | Body | Response |
|---|---|---|---|
| GET | `/v1/tts/voices` | | `{"provider": "elevenlabs"\|null, "voices": [{"id","label"}]}` |
| POST | `/v1/tts` | `{"cueId", "voiceId"}` | `audio/mpeg` bytes. Only cue IDs from `packages/core/data/cues.json` and allow-listed voices are accepted. `503 not_configured` when ElevenLabs is not configured. |

## Risk Passport (owner)

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/v1/passports` | `PassportCreate` | `PassportGrant` **including the one-time `token`** |
| GET | `/v1/passports` | | `{"items": PassportGrant[]}` (no tokens) |
| GET | `/v1/passports/{id}/report` | | `PassportReport` (exactly what a clinician would see) |
| POST | `/v1/passports/{id}/revoke` | | `PassportGrant` with `status: "revoked"` |

`PassportCreate`: `{"scope": "selected"|"all", "assessmentIds": string[] (1–10 when selected), "include": {"displayName": bool, "activityContexts": bool, "experienceLevel": bool}, "expiresInDays": 1–90, "label"?: string ≤ 60}`.
Tokens are 32 random bytes (base64url); only `sha256(token)` is stored. The share link is built by the client: `${MOVEGUARD_APP_URL}/shared#<token>` (fragment, so it never reaches server logs).

## Shared access (clinician)

All endpoints require `role == "clinician"` and `clinicianVerified == true`, otherwise `403 forbidden`.

| Method | Path | Body | Response |
|---|---|---|---|
| POST | `/v1/shared/claim` | `{"token"}` | `{"grantId"}`. First verified clinician to claim binds the grant; others get `403`. Revoked/expired → `410 gone`. |
| GET | `/v1/clinician/athletes` | | `{"items": ClinicianAthlete[]}` (active grants bound to the caller) |
| GET | `/v1/clinician/athletes/{grantId}/report` | | `PassportReport` |
| GET | `/v1/clinician/athletes/{grantId}/assessments/{assessmentId}` | | `AssessmentRecord` (only within grant scope) |
| GET | `/v1/clinician/athletes/{grantId}/notes` | | `{"items": ClinicianNote[]}` |
| POST | `/v1/clinician/athletes/{grantId}/notes` | `{"text"}` (1–2000 chars, plain text) | `ClinicianNote` |
| POST | `/v1/clinician/athletes/{grantId}/routine` | `{"exerciseIds": string[] (1–8, library only), "note"?: string ≤ 500}` | `RoutinePlan` with `source: "clinician"` (becomes the athlete's current routine) |
| POST | `/v1/clinician/athletes/{grantId}/assessments/{assessmentId}/review` | `{"decision": "agree"\|"override", "overrideCategory"?: RiskCategory, "rationale": string 1–1000}` | `ClinicianReview` (stored separately; the original result is never mutated) |

## Firestore layout (server-written)

```
users/{uid}                              profile, createdAt
users/{uid}/assessments/{assessmentId}   AssessmentRecord (+ clientSessionId)
users/{uid}/baselines/{type}
users/{uid}/routines/{routineId}         RoutinePlan; users/{uid}.currentRoutineId
users/{uid}/routineLogs/{logId}
users/{uid}/reviews/{reviewId}           ClinicianReview
passports/{sha256(token)}                grant: ownerUid, scope, assessmentIds, include, expiresAt, status, clinicianUid?
passports/{grantHash}/notes/{noteId}     ClinicianNote
```
Rules: clients may read only their own `users/{uid}/**`; verified clinicians may read only grants bound to them; all client writes are denied. The API (Admin SDK) performs every write after authorization.
