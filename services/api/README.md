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
                     planner in parity with packages/core (tests/test_parity_*.py). Refresh the TypeScript oracles
                     after changing packages/core: `.venv/Scripts/python -m tests.test_parity_analysis_variants
                     --regenerate` (analysis) and, from the repository root, `MG_WRITE_PARITY=1 npx vitest run
                     --root services/api/tests/data/planner` (risk, templates, planner, adherence)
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
1 MiB. Raw submission frames are never stored. Reviews carry an internal `grantId` that is never returned (no
clinician uid is stored with the athlete's data). Every query is bounded (limits, `count()` aggregations, paged
iteration for the export); the composite indexes they need are in `firebase/firestore.indexes.json`.
`firebase/firestore.rules` deny every client read and write: all access goes through this API.

Bounds on stored data: at most `PASSPORT_MAX_ACTIVE` active share links and `PASSPORT_MAX_STORED` stored ones per
owner (creating a link prunes the oldest revoked or expired ones, and those that ended more than
`PASSPORT_RETENTION_DAYS` ago, with their notes); one review per share and assessment and one assigned routine
per share (later ones replace them); at most 200 notes per share; share links (20/day) and routine logs (30/day)
are rate limited per user.

## Security notes

- Tokens: verified on every request with revocation checks; roles only from custom claims, and the clinician
  role only with a verified email address. Missing Firebase configuration → `503`, never anonymous access; the
  service refuses to start in production (or on Cloud Run) with Firebase emulator variables set. A token is
  verified before anything keyed by IP, so a valid token is never refused because of other failures from the
  same address; repeated failures from one address (IPv6: one /64) get `429`.
- Client address: `X-Forwarded-For` counted `TRUSTED_PROXY_HOPS` from the right (1 for Cloud Run, 2 behind an
  external Application Load Balancer, which then must be the only ingress). Rate-limit counters are kept per
  bucket, so churn of per-IP keys cannot evict per-user limits.
- Input: strict schemas with explicit bounds; NaN/Infinity, numeric strings and unknown fields are rejected.
  The 1.5 MiB assessment body is parsed only after authentication and rate limiting, in the threadpool.
- Body size limits are enforced while streaming (413 before parsing; chunked uploads included).
- Errors: fixed messages, no stack traces, no input values, no upstream bodies. Logs are JSON with request id,
  route template, status and latency; tokens, emails, landmarks, request bodies and Gemini prompts/outputs are
  never logged.
- Headers on every response: `nosniff`, `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`,
  `Content-Security-Policy: default-src 'none'; frame-ancestors 'none'`, `Permissions-Policy`,
  `Cache-Control: no-store` (authenticated), HSTS when served over HTTPS. CORS allows only `ALLOWED_ORIGINS`,
  without credentials (bearer tokens, no cookies, so CSRF does not apply).
- Passports: 32-byte random tokens, only `sha256(token)` stored (as the grant id); creating one needs a
  verified email and a sign-in under 10 minutes old; claim binding in a transaction (first verified clinician
  wins, others `403`, revoked/expired `410`); reports never include the email or uid and respect the `include`
  flags. Every clinician call re-checks binding, status and scope, and a clinician sees a shared assessment
  without fields that refer to unshared records (`routineId`, a baseline comparison against an unshared
  baseline). Owners can revoke every share at once (`POST /v1/passports/revoke-all`); revoking deletes the
  share's notes.
- Gemini output is structured, validated against the produced tags and measured values, filtered for
  diagnostic and outcome language, restricted to library exercise names, and replaced by templates on any
  failure. ElevenLabs only speaks catalogued cue texts with allow-listed voices.
- Rate limiting is in memory, per instance: with N instances the effective limit is up to N times the
  configured value. For strict global limits, implement `RateLimitBackend` on a shared store (for example
  Redis/Memorystore) and pass it to `create_app(rate_limit_backend=...)`.
- Account deletion requires a sign-in under 10 minutes old and `{"confirm": "DELETE"}`; it revokes the user's
  passports, releases the shares bound to them as a clinician (deleting their notes; their reviews stay with the
  athlete without any reference to them), deletes Firestore data (recursive), deletes the Firebase Auth user and
  then sweeps once more for data written by requests that raced the deletion. Each step is idempotent.
- Data export is streamed: collections are read page by page, so memory stays bounded.

This reduces common risks; it does not make the service immune to attack. Remaining risks to review before
launch: per-instance rate limits, no Firestore emulator run in CI yet (the store's queries are tested against an
in-memory fake of the client), dependency vulnerability scanning, and hash-pinned installs (`constraints.txt`
pins versions, not hashes).

## Clinician verification (manual)

Clinician access is granted only after a person has checked the applicant's professional registration AND
that the MoveGuard account belongs to the registered person. Register entries are public, so knowing a name and
a registration number proves nothing about who holds the account.

1. The clinician creates a normal MoveGuard account, verifies its email address with the link sent at sign-up,
   and sends their full name, profession, registration number and the account's email address through the
   support channel.
2. The operator checks the registration in the relevant professional body's public register (for example the
   national physiotherapy regulator): the name matches, the registration is current, and it is for the stated
   profession.
3. The operator binds the account to the registered person using contact details taken from the register or
   from the employer's official website, never details the applicant supplied: for example, send a one-time code
   to the practice address or phone listed there and have the applicant send it back from the account's email
   address. The account's address must be that confirmed, verified email address.
4. Look the account up and check `email`, `emailVerified`, `accountCreatedAt` and `providers`:

   ```bash
   .venv/Scripts/python scripts/set_clinician_claims.py show --email <address>
   ```

5. Grant, naming both the uid from step 4 and the confirmed address:

   ```bash
   .venv/Scripts/python scripts/set_clinician_claims.py grant --uid <uid> --email <confirmed address> \
       --profession physiotherapist --verified-by "<operator>" --registration "<body, number>"
   ```

   The script refuses when the account's address differs from `--email`, is not verified, or the account is
   disabled. Otherwise it merges `role: "clinician"`, `clinicianVerified: true` and, with `--profession`,
   `clinicianProfession` into the user's custom claims, revokes their refresh tokens (the role applies at the
   next sign-in) and prints a JSON audit record with the account's identity and a `reverifyBy` date (one year
   on) for the verification register. Re-verify by that date.
6. To remove access: `... set_clinician_claims.py revoke --uid <uid> --verified-by "<operator>"`.

The API treats clinician claims as valid only together with a verified email address (`email_verified` in the
token). The tool is never run automatically and is not reachable through the API. MoveGuard never displays
invented credentials: reviews and assigned routines name the recorded profession ("Your physiotherapist") and
otherwise say "Your clinician" / "Assigned by your clinician".

## Deploy (Cloud Run)

```bash
docker build -f services/api/Dockerfile -t moveguard-api .   # from the repo root (the image needs packages/core/data)
```

The build context is the repository root; `services/api/Dockerfile.dockerignore` admits only the files the image
copies. The base image is an exact Python patch release and `constraints.txt` pins every transitive runtime
dependency (`pip install -r requirements.txt -c constraints.txt`); regenerate it when `requirements.txt` changes
(instructions at its top).

The image runs as a non-root user, listens on `$PORT` (default 8080) with
`uvicorn app.main:app --host 0.0.0.0 --port ${PORT:-8080} --proxy-headers`, and answers `GET /v1/health` for
probes. Behind Cloud Run, `X-Forwarded-For`/`-Proto` are trusted automatically (`K_SERVICE` is set); elsewhere
set `TRUST_PROXY_HEADERS` explicitly. A trained risk model additionally needs `onnxruntime` in the image and
`RISK_MODEL_PATH`.
