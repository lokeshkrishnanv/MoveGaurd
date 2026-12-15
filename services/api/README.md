# MoveGuard API (`services/api`)

FastAPI service behind the MoveGuard app's cloud mode: authenticated assessment processing, routines and
adherence, Risk Passport sharing, verified-clinician access, an ElevenLabs proxy for catalogued coaching cues,
and data export/deletion. The contract is [docs/API.md](../../docs/API.md); shapes mirror
[packages/core/src/types.ts](../../packages/core/src/types.ts) with camelCase JSON.

## Run locally

```bash
cd services/api
python -m venv .venv
.venv/Scripts/python -m pip install -r requirements.txt -r requirements-dev.txt   # Windows (use .venv/bin on macOS/Linux)
cp .env.example .env                                                             # then fill in what you have
.venv/Scripts/python -m uvicorn app.main:app --port 8000
```

- Without `FIREBASE_PROJECT_ID`, public endpoints work and every authenticated endpoint answers
  `503 not_configured`. There is no development bypass.
- `GET /v1/capabilities` shows what is configured (auth, risk model, Gemini, ElevenLabs).
- `GET /v1/openapi.json` is available outside production. There is no interactive docs page: the API's
  `Content-Security-Policy: default-src 'none'` would block it.

## Test

```bash
cd services/api
.venv/Scripts/python -m pytest -q
```

Tests use an in-memory store, a fake token verifier, a frozen clock and simple fakes for the analysis/planner
modules (see `tests/helpers.py`). No network access is needed (ElevenLabs uses `httpx.MockTransport`, Gemini a
fake generator).

## Configuration

Every variable is documented in [.env.example](.env.example). Required in production: `FIREBASE_PROJECT_ID`,
`ALLOWED_ORIGINS` (exact origins, wildcards rejected). Optional: `GEMINI_API_KEY` (else template explanations),
`ELEVENLABS_API_KEY` + `ELEVENLABS_VOICES` (else no server voice), `RISK_MODEL_PATH` (else the development
heuristic, labelled `heuristic-dev`). Secrets live only in the server environment (Cloud Run: Secret Manager).

`CORE_DATA_DIR` (default `../../packages/core/data`) must contain `exercises.json`, `cues.json`,
`error_tags.json` and `thresholds.json`. A missing or malformed file is logged once by name and the endpoints
that need it answer `503 not_configured`; it is picked up on the next request once present.

## Architecture

```
app/
  main.py            create_app(): container, routers, middleware; `app` created lazily for uvicorn
  config.py          pydantic-settings (env/.env), origin/voice/rate-limit parsing
  container.py       per-app services (store, verifier, limiter, core data, model, explainer, TTS, clock)
  middleware/        pure ASGI: request id, security headers, access log, body limit (streamed), 500 net
  errors.py          error envelope + handlers (validation details: path + issue, never values)
  observability.py   structured JSON logs with an allow-list of fields
  auth.py            Bearer → firebase_admin.verify_id_token(check_revoked=True) in a threadpool; Principal;
                     require_user / require_verified_clinician / require_recent_auth; rate-limit dependencies
  ratelimit.py       sliding-window limiter (per uid or client IP), RateLimitBackend protocol
  schemas/           strict request models (extra=forbid, bounds, 132-number frames, ≤ 3600 frames, increasing t)
  services/          business rules and every authorization decision (ownership, grant binding, scope)
  routes/            thin HTTP layer
  store/             Store protocol, InMemoryStore (tests), FirestoreStore (Admin SDK)
  analysis/ risk/heuristic.py explain/templates.py planner/   NumPy/SciPy analysis, heuristic, templates and
                     planner in parity with packages/core (api-parity; stubs answer 503 until implemented)
  risk/model.py      RiskModel protocol + optional ONNX loader (ANALYSIS_SPEC §10); no model ships
  explain/           Gemini client, §11 validator, orchestration with template fallback
  tts/elevenlabs.py  cue-id + voice allow-listed proxy with LRU cache
scripts/set_clinician_claims.py   manual clinician verification tool (see below)
```

`POST /v1/assessments`: validate → analyze (server recomputes features; client features are compared only for
parity logging, as counts) → risk (trained model if loaded, else heuristic; low confidence → `retake_required`)
→ explanation (Gemini validated, else templates; Gemini only for scored results) → baseline comparison → routine
(skipped when pain is reported or a retake is needed) → replay → store. Idempotent per user on
`clientSessionId` (the assessment id is derived from uid + clientSessionId; a replay returns the stored record
with `200`).

