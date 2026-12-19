# Strix scope and rules of engagement for MoveGuard

You are testing MoveGuard with the owner's authorisation. Stay inside this scope.

## Targets

| Target | What it is |
|---|---|
| The repository copy you were given | Full source: landing site (`apps/landing`), web app (`apps/app`), its Vercel serverless functions (`apps/app/api`), the cloud-mode FastAPI service (`services/api`), Firestore rules (`firebase/`), hosting configuration (`infra/`, `scripts/`) |
| https://moveguard-rho.vercel.app | Landing site (static) |
| https://moveguard-app.vercel.app | Web app (static, device-only mode) and serverless functions under `/api/` |

Everything else is out of scope: Vercel's own infrastructure, Google (Gemini, Firebase), ElevenLabs, Adaption, GitHub, and any other host.

## Architecture in brief

- The deployed app runs in **device-only mode**: there are no accounts, and user data stays in the browser (IndexedDB, localStorage, sessionStorage).
- The serverless functions hold paid API keys server-side: `POST /api/coach` (Gemini), `POST /api/tts` (ElevenLabs, signed text only), `POST /api/quality-model` (Adaption), `GET /api/ai-status`.
- **Cloud mode** (Firebase Authentication, the FastAPI service, Firestore, Risk Passport sharing and the clinician dashboard) is in the repository but **not deployed**. Review it as source code and run its tests (`services/api/tests`, pytest) inside your sandbox; there is no live API to attack.
- The intended security model is in `docs/ARCHITECTURE.md` (section 8) and `docs/SECURITY.md`.

## Rules for the live sites

- No denial-of-service, load or brute-force testing, and no automated crawling faster than a few requests per second.
- **Do not call `POST /api/coach` or `POST /api/tts` on the live site.** Each call spends the owner's paid quota. Test those handlers from the repository copy instead (their tests are in `apps/app/src/services/ai/`).
- `GET /api/ai-status`, static pages and assets may be requested normally.
- Do not attempt to access other Vercel projects or accounts.

## Focus areas

1. Abuse of the serverless functions: input validation, request size, rate limiting, origin checks, prompt injection into the AI coach, forging or replaying signed speech text.
2. The cloud-mode API (source review and local tests): authentication, authorisation and IDOR on every route, Risk Passport share tokens, clinician grants, rate limiting behind a proxy.
3. Firestore rules: any client read or write beyond "owners read their own documents; the client never writes".
4. Browser code: DOM XSS, URL parameters (`utm_*`, `theme`, share and claim tokens), stored-data import, print and download rendering.
5. Response headers and hosting configuration: Content-Security-Policy, framing, caching, and the deploy and static-server scripts.
