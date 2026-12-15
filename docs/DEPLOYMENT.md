# MoveGuard deployment

Status: living document. Architecture: [ARCHITECTURE.md](ARCHITECTURE.md). API contract: [API.md](API.md).

MoveGuard runs as three Google Cloud Run services backed by Firebase Authentication and Cloud Firestore:

| Service | Source | Image | Serves |
|---|---|---|---|
| `moveguard-landing` | `apps/landing` | [`infra/landing.Dockerfile`](../infra/landing.Dockerfile) | Static landing site (nginx) |
| `moveguard-app` | `apps/app` | [`infra/app.Dockerfile`](../infra/app.Dockerfile) | Static web app, MediaPipe runtime and pose models (nginx) |
| `moveguard-api` | `services/api` | `services/api/Dockerfile` | FastAPI service (Firebase Admin SDK, Firestore, Gemini, ElevenLabs) |

Everything under `infra/` and `firebase/` is configuration that the repository's tests check statically. The nginx configuration, Dockerfiles, Cloud Build config and the gcloud scripts have **not** been executed in the development environment (no Docker, nginx, gcloud or Java there). Run them in a staging project first.

## 1. Environments

| Environment | How it runs | Data |
|---|---|---|
| Local development | `npm run dev:landing` (5173), `npm run dev:app` (5174), `uvicorn` (8000); configuration in `.env` and `services/api/.env` | Device-only mode (IndexedDB), or a development Firebase project |
| Local production preview | `node scripts/serve-static.mjs` against a built `dist` folder, or `docker run` of an image | Same as above |
| Staging | Own Google Cloud + Firebase project, deployed with `infra/cloudrun/deploy.*` | Test accounts only |
| Production | Separate Google Cloud + Firebase project | Real users |

Use a separate Firebase project per environment (aliases in [`firebase/.firebaserc.example`](../firebase/.firebaserc.example)) so test data, keys and quotas never mix with production.

## 2. Configuration matrix

**Build-time** values are compiled into the browser bundles. They are public by definition: anyone can read them in the JavaScript. Changing one means rebuilding the image. **Runtime** values are read when a container starts.