### Firestore layout

As in docs/API.md, plus: assessment documents hold `summary` (for cheap listings) and `record` (the
AssessmentRecord without its replay); the replay is zlib-compressed JSON in
`users/{uid}/assessments/{id}/replay/{i}` chunks because Firestore forbids nested arrays and limits documents to
1 MiB. Raw submission frames are never stored. Reviews carry internal `grantId`/`clinicianUid` fields that are
never returned. Queries need only automatic single-field indexes (multi-field ordering is done in memory on
small per-user sets).

## Security notes

- Tokens: verified on every request with revocation checks; roles only from custom claims. Missing Firebase
  configuration → `503`, never anonymous access. Repeated authentication failures are rate limited per IP.
- Input: strict schemas with explicit bounds; NaN/Infinity, numeric strings and unknown fields are rejected.
  The 1.5 MiB assessment body is parsed only after authentication and rate limiting.
- Body size limits are enforced while streaming (413 before parsing; chunked uploads included).
- Errors: fixed messages, no stack traces, no input values, no upstream bodies. Logs are JSON with request id,
  route template, status and latency; tokens, emails, landmarks, request bodies and Gemini prompts/outputs are
  never logged.
- Headers on every response: `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Permissions-Policy`,
  `Cache-Control: no-store` (authenticated), HSTS when served over HTTPS. CORS allows only `ALLOWED_ORIGINS`,
  without credentials (bearer tokens, no cookies, so CSRF does not apply).
- Passports: 32-byte random tokens, only `sha256(token)` stored (as the grant id); claim binding in a
  transaction (first verified clinician wins, others `403`, revoked/expired `410`); reports never include the
  email or uid and respect the `include` flags. Every clinician call re-checks binding, status and scope.
- Gemini output is structured, validated against the produced tags and measured values, filtered for
  diagnostic and outcome language, restricted to library exercise names, and replaced by templates on any
  failure. ElevenLabs only speaks catalogued cue texts with allow-listed voices.
- Rate limiting is in memory, per instance: with N instances the effective limit is up to N times the
  configured value. For strict global limits, implement `RateLimitBackend` on a shared store (for example
  Redis/Memorystore) and pass it to `create_app(rate_limit_backend=...)`.
- Account deletion requires a sign-in under 10 minutes old and `{"confirm": "DELETE"}`; it revokes passports,
  deletes Firestore data (recursive) and then the Firebase Auth user, each step idempotent.

This reduces common risks; it does not make the service immune to attack. Remaining risks to review before
launch: per-instance rate limits, no Firestore emulator run in CI yet, and dependency vulnerability scanning.

## Clinician verification (manual)

Clinician access is granted only after a person has checked the applicant's professional registration:

1. The clinician creates a normal MoveGuard account and sends their full name, profession and registration
   number to the operator through the support channel.
2. The operator checks the registration in the relevant professional body's public register (for example the
   national physiotherapy regulator) and confirms the name matches and the registration is current.
3. The operator records who verified, when, and the registration reference in the verification register, then
   runs:

   ```bash
   .venv/Scripts/python scripts/set_clinician_claims.py grant --uid <uid> --verified-by "<operator>" --registration "<body, number>"
   ```

   The script merges `role: "clinician"` and `clinicianVerified: true` into the user's custom claims, revokes
   their refresh tokens (the role applies at the next sign-in) and prints a JSON audit record for the register.
4. To remove access: `... set_clinician_claims.py revoke --uid <uid> --verified-by "<operator>"`.
   `show --uid <uid>` prints the current clinician claims.

The tool is never run automatically and is not reachable through the API. MoveGuard never displays invented
credentials: reviews and assigned routines carry only the labels "Your physiotherapist" / "Assigned by your
physiotherapist".

## Deploy (Cloud Run)

```bash
docker build --build-context coredata=packages/core/data -t moveguard-api services/api   # from the repo root
```

The image runs as a non-root user, listens on `$PORT` (default 8080) with
`uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers`, and answers `GET /v1/health` for
probes. Behind Cloud Run, `X-Forwarded-For`/`-Proto` are trusted automatically (`K_SERVICE` is set); elsewhere
set `TRUST_PROXY_HEADERS` explicitly. A trained risk model additionally needs `onnxruntime` in the image and
`RISK_MODEL_PATH`.
