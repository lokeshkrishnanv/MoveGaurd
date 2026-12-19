# MoveGuard security

Status: living document, last reviewed 19 December 2026. Architecture summary: [ARCHITECTURE.md §8](ARCHITECTURE.md#8-security-model-summary-details-in-docssecuritymd). Deployment details: [DEPLOYMENT.md](DEPLOYMENT.md).

## 1. What is exposed

| Surface | Status | Notes |
|---|---|---|
| Landing site (`apps/landing`) | Live on Vercel | Static. No accounts, no forms that send data. |
| Web app (`apps/app`) | Live on Vercel, device-only mode | Static. User data stays in the browser (IndexedDB, local and session storage). |
| Serverless functions (`apps/app/api`) | Live on Vercel | Hold the Gemini, ElevenLabs and Adaption keys server-side: `POST /api/coach`, `POST /api/tts`, `POST /api/quality-model`, `GET /api/ai-status`. |
| Cloud API (`services/api`), Firestore (`firebase/`), Cloud Run (`infra/cloudrun`) | In the repository, not deployed | Accounts, Risk Passport sharing and the clinician dashboard. Reviewed as code and with their test suites. |

## 2. Security model

- **No secrets in the browser.** Provider keys exist only as server-side environment variables. The deploy refuses a build that embeds cloud settings in device-only mode.
- **Device-only by default.** Camera video never leaves the device. Pose detection, measurements, scoring, routines and progress run in the browser. The only data that leaves the device is what the person sends on purpose: the optional AI coach (an anonymous summary of one assessment to Google Gemini, and the coach's text to ElevenLabs for *Listen*), and cookieless page-view statistics.
- **Grounded AI.** Gemini explains measured facts and never produces them. Output is structured, checked against the input (measurements, tags, the exercise library), filtered for diagnostic, treatment and dosage language after Unicode normalisation, and replaced by template text on any failure.
- **Offline cache without personal data.** The app's service worker stores only complete, same-origin GET responses of public files (the app shell, scripts, styles, fonts, icons, the MediaPipe runtime and the voice cues), never `/api/` or `/_vercel/` responses, and runs under the app's CSP (`connect-src 'self'`).
- **Strict response headers** generated from one policy file (`infra/security-headers.json`) for Vercel, nginx and the local static server.
- **Cloud mode** (when deployed): Firebase ID tokens verified on every request with revocation checks; roles from custom claims set only by an operator script; the browser never reads or writes Firestore directly; all access goes through the API after authorisation checks.

## 3. Assessment of December 2026

The owner asked for a security review "with the help of Strix". Strix ([usestrix/strix](https://github.com/usestrix/strix)) needs Docker and an LLM API key, neither of which was available on the build machine, so the review followed the same method with Claude agents instead:

1. **Find:** one reviewer per attack surface (serverless functions, cloud API, Firestore rules, browser code, hosting and deployment configuration, secrets and supply chain) traced real code paths and wrote concrete exploit scenarios.
2. **Prove:** each finding was demonstrated with a proof-of-concept test that passed against the vulnerable code (75 of 76 PoC tests reproduced their issue; the one that timed out was investigated during the fix and found to be real).
3. **Fix:** each fix turned its PoC into a regression test that asserts the safe behaviour.

No critical or high-severity issue was found. The tables below list what was fixed.

### 3.1 Serverless functions (live)

| Finding | Severity | Fix |
|---|---|---|
| ElevenLabs credits could be drained in minutes (no character budget, duplicate requests bypassed the cache, any signed text up to 900 characters, signatures valid for 24 h) | Medium | Only the explanation summary is speakable (whole sentences, at most 300 characters after unit expansion). `/api/tts` caps and counts the expanded text: 3 requests a minute and 20 a day per IP, and a daily character budget (`ELEVENLABS_DAILY_CHAR_CAP`, default 2000) that answers 429 before ElevenLabs is called. Concurrent identical requests share one upstream call. Speech signatures expire after 1 hour. Declined answers carry no speech signature. |
| One client could lock every visitor out (requests rejected per IP still consumed the shared budget) | Medium | Per-IP limits are checked first; the shared window is charged only right before a provider call, after validation, signature, cache and in-flight checks (coach, tts, quality-model). |
| No daily cap on Gemini calls | Low | `GEMINI_DAILY_REQUEST_CAP` (default 500 per instance per day) is charged before every Gemini request, including retries. Blocked prompts are not resent. |
| Ask mode trusted client-written "coach" turns, so a forged history could smuggle text past the filters; Unicode look-alikes and invisible characters evaded keyword filters | Low | Every answer carries an HMAC signature over the question and answer (`coachSig`, own derived key, 24 h). A history turn reaches Gemini only with a valid signature for its exact text. All keyword and safety checks run on normalised text (NFKD, marks and format characters removed, common Cyrillic, Greek and Armenian look-alikes folded). |
| Speech signature verifier accepted any future expiry; weak key handling | Info | Expiries beyond the TTL plus 5 minutes are refused. The signing secret is stretched with scrypt once per instance, and HKDF derives one key per purpose. A secret of 16 to 31 characters still works but logs a note; a shorter one is ignored and a key derived from the Gemini key is used instead (recommended: `openssl rand -base64 32`). |
| Adaption platform key was the fallback bearer token for the inference endpoint and was synced to production unused | Low | Inference uses only `ADAPTION_INFERENCE_KEY`; the deploy no longer syncs `ADAPTION_API_KEY`. |
| Gemini could recommend exercises outside the vetted library | Gap | Library names are removed first, then any remaining exercise vocabulary, dosage phrasing or treatment advice is rejected and the template explanation is used. |

### 3.2 Browser code (live)

| Finding | Severity | Fix |
|---|---|---|
| The device-only app sent assessment summaries and typed questions to Google Gemini and ElevenLabs while the app and the privacy policy said nothing left the device | Medium | Every privacy statement in the app, on the landing site and in the privacy policy now describes the optional AI coach. The AI coach panel shows what is sent, and to whom, before the first request (remembered per policy version). The privacy policy version changed, so existing users accept it again. |
| On a shared browser in cloud mode, unfinished recordings and the offline outbox were not tied to the signed-in account and survived sign-out, so the next person could see, resume or upload them | Medium | Every unfinished session and outbox entry records its owner, and only the signed-in account's own are listed, resumed or submitted. Signing in deletes other accounts' and ownerless sessions; signing out deletes all of them (Settings warns first when unsaved recordings exist). Every checkpoint write re-checks the stored record, so a stale or second tab cannot overwrite a finished or expired session. |
| Campaign parameters were recorded from any link without consent | Low | The landing site adds `mg_attr=1` only when it forwards `utm_*` with the visitor's consent; the app records `utm_*` only with that marker, strips both from the address either way, and device profiles never keep them. |
| A Risk Passport share token could be copied into `history.state` and the address bar (cloud mode) | Low | The token moves into memory before the router runs and the fragment is cleared; route guards remember only path and query; an unused token is forgotten after 30 minutes. |
| Opening a share link claimed it without confirmation (cloud mode) | Low | The claim page shows which account it opens in and requires an explicit confirmation. |
| A malformed percent-escape in the URL fragment crashed landing pages | Info | Fragment decoding is guarded, and every part of the landing page sits in its own error boundary with a last-resort crash page. |

### 3.3 Hosting, deployment and supply chain

| Finding | Severity | Fix |
|---|---|---|
| The deploy script's `--git` option committed the whole working tree and pushed it to the public repository, guarded only by an exact match on four secret values | Medium | Git publishing is removed: deploying never stages, commits, pushes or creates repositories, and `--git` now stops the script. |
| The deploy script's fallback landing URL was a hostname the project does not own | Low | Production URLs are fixed to the project's own deployments, and each deploy verifies that both URLs serve the new build. |
| `scripts/serve-static.mjs` served hidden files through Windows 8.3 short names (and through links or junctions) | Low | Every file's real path is re-checked, `~` segments are refused on Windows, and only expected Host headers are answered. |
| App headers were maintained by hand and untested; static files were readable cross-origin | Info | `apps/app/vercel.json` is generated from the policy and the deploy refuses an outdated copy. `Cross-Origin-Resource-Policy: same-origin` on both sites (social images excepted). The device-only CSP no longer allows Firebase hosts. |
| Unknown URLs returned HTTP 200 (soft 404s) | Gap | Only real client routes are rewritten to the app shell; anything else returns 404 with the not-found page (Vercel, nginx and the local server). |
| ML checkpoint extraction relied on `tarfile` filters that Python 3.13.3 does not fully enforce | Low | Every tar member is validated before extraction (regular files and folders only, no links, devices, absolute paths or `..`, destination containment). |
| Unpinned build inputs | Low | Pose models are pinned to SHA-256 hashes and verified after download; the landing and app Docker base images are pinned by digest (the API image by exact tag, see 3.4). |

### 3.4 Cloud API, Firestore rules and Cloud Run (not deployed)

| Finding | Severity | Fix |
|---|---|---|
| The per-IP authentication-failure lockout ran before token verification, so behind a load balancer (one shared IP) a tokenless flood locked every signed-in user out | Medium | The ID token is verified before any IP-based check, and a valid token is never refused because of other failures from the same address. The client IP is taken from `X-Forwarded-For` with a configured number of trusted proxy hops. `API_BEHIND_LOAD_BALANCER=true` sets two hops together with `internal-and-cloud-load-balancing` ingress, so the `run.app` URL cannot be used to bypass the load balancer. |
| Per-user collections were read in full on every request, the active-share cap counted revoked shares, and revoked shares accumulated forever (read-cost amplification, memory exhaustion) | Medium | Only active shares count toward the cap of 20; at most 50 shares are kept per owner (old inactive ones are pruned with their notes) and 20 can be created a day; every listing has a limit or a cursor; the export streams page by page; composite indexes added. |
| The verified-clinician role could be granted to an account with an unverified email (impersonation through someone else's public registration) | Medium | The API grants the clinician role only with `email_verified`. The operator script's `grant` requires both the confirmed `--uid` and `--email` and refuses unverified, mismatched or disabled accounts; its audit record includes the identity and a re-verification date. |
| A share planted in an athlete's account survived password reset and session revocation, and needed no verified email or recent sign-in | Medium | Creating a share needs a sign-in less than 10 minutes old and a verified email. New `POST /v1/passports/revoke-all` lets the owner end every share at once. |
| A clinician could flood reviews the athlete could not remove | Low | One review per clinician, share and assessment, and one assigned routine per share (later ones replace earlier ones); at most 200 notes per share. |
| The clinician assessment view leaked an unshared baseline, and always included the movement replay, the pain answer, session IDs and exact times | Low | Clinicians receive an allow-listed projection: no session ID, exact times, protocol details or routine ID; the baseline comparison only when the baseline was shared too; the movement replay and the pain answer only when the athlete ticked them for that share (off by default; older shares count as off). |
| Rate-limit keys could be evicted by churn from other keys, and large submissions were parsed on the event loop | Low | Separate counters per bucket, checks no longer create keys, IPv6 limited per /64, large bodies parsed in the threadpool. |
| Account deletion kept data the user wrote as a clinician; notes outlived revoked shares; deletion races could leave orphaned data | Low | Deletion revokes and unbinds the user's clinician shares and deletes their notes (reviews stay with the athlete, without a clinician ID); revoking a share deletes its notes; deletion sweeps again after the Auth user is removed; exports include what a clinician wrote. |
| `FIREBASE_AUTH_EMULATOR_HOST` in production would accept unsigned tokens | Info | The API refuses to start with any Firebase emulator variable when `ENVIRONMENT=production` or `K_SERVICE` is set. The deploy scripts reject an environment file that sets one. |
| Client read rules were unused but still worked after token revocation and bypassed the API's limits; owner reads exposed internal review fields | Low | The Firestore rules deny every client read and write. The deploy scripts refuse to deploy unless the live ruleset matches `firebase/firestore.rules`. |
| The API runtime had project-wide `roles/firebaseauth.admin` | Low | A custom role with only the user read and delete permissions replaces it, and setup removes the old binding. |
| Unpinned API image inputs | Info | The base image is pinned to an exact patch tag and 50 transitive packages are pinned in `constraints.txt`. |

Also fixed: the Cloud Run API image now builds from the repository root, and `ALLOWED_ORIGINS` must be set explicitly instead of defaulting to the Cloud Run URL.

## 4. Residual risks

- **Per-instance budgets.** Rate limits and daily caps for the serverless functions live in each function instance's memory: a cold start resets them, and concurrent instances multiply them. To make them global, implement the `CounterStore` interface in `apps/app/api/_lib/usage.ts` with a durable store (for example Upstash Redis or Vercel KV over REST). Also set a credit limit on the ElevenLabs key and a daily quota with a budget alert in Google Cloud.
- **`style-src 'unsafe-inline'`** remains in the CSP (React style hoisting, `<noscript>` styles and the `style=""` attributes in the landing site's prerendered HTML need it; removing it means moving those into CSS first). The prerender step fails the build if a static page contains a script, an inline event handler or a `javascript:` URL. There are no Trusted Types or CSP violation reports yet.
- **Vercel adds `Access-Control-Allow-Origin: *`** to static files. CORP stops embedding, not `fetch()` reads of public assets.
- **Supply chain.** `npm ci --ignore-scripts` is not enforced in container builds, `npx vercel` runs without a lockfile, and the ML virtual environments contain outdated pip, setuptools and filelock.
- **Cloud mode is untested against real Firebase.** The Firestore emulator suite (`firebase/tests/rules.test.ts`) needs Java and has never run; set `MG_REQUIRE_FIRESTORE_EMULATOR=1` in CI so it cannot be skipped silently. `FirestoreStore` is tested against an in-repository fake of the client. Cloud API rate limits are also per instance.
- **Cloud mode gaps.** Shares are not invalidated automatically when a password changes, there is no operator tool to revoke a user's shares, and expired (not revoked) shares keep their notes until the owner's next share creation or account deletion. The API image has no hash-pinned dependencies and `uvloop` is unpinned.
- **Not validated:** the exercise library and the scoring thresholds have not had clinical review, so the product describes them as unvalidated.

## 5. Owner actions

These need the owner's accounts or machine and were not done automatically:

1. Restrict the secrets and deploy folders to your own account (run as yourself in Command Prompt):
   ```
   icacls "D:\MoveGuardData\secrets" /inheritance:r /grant:r "%USERDOMAIN%\%USERNAME%:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F"
   icacls "D:\MoveGuardData\secrets\*" /reset /T
   icacls "D:\MoveGuardData\deploy" /inheritance:r /grant:r "%USERDOMAIN%\%USERNAME%:(OI)(CI)F" "*S-1-5-18:(OI)(CI)F"
   icacls "D:\MoveGuardData\deploy\*" /reset /T
   ```
2. Remove the old scheduled fallback deploy task: `schtasks /Delete /TN "\MoveGuardFallbackDeploy" /F`.
3. Remove the unused Vercel variable: `vercel env rm ADAPTION_API_KEY production` (from `D:\MoveGuardData\deploy\stage\moveguard-app`).
4. If `COACH_SIGNING_SECRET` was chosen by hand, replace it with `openssl rand -base64 32`.
5. Set provider-side limits: an ElevenLabs credit limit on the API key, and a Gemini quota with a budget alert.
6. Turn on GitHub secret scanning push protection for the repository.
7. Recreate the ML virtual environments with Python 3.13.4 or newer.

## 6. Running Strix

`scripts/strix-scan.ps1` runs Strix against a fresh clone of the committed code (Strix can write to a local target, so it never sees your working tree) and, unless `-SkipLive` is given, against both deployed sites. Scope and rules of engagement are in [security/strix-instructions.md](security/strix-instructions.md): no load testing, and no calls to the paid `/api/coach` and `/api/tts` endpoints on the live site.

Requirements: Docker Desktop running, `pipx install strix-agent`, and an LLM provider:

```powershell
$env:STRIX_LLM = "anthropic/claude-sonnet-5-5"   # any LiteLLM provider/model
$env:LLM_API_KEY = "<key>"
powershell -ExecutionPolicy Bypass -File scripts/strix-scan.ps1 -Mode standard -MaxBudget 20
```

Results are written to `strix_runs/` (git-ignored).