| Variable | Used by | When | Visibility | Notes |
|---|---|---|---|---|
| `MOVEGUARD_LANDING_URL` | landing, app | build | public | Absolute URL of the landing site, no trailing slash. Legal pages and "back to site" links use it. |
| `MOVEGUARD_APP_URL` | landing, app | build | public | Absolute URL of the app. Landing CTAs and Risk Passport share links (`${MOVEGUARD_APP_URL}/shared#<token>`) use it. |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | app | build | public | Firebase web config. Identifies the project; it is not a secret. Restrict the key (section 3). |
| `VITE_API_BASE_URL` | app | build | public | API base URL, e.g. `https://api.example.com`. Its origin becomes the CSP `connect-src` origin. |
| `VITE_ENABLE_LOCAL_DEVICE_MODE` | app | build | public | `infra/app.Dockerfile` defaults to `false`, so a misconfigured deployment shows the setup screen instead of silently running device-only. |
| `VITE_SUPPORT_EMAIL` | landing, app | build | public | Optional. Set it only to a real, monitored address; contact UI is hidden when it is empty. |
| `PORT` | nginx | runtime | public | Set by Cloud Run (8080 by default). |
| `API_ORIGIN` | app nginx | runtime | public | Optional override for the CSP `connect-src` API origin. Defaults to the origin of the `VITE_API_BASE_URL` used at build time. Must be `scheme://host[:port]`; anything else stops the container (see `infra/docker/api-origin.envsh`). |
| `FIREBASE_PROJECT_ID` | api | runtime | config | Project whose ID tokens the API accepts. |
| `ALLOWED_ORIGINS` | api | runtime | config | Exact app origin(s), comma-separated, no wildcard. |
| `ENVIRONMENT` | api | runtime | config | `production` on Cloud Run. |
| `GEMINI_API_KEY` | api | runtime | **secret** | Secret Manager only. Without it, explanations use the vetted templates. |
| `ELEVENLABS_API_KEY` | api | runtime | **secret** | Secret Manager only. Without it, `POST /v1/tts` answers `503 not_configured` and `/v1/capabilities` reports no TTS provider. |
| `GEMINI_MODEL`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICES` | api | runtime | config | Non-secret settings; pass them with `API_ENV_FILE` (see [`infra/cloudrun/api.env.example.yaml`](../infra/cloudrun/api.env.example.yaml)). |
| `RISK_MODEL_PATH` | api | runtime | config | Leave unset until a trained, evaluated model exists ([MODEL.md](MODEL.md)). The API then reports the development heuristic honestly. |
| Rate limits, `MAX_BODY_BYTES`, `MAX_ASSESSMENT_BYTES` | api | runtime | config | Defaults in API.md. |
| `GOOGLE_APPLICATION_CREDENTIALS` | api (local only) | runtime | **secret** | Never on Cloud Run: the service uses its runtime service account through Application Default Credentials. |

`services/api/.env.example` is the authoritative list of API settings, including the setting that tells the API to trust `X-Forwarded-For` behind a proxy. Enable that setting on Cloud Run, because Google's front end adds the client IP there and per-IP rate limits need it.

## 3. Firebase project setup

1. Create a Firebase project per environment (or add Firebase to the existing Google Cloud project).
2. **Authentication**
   - Sign-in method: enable **Email/Password**. No other providers are used, so the app's CSP does not allow the Firebase sign-in iframes.
   - Settings > Authorized domains: add every app hostname (the `run.app` host and any custom domain). Remove `localhost` from the production project.
   - Settings > User account management: keep email enumeration protection on. Review the password policy settings available for your project.
3. **Web app**: Project settings > Your apps > add a Web app and copy its config into the `VITE_FIREBASE_*` values.
4. **Restrict the browser API key** (Google Cloud console > APIs & Services > Credentials, the key created for the web app): application restriction "Websites" with the app origin(s); API restrictions limited to Identity Toolkit API and Token Service API. The key is public, but restrictions limit abuse.
5. **Cloud Firestore**: create the `(default)` database in Native mode, in a location close to the Cloud Run region.
6. **Deploy the security rules and indexes** with the Firebase CLI (install it with `npm install -g firebase-tools` or run it through `npx firebase-tools`):

   ```bash
   cd firebase
   cp .firebaserc.example .firebaserc        # put your project ids in it (git-ignored)
   firebase login
   firebase deploy --only firestore:rules,firestore:indexes --project staging
   ```

   Composite indexes build asynchronously (Firebase console > Firestore > Indexes).
7. Turn on point-in-time recovery and scheduled backups (section 10).

What the rules and indexes assume (keep the API aligned with this):

- The client never writes Firestore; every write goes through the API's Admin SDK. Owners may read `users/{uid}/**`; a verified clinician (`role == "clinician"` and `clinicianVerified == true` custom claims) may read `passports/{id}` and `passports/{id}/notes/**` only while `clinicianUid` is theirs, `status == "active"` and `expiresAt` is in the future.
- `expiresAt` on passport documents must be stored as a Firestore **timestamp** (a timezone-aware `datetime` in Python), not an ISO string. ISO strings are the wire format only; a string fails the rule and access is denied.
- Composite indexes: `passports (ownerUid ASC, createdAt DESC)` for `GET /v1/passports` and `passports (clinicianUid ASC, status ASC)` for `GET /v1/clinician/athletes`. Single-field queries (`users/{uid}/assessments` by `createdAt`, `users/{uid}/routineLogs` by `startedAt`) use automatic indexes. No collection-group queries are needed. If the API adds another filter or sort to a query, add the matching composite index; Firestore's error message links to it.
- Field overrides exempt `assessments.replay`, `assessments.features`, `assessments.explanation` and `notes.text` from indexing. They are large and never queried, and exempting them keeps documents well under the per-document index entry limits.

## 4. Clinician verification (manual)

Clinician access is granted by a person, never automatically:

1. The clinician creates a normal MoveGuard account and asks for clinician access through a channel your organisation controls.
2. A named administrator checks the clinician's registration with the professional body or regulator that licenses physiotherapists (or the relevant profession) in their jurisdiction, using the register's own public lookup.
3. Record who verified, when, the registration identifier, the register consulted and a re-check date.
4. From a trusted machine, the administrator runs `services/api/scripts/set_clinician_claims.py` (usage in `services/api/README.md`) to set `role=clinician` and `clinicianVerified=true` for that account. Authenticate with `gcloud auth application-default login` as an account with Firebase Authentication admin rights; avoid downloaded service account keys.
5. Claims reach the clinician's ID token after their next sign-in or token refresh (at most about an hour).
6. To remove access: unset the claims with the same script and revoke the user's refresh tokens. The API verifies tokens with `check_revoked=True`, so revoked sessions stop working at once. Re-verify on the recorded date.

## 5. Cloud Run deployment

Prerequisites: the gcloud CLI, a project with billing, and permission to enable APIs and manage IAM for the one-time setup. The scripts [`infra/cloudrun/deploy.sh`](../infra/cloudrun/deploy.sh) (bash) and [`infra/cloudrun/deploy.ps1`](../infra/cloudrun/deploy.ps1) (PowerShell) run the same documented gcloud commands; read their headers for all variables.

```bash
export PROJECT_ID=my-staging-project REGION=europe-west1
export FIREBASE_API_KEY=... FIREBASE_APP_ID=...      # public web config
./infra/cloudrun/deploy.sh setup     # once: APIs, Artifact Registry, service accounts, IAM, secrets
./infra/cloudrun/deploy.sh build     # Cloud Build: landing, app and api images
./infra/cloudrun/deploy.sh deploy    # api first, then app and landing
./infra/cloudrun/deploy.sh monitor   # once: uptime checks
```

What `setup` creates:

- Artifact Registry Docker repository `moveguard` in `REGION`.
- Service account `moveguard-api` with only `roles/datastore.user` (Firestore read/write) and `roles/firebaseauth.admin` (ID token verification with revocation checks, custom claims, account deletion), plus `roles/secretmanager.secretAccessor` on the two secrets only.
- Service account `moveguard-web` with no roles, for the static sites. Neither service uses the default compute service account.
- Secrets `GEMINI_API_KEY` and `ELEVENLABS_API_KEY`. A version is added only when the variable is set in your shell; the value is passed on standard input and never printed. `deploy` pins each secret to its newest enabled version and leaves out secrets that have no version (the feature stays off).

How images are built: `gcloud builds submit` uploads the repository (minus [`infra/cloudrun/source.gcloudignore`](../infra/cloudrun/source.gcloudignore), which excludes `.env` files, keys, `node_modules` and build output) and runs [`infra/cloudrun/cloudbuild.yaml`](../infra/cloudrun/cloudbuild.yaml). The static images run `npm ci`, download the pose models (`npm run fetch:models`), build with Vite, pre-compress assets, and copy `dist` into `nginxinc/nginx-unprivileged` (non-root, uid 101). The API image is built from `services/api/Dockerfile` with the context in `API_BUILD_CONTEXT` (default `services/api`; use `.` if that Dockerfile needs files outside `services/api`, such as `packages/core/data`).

Service settings applied by `deploy`:

| Service | Identity | CPU / memory | Concurrency | Instances | Timeout | Access |
|---|---|---|---|---|---|---|
| `moveguard-api` | `moveguard-api` | 1 vCPU / 1 GiB, startup CPU boost | 20 | 0 to 10 (`API_MIN_INSTANCES`, `API_MAX_INSTANCES`) | 60 s | ingress all, unauthenticated at the Cloud Run layer |
| `moveguard-app` | `moveguard-web` | 1 vCPU / 256 MiB | 200 | 0 to 5 (`WEB_MAX_INSTANCES`) | 30 s | ingress all, public |
| `moveguard-landing` | `moveguard-web` | 1 vCPU / 256 MiB | 200 | 0 to 5 | 30 s | ingress all, public |

The API is "unauthenticated" only at the Cloud Run layer: browsers call it directly, so Cloud Run IAM cannot be used, and the API itself verifies a Firebase ID token on every protected request and rate-limits per user and per IP. Set `API_MIN_INSTANCES=1` if cold starts are a problem.

After a deploy:

```bash
curl -fsS "$API_URL/v1/health"                                  # {"status":"ok",...}
curl -sI "$APP_URL/" | grep -iE 'content-security-policy|strict-transport-security'
```

Then sign up with a test account, run a camera assessment, and check the browser console for CSP violations (one expected entry, see section 7).

Rollback: `gcloud run services update-traffic SERVICE --region REGION --to-revisions REVISION=100`. For a gradual rollout deploy with `--no-traffic` and move traffic with `update-traffic`.

## 6. Custom domains and matching origins

Cloud Run gives every service a deterministic URL, `https://SERVICE-PROJECT_NUMBER.REGION.run.app`, which the scripts use by default. For your own domains, either use Cloud Run domain mappings (where available) or, for production, a global external Application Load Balancer with serverless network endpoint groups (managed certificates, optional Cloud Armor).

These values must agree, or sign-in, API calls or links break:

| Setting | Must equal | Where |
|---|---|---|
| `MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL` | The public URLs of the two sites | Build args of **both** static images. Rebuild both after a change. |
| `VITE_API_BASE_URL` | The public API URL | App build arg. Its origin automatically becomes the CSP `connect-src` entry. |
| `API_ORIGIN` (optional) | Origin the browser uses to reach the API | App container env, only if it differs from the build-time URL. |
| `ALLOWED_ORIGINS` | The app origin(s), exactly (scheme, host, port; no trailing slash) | API env (`deploy` defaults it to `APP_URL`). |
| Firebase Authorized domains | The app hostname(s) | Firebase console > Authentication > Settings. |
| Browser API key website restrictions | The app origin(s) | Google Cloud console > Credentials. |

After moving to custom domains: set `LANDING_URL`, `APP_URL` and `API_URL`, run `build` and `deploy` again, update the two console settings above, then re-check the CSP header and a sign-in.

## 7. Security headers and Content-Security-Policy

Single source of truth: [`infra/security-headers.json`](../infra/security-headers.json). [`infra/render-nginx.mjs`](../infra/render-nginx.mjs) generates [`infra/nginx/landing.conf.template`](../infra/nginx/landing.conf.template) and [`infra/nginx/app.conf.template`](../infra/nginx/app.conf.template) from it, and [`scripts/serve-static.mjs`](../scripts/serve-static.mjs) sends the same headers locally. To change a header:

```bash
# edit infra/security-headers.json, then
node infra/render-nginx.mjs
npx vitest run --config infra/vitest.config.ts     # policy checks + templates up to date
```

| Header | Landing | App |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` | Same, plus `script-src 'wasm-unsafe-eval'`, `connect-src` the API origin, `https://identitytoolkit.googleapis.com` and `https://securetoken.googleapis.com`, and `media-src 'self' blob:` |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | `camera=(self), microphone=(self), geolocation=()` |
| `X-Content-Type-Options` | `nosniff` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | same |
| `X-Frame-Options` | `DENY` | `DENY` |
| `Cross-Origin-Opener-Policy` | `same-origin` | same |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains`, only when the request arrived over HTTPS | same |

Notes and trade-offs:

- **No inline scripts.** The pre-paint theme script is the external `public/theme-init.js`. Do not add inline `<script>` blocks or event-handler attributes to `index.html`; they would be blocked.
- **`style-src 'unsafe-inline'`** is kept because some code paths need inline styles that CSP can block: `style=""` attributes in served markup (for example the `<noscript>` message) and libraries that insert `<style>` elements. React `style` props and anime.js write through the CSSOM, which CSP does not block. The risk is CSS injection, which would require an attacker to inject markup first. React escapes output, and `img-src`, `font-src` and `connect-src` are limited to our own origins, which limits CSS-based exfiltration. Moving to nonces or hashes would remove the allowance.
- **`'wasm-unsafe-eval'`** is allowed only for the app, because MediaPipe compiles its WebAssembly runtime. `'unsafe-eval'` is never allowed. This was checked in headless Chrome: the Pose Landmarker loaded the self-hosted runtime and the lite model, and ran detection under the app CSP.
- **MediaPipe telemetry is blocked on purpose.** `@mediapipe/tasks-vision` 1.4.0 tries to POST usage logs to `https://odml.pa.googleapis.com/v1/log`. The app CSP blocks this, so the browser makes no network calls beyond our origin, our API and Firebase Auth. Expect one CSP console error each time a MediaPipe task is created. Do not add that origin to `connect-src`.
- **Firebase Auth** uses only its REST endpoints for email and password sign-in. Popup or redirect sign-in providers would need extra `frame-src`/`connect-src` entries and a CSP review.
- **HSTS** is sent only when Cloud Run reports HTTPS (`X-Forwarded-Proto: https`); browsers ignore it over plain HTTP anyway. `includeSubDomains` makes browsers use HTTPS for every subdomain of the site's domain, so remove it if that domain has HTTP-only subdomains. `preload` is not set; adding a domain to the browser preload lists is a separate, hard-to-reverse decision.
- **Caching**: `/assets/*` (content-hashed) is cached for a year as immutable. Everything else, including `index.html`, `theme-init.js`, the WASM runtime and the models, is `no-cache` (revalidated with ETags). Error responses carry no long-lived cache headers. Missing files under `/assets/`, `/mediapipe/`, `/models/` and any `*.wasm` return 404 instead of the SPA shell. Hidden files (`/.env`, `/.git/...`) always return 404.
- **`upgrade-insecure-requests`** does not affect `http://localhost` previews in Chromium (checked with `serve-static`). If another browser upgrades localhost requests during a local preview, use Chromium for local CSP checks.
- The API sets its own headers in middleware (`services/api`).

Test a production build under the real headers before deploying:

```bash
npm run build:landing
node scripts/serve-static.mjs --app landing --dir apps/landing/dist --port 4190
npm run build:app
node scripts/serve-static.mjs --app app --dir apps/app/dist --port 4190 --api-origin http://localhost:8000
```

## 8. Key rotation

- **Gemini and ElevenLabs keys**: create a new key with the provider, add it as a new secret version (`printf '%s' "$NEW_KEY" | gcloud secrets versions add GEMINI_API_KEY --data-file=-`), run `deploy` (it pins the newest enabled version), verify, then disable the old version and revoke the old key at the provider. Destroy the disabled version after a grace period.
- **Firebase browser API key**: not a secret, but rotate it if it is abused. Create a new restricted key, rebuild and deploy the app with it, then delete the old key.
- **Service accounts**: Cloud Run services use their runtime identities, so there are no key files to rotate. Delete any service account key that was created for local development; use `gcloud auth application-default login` instead.
- **User sessions**: revoke a user's refresh tokens (Firebase Admin SDK) or disable the user (Firebase console) after a suspected account compromise. Account deletion through the API deletes the Firebase Auth user, which ends its sessions.
- **Risk Passport tokens**: only `sha256(token)` is stored. Owners revoke grants in the app; revoked or expired grants stop working immediately.

## 9. Logging and monitoring

- **API logs**: structured JSON on stdout (severity, request id, route, status, latency). Tokens, emails, landmark payloads and Gemini prompts or outputs are never logged.
- **Static sites**: nginx writes JSON access logs with severity, method, path (without the query string), status, size and latency. Client IPs and user agents are not logged by nginx; Cloud Run's own request log records them.
- **Retention**: Cloud Logging keeps the `_Default` bucket for 30 days unless configured otherwise. Align it with the privacy policy.
- **Uptime checks** (`deploy.sh monitor`): `GET /v1/health` on the API, `GET /` on the app and landing site, every 5 minutes.
- **Alert policies** (Monitoring > Alerting; attach notification channels your team owns). Suggested starting points, to tune against real traffic:
  1. API 5xx ratio above 2 % for 5 minutes.
  2. API p95 latency above 2 s for 10 minutes (`POST /v1/assessments` is the slowest route).
  3. Any uptime check failing from two or more regions for 5 minutes.
  4. Instance count at the configured maximum for 15 minutes (capacity).
  5. Log-based alert on container start failures, for example `moveguard: API_ORIGIN` messages or API startup errors.

  Example PromQL for the first two (check the metric and label names in Metrics Explorer before relying on them):

  ```promql
  sum(rate(run_googleapis_com:request_count{monitored_resource="cloud_run_revision",service_name="moveguard-api",response_code_class="5xx"}[5m]))
    / sum(rate(run_googleapis_com:request_count{monitored_resource="cloud_run_revision",service_name="moveguard-api"}[5m])) > 0.02

  histogram_quantile(0.95, sum by (le) (rate(run_googleapis_com:request_latencies_bucket{monitored_resource="cloud_run_revision",service_name="moveguard-api"}[5m]))) > 2000
  ```
- **Budget alerts**: set a billing budget with alerts for the project. Gemini and ElevenLabs usage is billed by the providers separately.

## 10. Backups and recovery

- **Point-in-time recovery** (7-day window): `gcloud firestore databases update --database='(default)' --enable-pitr`.
- **Scheduled backups**: `gcloud firestore backups schedules create --database='(default)' --recurrence=daily --retention=14d`. Alternatively schedule managed exports to a Cloud Storage bucket (`gcloud firestore export gs://BUCKET/PATH`).
- **Restore** goes into a new database: `gcloud firestore databases restore --source-backup=projects/PROJECT/locations/LOCATION/backups/BACKUP_ID --destination-database=restored`. Point a staging API at it to verify, then copy back or switch over. Practise a restore before you need one.
- **Deletion and backups**: data a user deletes remains in backups until they expire (14 days with the schedule above). State this retention in the privacy policy.
- Firebase Authentication users are not part of Firestore backups. `firebase auth:export` can export them; the export contains password hashes, so treat it as a secret.

## 11. Incident basics

1. **Detect**: alerts, uptime checks, user reports.
2. **Triage**: decide severity and name one incident lead. Keep a timeline.
3. **Contain**, depending on the case:
   - Leaked provider key: disable the secret version, revoke the key at the provider, redeploy. Without the Gemini key explanations use the templates; without the ElevenLabs key the API reports TTS as not configured.
   - API abuse: lower rate limits or `--max-instances`; add Cloud Armor rules if you use a load balancer.
   - Compromised account: disable the user in the Firebase console and revoke refresh tokens.
   - Clinician misuse: unset the clinician claims, revoke tokens, and have the affected owners revoke their passports (or revoke them through the API).
   - Suspected data exposure: preserve logs, establish what data and which users were affected, and follow the breach-notification obligations that apply to your organisation and jurisdiction.
4. **Recover**: roll back (section 5) or fix forward; restore data from PITR or backups if needed.
5. **Review**: blameless write-up, then follow-up actions.

## 12. Firestore rules tests

[`firebase/tests/rules.test.ts`](../firebase/tests/rules.test.ts) checks owner reads, cross-user denial, denial of every client write, and the clinician cases (bound, active, expired, revoked, other clinician, unclaimed, unverified or malformed claims, string `expiresAt`) against the Firestore emulator. The emulator needs Java and firebase-tools:

```bash
npx firebase-tools emulators:exec --config firebase/firebase.json --only firestore \
  --project demo-moveguard "npx vitest run --config firebase/vitest.config.ts"
```

Without an emulator, the suite reports those tests as skipped and runs only the static checks in `firebase/tests/rules-static.test.ts`. Set `MG_REQUIRE_FIRESTORE_EMULATOR=1` in CI to make a missing emulator fail the run. The emulator tests were written but not executed in the development environment, which has no Java.

## Known gaps

- Not executed here: Docker builds, nginx with the generated templates, Cloud Build, the gcloud scripts, and the Firestore emulator tests. Run all of them in staging first.
- The API's in-memory rate limiter is per instance, so the effective limit grows with the instance count (see `services/api`).
- `style-src 'unsafe-inline'` remains (section 7).
- Uptime-check flags and the PromQL examples depend on the gcloud and Cloud Monitoring versions; check them when you first run them.
