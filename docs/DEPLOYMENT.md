# MoveGuard deployment

Status: living document. Architecture: [ARCHITECTURE.md](ARCHITECTURE.md). API contract: [API.md](API.md).

The live deployment runs on **Vercel in device-only mode** (no accounts, data stays in the browser): see [section 13](#13-vercel-live-device-only-deployment). The rest of this document describes the cloud-mode deployment, which exists in code but is not deployed.

In cloud mode, MoveGuard runs as three Google Cloud Run services backed by Firebase Authentication and Cloud Firestore:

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
| `MOVEGUARD_LANDING_URL` | landing, app | build | public | Absolute URL of the landing site, no trailing slash. Legal pages and "back to site" links use it, and so do the canonical and social-preview tags the landing build writes into its HTML. Without it the build falls back to `http://localhost:5173`, so always set it for a deployment. |
| `MOVEGUARD_APP_URL` | landing, app | build | public | Absolute URL of the app. Landing CTAs and Risk Passport share links (`${MOVEGUARD_APP_URL}/shared#<token>`) use it, and so do the app's `og:url`, `og:image` and `twitter:image` tags. Without it the build falls back to `http://localhost:5174`. |
| `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_APP_ID` | app | build | public | Firebase web config. Identifies the project; it is not a secret. Restrict the key (section 3). |
| `VITE_API_BASE_URL` | app | build | public | API base URL, e.g. `https://api.example.com`. Its origin becomes the CSP `connect-src` origin. |
| `VITE_ENABLE_LOCAL_DEVICE_MODE` | app | build | public | `infra/app.Dockerfile` defaults to `false`, so a misconfigured deployment shows the setup screen instead of silently running device-only. |
| `VITE_SUPPORT_EMAIL` | landing, app | build | public | Optional. Set it only to a real, monitored address; contact UI is hidden when it is empty. |
| `VITE_VERCEL_ANALYTICS` | landing, app | build | public | `true` only for builds deployed to Vercel (`scripts/deploy-vercel.mjs` sets it): it turns on Vercel Web Analytics, whose script only Vercel serves. Leave it unset for Cloud Run images and local previews. |
| `PORT` | nginx | runtime | public | Set by Cloud Run (8080 by default). |
| `API_ORIGIN` | app nginx | runtime | public | Optional override for the CSP `connect-src` API origin. Defaults to the origin of the `VITE_API_BASE_URL` used at build time. Must be `scheme://host[:port]`; anything else stops the container (see `infra/docker/api-origin.envsh`). |
| `FIREBASE_PROJECT_ID` | api | runtime | config | Project whose ID tokens the API accepts. |
| `ALLOWED_ORIGINS` | api | runtime | config | Exact app origin(s), comma-separated, no wildcard. Required by the deploy scripts, which have no default for it. |
| `TRUSTED_PROXY_HOPS` | api | runtime | config | Set by the deploy scripts: `1`, or `2` with `API_BEHIND_LOAD_BALANCER=true` (section 6). |
| `ENVIRONMENT` | api | runtime | config | `production` on Cloud Run. |
| `GEMINI_API_KEY` | api | runtime | **secret** | Secret Manager only. Without it, explanations use the vetted templates. |
| `ELEVENLABS_API_KEY` | api | runtime | **secret** | Secret Manager only. Without it, `POST /v1/tts` answers `503 not_configured` and `/v1/capabilities` reports no TTS provider. |
| `GEMINI_MODEL`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICES` | api | runtime | config | Non-secret settings; pass them with `API_ENV_FILE` (see [`infra/cloudrun/api.env.example.yaml`](../infra/cloudrun/api.env.example.yaml)). |
| `RISK_MODEL_PATH` | api | runtime | config | Leave unset until a trained, evaluated model exists ([MODEL.md](MODEL.md)). The API then reports the development heuristic honestly. |
| Rate limits, `MAX_BODY_BYTES`, `MAX_ASSESSMENT_BYTES` | api | runtime | config | Defaults in API.md. |
| `GOOGLE_APPLICATION_CREDENTIALS` | api (local only) | runtime | **secret** | Never on Cloud Run: the service uses its runtime service account through Application Default Credentials. |

`services/api/.env.example` is the authoritative list of API settings. On Cloud Run the API trusts `X-Forwarded-For` automatically (`TRUST_PROXY_HEADERS` overrides the detection), because Google's front end adds the client IP there and per-IP rate limits need it; `TRUSTED_PROXY_HOPS` says how many proxies in front of the API append to that header.

**What the static builds write.** The landing build writes `privacy.html`, `terms.html` and `404.html` next to `index.html`, each with its own title, description, robots tag and social-preview tags, with absolute URLs built from `MOVEGUARD_LANDING_URL`. Its icons and `site.webmanifest` are committed files in `apps/landing/public` and are copied into the build. To change the icons or the social card, render the dev-only page `apps/landing/og.html` (`?icon`, `?icon=192` and `?icon=512` give the square icons; the capture commands are in its header), save the PNGs to `apps/landing/public` and copy the PNG icons to `apps/app/public` as well. The app's `index.html` gets absolute `og:url`, `og:image` and `twitter:image` from `MOVEGUARD_APP_URL` (`apps/app/vite.config.ts`, image `apps/app/public/og-image.png`).

## 3. Firebase project setup

1. Create a Firebase project per environment (or add Firebase to the existing Google Cloud project).
2. **Authentication**
   - Sign-in method: enable **Email/Password**. No other providers are used, so the app's CSP does not allow the Firebase sign-in iframes.
   - Settings > Authorized domains: add every app hostname (the `run.app` host and any custom domain). Remove `localhost` from the production project.
   - Settings > User account management: keep email enumeration protection on. Review the password policy settings available for your project.
3. **Web app**: Project settings > Your apps > add a Web app and copy its config into the `VITE_FIREBASE_*` values.
4. **Restrict the browser API key** (Google Cloud console > APIs & Services > Credentials, the key created for the web app): application restriction "Websites" with the app origin(s); API restrictions limited to Identity Toolkit API and Token Service API. The key is public, but restrictions limit abuse.
5. **Cloud Firestore**: create the `(default)` database in Native mode, in a location close to the Cloud Run region. Choose **production mode** (deny all client access). Never use test mode: it lets anyone read and write until other rules are deployed.
6. **Deploy the security rules and indexes** with the Firebase CLI, from the repository root, once for every project alias (environment) in `firebase/.firebaserc`:

   ```bash
   cp firebase/.firebaserc.example firebase/.firebaserc    # put your project ids in it (git-ignored)
   npx firebase-tools login
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --config firebase/firebase.json --project staging
   npx firebase-tools deploy --only firestore:rules,firestore:indexes --config firebase/firebase.json --project production
   ```

   Composite indexes build asynchronously (Firebase console > Firestore > Indexes). The Cloud Run `deploy` step refuses to deploy the API until the live rules match `firebase/firestore.rules` (section 5).
7. Turn on point-in-time recovery and scheduled backups (section 10).

What the rules and indexes assume (keep the API aligned with this):

- No client reads or writes Firestore. `firebase/firestore.rules` is a single recursive rule that denies every client read and write, including collections added later. The API performs every read and write with the Admin SDK (which bypasses the rules) after its own checks, so revoking or disabling an account takes effect at once and no direct read skips the API's rate limits or response projections.
- Timestamps (`createdAt`, `expiresAt`, `claimedAt`, …) are stored as ISO-8601 UTC strings with millisecond precision, which sort in time order; the API compares them as strings.
- Composite indexes (`firebase/firestore.indexes.json`):

  | Collection | Fields | Used by |
  |---|---|---|
  | `passports` | `ownerUid` ASC, `createdAt` DESC | the owner's shares, newest first (`GET /v1/passports`, pruning, export, `revoke-all`, account deletion) |
  | `passports` | `ownerUid` ASC, `status` ASC, `expiresAt` ASC | counting the owner's active shares (the cap of 20) |
  | `passports` | `clinicianUid` ASC, `status` ASC, `expiresAt` ASC | `GET /v1/clinician/athletes` |
  | `reviews` | `assessmentId` ASC, `createdAt` DESC | the reviews of the assessments in a passport report |

  Single-field queries (`users/{uid}/assessments` by `createdAt`, `users/{uid}/routineLogs` by `startedAt`) use automatic indexes. No collection-group queries are needed. If the API adds another filter or sort to a query, add the matching composite index; Firestore's error message links to it.
- Field overrides exempt `assessments.record` (the stored `AssessmentRecord`), `replay.data` (the compressed replay chunks) and `notes.text` from indexing. They are large and never queried, and exempting them keeps documents well under the per-document index entry limits.

## 4. Clinician verification (manual)

Clinician access is granted by a person, never automatically:

1. The clinician creates a normal MoveGuard account, verifies its email address with the link sent at sign-up, and asks for clinician access through a channel your organisation controls.
2. A named administrator checks the clinician's registration with the professional body or regulator that licenses physiotherapists (or the relevant profession) in their jurisdiction, using the register's own public lookup, and confirms the account's email address with the clinician through contact details taken from the register (never details the applicant supplied).
3. Record who verified, when, the registration identifier, the register consulted and a re-check date.
4. From a trusted machine, the administrator runs `services/api/scripts/set_clinician_claims.py` (usage in its header and in `services/api/README.md`). Authenticate with `gcloud auth application-default login` as an account with Firebase Authentication admin rights; avoid downloaded service account keys.
   1. `show --email <address>` looks the account up: uid, whether the email address is verified, whether the account is disabled, sign-in providers, creation and last sign-in dates.
   2. `grant --uid <uid> --email <confirmed address> --verified-by "<operator>" --registration "<body and number>" [--profession <id>]` sets `role=clinician` and `clinicianVerified=true` (and `clinicianProfession` when given) on exactly that account. It refuses when the account's address differs from the confirmed one, is not verified, or the account is disabled. Without `--profession`, athletes see "Your clinician".
   3. Store the JSON audit record the script prints (identity, operator, registration, time and a re-verification date one year later) in your clinician verification register.
5. The script revokes the account's refresh tokens after every change, so the clinician signs in again and the new claims apply at once. The API grants the clinician role only when the ID token also shows a verified email address (`email_verified`).
6. To remove access: `revoke --uid <uid> --verified-by "<operator>"` unsets the claims and revokes the refresh tokens. The API verifies tokens with `check_revoked=True`, so revoked sessions stop working at once. Re-verify on the recorded date.

## 5. Cloud Run deployment

Prerequisites: the gcloud CLI, a project with billing, and permission to enable APIs and manage IAM for the one-time setup. The scripts [`infra/cloudrun/deploy.sh`](../infra/cloudrun/deploy.sh) (bash) and [`infra/cloudrun/deploy.ps1`](../infra/cloudrun/deploy.ps1) (PowerShell) run the same documented gcloud commands; read their headers for all variables.

```bash
export PROJECT_ID=my-staging-project REGION=europe-west1
export FIREBASE_API_KEY=... FIREBASE_APP_ID=...      # public web config
export ALLOWED_ORIGINS=https://moveguard-app-PROJECT_NUMBER.REGION.run.app   # exact app origin(s); required by deploy
./infra/cloudrun/deploy.sh setup     # once: APIs, Artifact Registry, service accounts, IAM, secrets
# then section 3, steps 5 and 6: Firestore database in production mode, rules and indexes
./infra/cloudrun/deploy.sh build     # Cloud Build: landing, app and api images
./infra/cloudrun/deploy.sh deploy    # rules preflight, then api, then app and landing
./infra/cloudrun/deploy.sh monitor   # once: uptime checks
```

What `setup` creates:

- Artifact Registry Docker repository `moveguard` in `REGION`.
- Service account `moveguard-api` with only `roles/datastore.user` (Firestore read/write), the custom role `moveguardApiAuthUsers` (`firebaseauth.users.get` for the revocation check when verifying ID tokens, `firebaseauth.users.delete` for `DELETE /v1/me`) and `roles/secretmanager.secretAccessor` on the two secrets only. The API's identity therefore cannot set custom claims or change sign-in settings; clinician claims are set by an operator with their own credentials (section 4). `setup` also removes the `roles/firebaseauth.admin` binding that earlier versions of the script granted.
- Service account `moveguard-web` with no roles, for the static sites. Neither service uses the default compute service account.
- Secrets `GEMINI_API_KEY` and `ELEVENLABS_API_KEY`. A version is added only when the variable is set in your shell; the value is passed on standard input and never printed. `deploy` pins each secret to its newest enabled version and leaves out secrets that have no version (the feature stays off).

How images are built: `gcloud builds submit` uploads the repository (minus [`infra/cloudrun/source.gcloudignore`](../infra/cloudrun/source.gcloudignore), which excludes `.env` files, keys, `node_modules` and build output) and runs [`infra/cloudrun/cloudbuild.yaml`](../infra/cloudrun/cloudbuild.yaml). The static images run `npm ci`, download the pose models (`npm run fetch:models`), build with Vite, pre-compress assets, and copy `dist` into `nginxinc/nginx-unprivileged` (non-root, uid 101). Build inputs are pinned:

- **Base images** (`NODE_IMAGE`, `NGINX_IMAGE` in `infra/*.Dockerfile`) by multi-platform digest. The tag in front of the digest only documents what was pinned. To update, run `docker buildx imagetools inspect node:24-slim` (and the same for the nginx image), copy the index digest, rebuild and test. These two Dockerfiles have no `# syntax=` line, so no Dockerfile frontend image is pulled.
- **Pose models**: [`scripts/fetch-models.mjs`](../scripts/fetch-models.mjs) pins each model to the SHA-256 of the copy committed in `apps/app/public/models`, the file the app was tested with. A download with other content fails the build and nothing is written. The lite model comes from MediaPipe's versioned path (`/float16/1/`). For the full model only `latest` serves the tested file (version 1 is an older model), so the digest is what pins it. To change a model on purpose: download it, test the app, commit it and update the URL and digest.
- **API image**: built from `services/api/Dockerfile` with the repository root as context (`API_BUILD_CONTEXT`, default `.`), because the image copies `packages/core/data`. BuildKit (`DOCKER_BUILDKIT=1` in `cloudbuild.yaml`) reads `services/api/Dockerfile.dockerignore` instead of the root `.dockerignore` for this Dockerfile; it admits only `services/api/requirements.txt`, `services/api/constraints.txt`, `services/api/app` and `packages/core/data`. The base image is an exact patch release (`PYTHON_IMAGE`, `python:3.13.3-slim-bookworm`, the version the test suite runs on); add its digest for byte-for-byte rebuilds. Unlike the static images' Dockerfiles, this one starts with a `# syntax=docker/dockerfile:1.7` line, so its build pulls that Dockerfile frontend image. `pip install -r requirements.txt -c constraints.txt` installs the top-level packages pinned in `requirements.txt` and the 50 transitive runtime packages pinned in [`services/api/constraints.txt`](../services/api/constraints.txt). Regenerate the constraints after changing `requirements.txt` (instructions in the file); `uvloop` is not pinned yet and there are no hashes.

**Preflight checks in `deploy`.** Before anything is deployed, [`infra/cloudrun/check-firestore-rules.mjs`](../infra/cloudrun/check-firestore-rules.mjs) compares the live Cloud Firestore ruleset of `FIREBASE_PROJECT_ID` with `firebase/firestore.rules` through the Firebase Rules API (with your gcloud access token) and stops the deploy unless they match, so the API never goes live on a database left in test mode or with any other ruleset. It needs `node` and an account that may read the rules (for example `roles/firebaserules.viewer`). `deploy` also stops when `ALLOWED_ORIGINS` is not set: there is no default, so the API never trusts an origin nobody chose. An `API_ENV_FILE` may not set `ENVIRONMENT`, `FIREBASE_PROJECT_ID`, `ALLOWED_ORIGINS`, `TRUSTED_PROXY_HOPS` or any `*_EMULATOR_HOST` variable, and the API itself refuses to start in production while a Firebase emulator variable is set.

Service settings applied by `deploy`:

| Service | Identity | CPU / memory | Concurrency | Instances | Timeout | Access |
|---|---|---|---|---|---|---|
| `moveguard-api` | `moveguard-api` | 1 vCPU / 1 GiB, startup CPU boost | 20 | 0 to 10 (`API_MIN_INSTANCES`, `API_MAX_INSTANCES`) | 60 s | ingress all (`internal-and-cloud-load-balancing` with `API_BEHIND_LOAD_BALANCER=true`, section 6), unauthenticated at the Cloud Run layer |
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

**API behind a load balancer.** Deploy with `API_BEHIND_LOAD_BALANCER=true` and `API_URL` set to the load balancer's HTTPS URL (the scripts stop without it). The API's ingress then becomes `internal-and-cloud-load-balancing`, so its `run.app` URL refuses direct requests, and the API counts two `X-Forwarded-For` hops (`TRUSTED_PROXY_HOPS=2`) to find the client address for its per-IP limits. Use two hops only together with that ingress: a caller that could reach Cloud Run directly could otherwise prepend an address of its choice and pick its own rate-limit key. The API's rate limits are kept per instance, so consider Cloud Armor rules on the load balancer (for example rate-based bans) as a shared first line.

These values must agree, or sign-in, API calls or links break:

| Setting | Must equal | Where |
|---|---|---|
| `MOVEGUARD_LANDING_URL`, `MOVEGUARD_APP_URL` | The public URLs of the two sites | Build args of **both** static images. Rebuild both after a change. |
| `VITE_API_BASE_URL` | The public API URL | App build arg. Its origin automatically becomes the CSP `connect-src` entry. |
| `API_ORIGIN` (optional) | Origin the browser uses to reach the API | App container env, only if it differs from the build-time URL. |
| `ALLOWED_ORIGINS` | The app origin(s), exactly (scheme, host, port; no trailing slash) | API env, set by `deploy` from your shell (required; no default). |
| Firebase Authorized domains | The app hostname(s) | Firebase console > Authentication > Settings. |
| Browser API key website restrictions | The app origin(s) | Google Cloud console > Credentials. |

After moving to custom domains: set `LANDING_URL`, `APP_URL`, `API_URL` and `ALLOWED_ORIGINS`, run `build` and `deploy` again, update the two console settings above, then re-check the CSP header and a sign-in.

## 7. Security headers and Content-Security-Policy

Single source of truth: [`infra/security-headers.json`](../infra/security-headers.json), with the routing rules (client routes, cache rules, 404s) in [`infra/headers.mjs`](../infra/headers.mjs). Three consumers are derived from them:

- [`infra/render-nginx.mjs`](../infra/render-nginx.mjs) generates [`infra/nginx/landing.conf.template`](../infra/nginx/landing.conf.template) and [`infra/nginx/app.conf.template`](../infra/nginx/app.conf.template) (Cloud Run).
- [`infra/render-vercel.mjs`](../infra/render-vercel.mjs) generates the Vercel configuration of both sites, including the committed [`apps/app/vercel.json`](../apps/app/vercel.json) (section 13).
- [`scripts/serve-static.mjs`](../scripts/serve-static.mjs) sends the same headers locally.

The infra tests compare all three with the policy. To change a header:

```bash
# edit infra/security-headers.json, then
node infra/render-nginx.mjs
node infra/render-vercel.mjs
npx vitest run --config infra/vitest.config.ts     # policy checks + generated files up to date
```

| Header | Landing | App |
|---|---|---|
| `Content-Security-Policy` | `default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; font-src 'self'; connect-src 'self'; worker-src 'self' blob:; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests` | Same, plus `script-src 'wasm-unsafe-eval'` and `media-src 'self' blob:`. In cloud mode, `connect-src` also lists the API origin, `https://identitytoolkit.googleapis.com` and `https://securetoken.googleapis.com`. Without an API origin (device-only: Vercel, `serve-static` without `--api-origin`), `connect-src` is `'self'` only |
| `Permissions-Policy` | `camera=(), microphone=(), geolocation=()` | `camera=(self), microphone=(self), geolocation=()` |
| `X-Content-Type-Options` | `nosniff` | `nosniff` |
| `Referrer-Policy` | `strict-origin-when-cross-origin` | same |
| `X-Frame-Options` | `DENY` | `DENY` |
| `Cross-Origin-Opener-Policy` | `same-origin` | same |
| `Cross-Origin-Resource-Policy` | `same-origin`; `cross-origin` for `/og-image.png` | same |
| `Strict-Transport-Security` | `max-age=63072000; includeSubDomains`, only when the request arrived over HTTPS | same |

Notes and trade-offs:

- **No inline scripts.** The pre-paint theme script is the external `public/theme-init.js`. Do not add inline `<script>` blocks or event-handler attributes to `index.html`; they would be blocked.
- **`style-src 'unsafe-inline'`** is kept because some code paths need inline styles that CSP can block: `style=""` attributes in served markup (for example the `<noscript>` message) and libraries that insert `<style>` elements. React `style` props and anime.js write through the CSSOM, which CSP does not block. The risk is CSS injection, which would require an attacker to inject markup first. React escapes output, and `img-src`, `font-src` and `connect-src` are limited to our own origins, which limits CSS-based exfiltration. Moving to nonces or hashes would remove the allowance.
- **`'wasm-unsafe-eval'`** is allowed only for the app, because MediaPipe compiles its WebAssembly runtime. `'unsafe-eval'` is never allowed. This was checked in headless Chrome: the Pose Landmarker loaded the self-hosted runtime and the lite model, and ran detection under the app CSP.
- **MediaPipe telemetry is blocked on purpose.** `@mediapipe/tasks-vision` 1.4.0 tries to POST usage logs to `https://odml.pa.googleapis.com/v1/log`. The app CSP blocks this, so the browser makes no network calls beyond our origin, our API and Firebase Auth. Expect one CSP console error each time a MediaPipe task is created. Do not add that origin to `connect-src`.
- **Firebase Auth** uses only its REST endpoints for email and password sign-in. Popup or redirect sign-in providers would need extra `frame-src`/`connect-src` entries and a CSP review. Its two origins are listed as `cloudOnlySources` in `security-headers.json` and are left out whenever there is no API origin. A device-only build never loads the Firebase SDK: `loadFirebase()` returns before its dynamic import when no Firebase config was built in. Leaving them out matters because these endpoints accept any project's API key, so after a script injection they would be a way to send data out. The device-only policy, without `data:` or `blob:` in `connect-src` and without `data:` in `media-src`, was checked in headless Chrome against a production build: the app pages loaded, and the Pose Landmarker ran with the GPU and CPU delegates. The only blocked requests were MediaPipe's telemetry, and no request left the origin.
- **Cross-Origin-Resource-Policy: same-origin** stops other sites from embedding the static files (images, scripts, models) in their pages. Neither site loads resources from the other one; they only link to each other. Each site's social preview image (`/og-image.png`, listed in `crossOriginResourcePaths`) is sent with `cross-origin` so other sites can show it.
- **HSTS** is sent only when Cloud Run reports HTTPS (`X-Forwarded-Proto: https`); browsers ignore it over plain HTTP anyway. `includeSubDomains` makes browsers use HTTPS for every subdomain of the site's domain, so remove it if that domain has HTTP-only subdomains. `preload` is not set; adding a domain to the browser preload lists is a separate, hard-to-reverse decision.
- **Caching**: `/assets/*` (content-hashed) is cached for a year as immutable. Everything else, including `index.html`, `theme-init.js`, the WASM runtime, the models and the voice cues, is `no-cache` (revalidated with ETags), on Vercel too. Error responses carry no long-lived cache headers.
- **Real 404s**: only the client routes (`CLIENT_ROUTES` in `infra/headers.mjs`, kept equal to the routes in both `App.tsx` files by a test) are answered with the SPA shell and status 200. A route with a pre-rendered page of its own (the landing build writes `privacy.html` and `terms.html`) gets that page. Any other path that is not a file gets status 404. Its body is the build's own `404.html` (the landing build writes a noindex page), or the SPA shell for the app, which then renders its not-found page. Missing files under `/assets/`, `/mediapipe/`, `/models/` and any `*.wasm` get a plain 404 instead.
- **Hidden files** (`/.env`, `/.git/...`) always return 404. `serve-static` also checks each file's real path, so a link, a junction or a Windows 8.3 short name (`/ENV~1.LOC` for `.env.local`) cannot reach one. Deployments to Vercel never include dotfiles.
- **`serve-static` answers only requests addressed to `localhost`, an IP address or the `--host` name** (others get 403), so a web page cannot read a local preview through DNS rebinding.
- **`upgrade-insecure-requests`** does not affect `http://localhost` previews in Chromium (checked with `serve-static`). If another browser upgrades localhost requests during a local preview, use Chromium for local CSP checks.
- The API sets its own headers in middleware (`services/api`).

Test a production build under the real headers before deploying (leave out `--api-origin` for a device-only build):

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
   - Compromised account: disable the user in the Firebase console and revoke refresh tokens. Revoke the account's shares too: they stay valid until revoked, and a password change does not end them. `POST /v1/passports/revoke-all` ends every share of the signed-in owner at once (for example once the owner has recovered the account). There is no operator tool for this yet.
   - Clinician misuse: run the claims script's `revoke` (it unsets the claims and revokes the refresh tokens), and have the affected owners revoke their passports (or revoke them through the API).
   - Suspected data exposure: preserve logs, establish what data and which users were affected, and follow the breach-notification obligations that apply to your organisation and jurisdiction.
4. **Recover**: roll back (section 5) or fix forward; restore data from PITR or backups if needed.
5. **Review**: blameless write-up, then follow-up actions.

## 12. Firestore rules tests

[`firebase/tests/rules.test.ts`](../firebase/tests/rules.test.ts) checks against the Firestore emulator that every client read and write is denied: the owner's own data (including the stored review with its internal `grantId`) and listings, other users, the bound and verified clinician (whatever the type of `expiresAt`), unauthenticated clients, writes everywhere, and collections that have no rule. The documents it seeds have the shapes the API writes. The emulator needs Java and firebase-tools:

```bash
npx firebase-tools emulators:exec --config firebase/firebase.json --only firestore \
  --project demo-moveguard "npx vitest run --config firebase/vitest.config.ts"
```

Without an emulator, the suite reports those tests as skipped and runs only the static checks: `firebase/tests/rules-static.test.ts` (the rules deny everything, `firebase.json`, and the index and exemption lists the API needs) and `firebase/tests/client-access.test.ts` (no web app uses the Firestore SDK, the app's CSP does not allow Firestore, and the API checks token revocation on every request). Set `MG_REQUIRE_FIRESTORE_EMULATOR=1` in CI to make a missing emulator fail the run. The emulator tests were written but not executed in the development environment, which has no Java.

## 13. Vercel (live, device-only deployment)

| Vercel project | Production URL | Contents |
|---|---|---|
| `moveguard` | https://moveguard-rho.vercel.app | Landing site (static) |
| `moveguard-app` | https://moveguard-app.vercel.app | Web application, serverless functions (`apps/app/api`), self-hosted models and voice cues |

Deploy from the repository root on the owner's machine (Vercel CLI login required):

```bash
node scripts/deploy-vercel.mjs --with-api       # build both sites, deploy both, sync the function settings
node scripts/deploy-vercel.mjs                  # static files only (functions keep their last deployment)
node scripts/deploy-vercel.mjs --landing-only   # landing site only
node scripts/deploy-vercel.mjs --skip-build     # deploy the existing dist folders (see below)
```

**Before a release** that changes capture, audio or layout, run the real-phone checklist in [TESTING-PHONES.md](TESTING-PHONES.md) on an iPhone and an Android phone.

**Static landing pages.** The landing build renders the header, hero, legal pages and 404 into `index.html`, `privacy.html`, `terms.html` and `404.html` with a temporary Vite SSR server that uses the same config and `MOVEGUARD_*` variables as the client bundle (so set them for every landing build). Visitors see the text about 2 s into a slow mobile load instead of 5 to 7 s, and if the main script fails to load the pages stay readable with working links.

**Service worker.** The app build writes `dist/sw.js` (offline support, see [ARCHITECTURE §7](ARCHITECTURE.md#7-cross-destination-behaviour)), and staging copies it like every other file. `/sw.js` is unhashed, so it is served `no-cache` like every unhashed file and needs no special rule. After a deploy, open pages keep the version they started with; the new version takes over once one of its pages is the only MoveGuard tab, or once all tabs are closed. A production preview on `localhost` registers the worker for that port: unregister it in the browser's developer tools before using the same port for the Vite dev server.

What [`scripts/deploy-vercel.mjs`](../scripts/deploy-vercel.mjs) does:

1. **Builds** both sites with the projects' own production URLs (`PRODUCTION_URLS` in the script). The URLs are never taken from `state.json`, the shell environment or the Vercel CLI output, so a hostname the project does not own can never end up in the links. To move to other domains, change `PRODUCTION_URLS` and deploy again. The build sets these values:
   - `VITE_ENABLE_LOCAL_DEVICE_MODE=true`;
   - `VITE_VERCEL_ANALYTICS=true`, so only Vercel builds include Web Analytics. Builds for nginx or `serve-static` have no `/_vercel/insights` script to load;
   - every cloud-mode variable (`VITE_FIREBASE_*`, `VITE_API_BASE_URL`) set to empty, which also overrides a root `.env` file.

   The deploy then refuses an app bundle that still embeds cloud settings, because the device-only CSP allows neither the API nor Firebase Auth. With `--skip-build`, it refuses bundles that were not built for the production URLs (each site must link to the other one).
2. **Stages** each site in `D:\MoveGuardData\deploy\stage\<project>`:
   - the build output without dotfiles;
   - a `404.html`: the build's own (the landing writes a noindex page), or else a copy of the SPA shell;
   - the `vercel.json` generated by [`infra/render-vercel.mjs`](../infra/render-vercel.mjs).

   `--with-api` adds the functions without their tests.
3. **Syncs the function settings** (`--with-api`) from `D:\MoveGuardData\secrets\moveguard.env` to the `moveguard-app` project, each value on standard input and never printed:
   - secrets, stored as sensitive variables: `GEMINI_API_KEY`, `ELEVENLABS_API_KEY`, `ADAPTION_INFERENCE_KEY`, `COACH_SIGNING_SECRET`;
   - settings: `GEMINI_MODEL`, `ELEVENLABS_MODEL_ID`, `ELEVENLABS_VOICES`, `ELEVENLABS_DAILY_CHAR_CAP`, `ADAPTION_INFERENCE_URL`, `ADAPTION_MODEL_ID`.

   `ADAPTION_API_KEY`, the Adaption platform key, is deliberately not synced: no function needs it, and it controls the whole Adaption account. If an older deployment synced it, remove it with `vercel env rm ADAPTION_API_KEY production`, run in the stage folder `D:\MoveGuardData\deploy\stage\moveguard-app`, which is linked to the project. When the settings change, the app is deployed again so the functions see them. `state.json` keeps only a SHA-256 fingerprint of the synced values, is written atomically, and decides nothing else.
4. **Deploys** both sites to production, app first.
5. **Verifies** that each production URL now serves the build just deployed (its content-hashed entry script).

Exit codes: 2 for an option, build or configuration problem; 3 when the app deploy fails; 4 when the landing deploy fails; 5 when a production URL does not serve the new build. A failed build or check leaves the previous production deployment, or the one just made, in place.

**The script never touches git.** It does not stage, commit or push, and never creates a repository. The former `--git` and `--git-only` options are refused, as is any unknown option. Every run ends with a reminder: review your changes and commit and push them yourself.

**Routing on Vercel** (generated, tested in `infra/vercel-config.test.ts`):

| Request | Answer |
|---|---|
| An existing file | The file (static files take precedence over rewrites on Vercel) |
| A client route (`CLIENT_ROUTES`), e.g. `/dashboard`, `/results/<id>`, `/privacy` | Rewritten to `/index.html`, or to `<route>.html` when the build has that page. Status 200 |
| Anything else, e.g. `/this-does-not-exist`, `/assets/missing.js`, `/api/unknown` | `/404.html` with status 404. The app renders its not-found page. There is no catch-all rewrite |
| `/_vercel/...` (Web Analytics) | Left to Vercel. Web Analytics must be turned on for each project in the Vercel dashboard |

**Headers on Vercel** are the policy of section 7 for HTTPS (HSTS included) without an API origin, plus the cache rules: `/assets/*` immutable, `/api/*` `no-store`, everything else `no-cache`. Rules that set the same header never overlap, because Vercel does not document which rule would win. `apps/app/vercel.json` is a generated file: change the policy or `infra/render-vercel.mjs`, then run `node infra/render-vercel.mjs`. The deploy refuses to run while that file is out of date, so a hand edit there cannot silently change production.

**Function budgets and the signing secret.** The functions keep their rate limits and daily budgets in each instance's memory: a cold start or a new deployment resets them, and instances running at the same time count separately ([API.md, "Hosted app functions"](API.md#hosted-app-functions-vercel)). `ELEVENLABS_DAILY_CHAR_CAP` (default 2000 characters a day) is synced from the secrets file; `GEMINI_DAILY_REQUEST_CAP` is not, so the functions use its default (500 requests a day per instance) unless it is set in the Vercel project. Live speech is limited to the signed explanation summary (at most 300 characters, signatures valid for one hour), and an earlier coach answer reaches Gemini as history only with a valid signature. The signing keys are derived from `COACH_SIGNING_SECRET` with scrypt and HKDF: use 32 or more random characters (`openssl rand -base64 32`) and replace a value that was chosen by hand. `/api/quality-model` sends only `ADAPTION_INFERENCE_KEY` to its inference endpoint. As a second line of defence, set a credit limit on the ElevenLabs key and a daily quota with a budget alert for the Gemini API in Google Cloud.

**Protect the secrets file.** `D:\MoveGuardData` inherits the drive's default permissions, so every local account can read, and even modify, `secrets\moveguard.env` and the deploy state. Restrict both folders to your own account, from a Command Prompt running as you:

```bat
icacls "D:\MoveGuardData\secrets" /inheritance:r /grant:r "%USERDOMAIN%\%USERNAME%:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F"
icacls "D:\MoveGuardData\secrets\*" /reset /T
icacls "D:\MoveGuardData\deploy" /inheritance:r /grant:r "%USERDOMAIN%\%USERNAME%:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F"
icacls "D:\MoveGuardData\deploy\*" /reset /T
```

(`*S-1-5-18` is SYSTEM.) Then check that `icacls "D:\MoveGuardData\secrets\moveguard.env"` lists only your account and SYSTEM. Also delete the old one-time scheduled task: `schtasks /Delete /TN "\MoveGuardFallbackDeploy" /F`. It still exists, with no next run; if it ever ran, the deploy script would now refuse its `--git` option.

## Known gaps

- Not executed here: Docker builds, nginx with the generated templates, Cloud Build, the gcloud scripts, and the Firestore emulator tests. Run all of them in staging first.
- The API's in-memory rate limiter is per instance, so the effective limit grows with the instance count (see `services/api`). The same holds for the hosted functions' rate limits and daily budgets on Vercel (section 13).
- There is no operator tool to revoke a user's shares (`POST /v1/passports/revoke-all` runs as the owner), and a password change does not revoke them automatically.
- The API image has no hash-pinned dependencies, and `uvloop` is not pinned (section 5).
- `style-src 'unsafe-inline'` remains (section 7). Removing it first needs the `<noscript>` message's `style` attribute moved into CSS, then a trial with `Content-Security-Policy-Report-Only`. Neither policy sets `require-trusted-types-for 'script'` or a violation-report endpoint yet.
- Vercel adds `Access-Control-Allow-Origin: *` to static files, so other sites can still read them with `fetch()` (the content is public). `Cross-Origin-Resource-Policy` only stops embedding.
- `npx vercel@69.2.0` pins the CLI version, but its dependency tree is resolved without a lock file.
- `npm ci` in the Docker builds runs dependency install scripts (`@firebase/util`, `protobufjs`). `--ignore-scripts` is not used: `@firebase/util`'s script writes a file its bundle imports, and that has not been tested in a Docker build.
- The ML pipeline (`ml/`) has no lock file, and its virtual environments use CPython 3.13.3. Checkpoint extraction checks every archive member itself (links, devices and escaping names are refused), but recreate the environments with 3.13.4 or newer and generate hashed locks.
- Uptime-check flags and the PromQL examples depend on the gcloud and Cloud Monitoring versions; check them when you first run them.
