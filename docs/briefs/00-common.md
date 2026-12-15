# Common brief for every MoveGuard build agent

## DEADLINE MODE (overrides anything below that conflicts)
The project must be **submittable by 14:00 IST today (2026-12-15)** and the account has a rolling usage limit. Therefore:
- Deliver a **working, verified core** of your brief first; breadth second. A smaller feature that works beats a larger one that is half-built.
- Keep visual verification to **at most 6 screenshots** unless something is visibly broken.
- Do not gold-plate: no optional extras, no exhaustive test matrices; write the tests that prove the core works.
- If you cannot finish part of your brief, leave the code **clean, compiling and honest** (no dead buttons: hide or clearly label unfinished parts), record it under `incomplete`, and note it in `docs/ML_STATUS.md` (ML agents) or your report (everyone else).
- Never leave the build broken: `npx tsc` and your tests must pass when you stop.

## SUBMISSION SCOPE (decided by the owner, overrides the brief where they conflict)
- What is submitted: the **landing page** (it must read clearly at a glance: legible copy, obvious purpose, obvious path into the app) and the **main app running in device-only (local) mode, with no login of any kind**. Both are hosted as static sites on Vercel at the domain root.
- The app must open straight into a usable state: no sign-in, sign-up or "create profile" gate. A device profile is created silently on first visit; any introduction/onboarding is short and skippable.
- Features that need an account or server (sharing a passport with a physiotherapist, the clinician dashboard, cloud voices) are **hidden** in device-only mode (not shown as disabled teasers), while everything else works fully on the device.
- "Bug free" is the bar: every visible button works, every route renders, no console errors, no broken layouts at 1440, 1024 and 390 px widths, light and dark themes.

You are one of several agents building MoveGuard in parallel in the same repository:
`c:\Users\Lokesh\OneDrive\Desktop\MoveGaurd` (Windows; Git Bash and PowerShell available; Node 26, npm 11, Python 3.13).

Read first, in this order:
1. `docs/ARCHITECTURE.md` (especially §10 "Rules for implementation agents" — they are mandatory).
2. Your own brief in `docs/briefs/`.
3. The specs your brief points to (`docs/DESIGN_SYSTEM.md`, `docs/API.md`, `docs/ANALYSIS_SPEC.md`, `docs/reference/*.md`).
4. Scope source of truth: `docs/brief/MASTER_PROMPT.md` (the owner's full product brief). Re-read the parts relevant to you.

Non-negotiables (from the product brief):
- Real, working functionality. No dead buttons, no links to nowhere, no missing assets, no fake data in production paths.
- Never invent statistics, testimonials, certifications, credentials, contact details, social accounts, or model accuracy.
- Honest states: when a service or model is not configured, show a clearly labelled unavailable/demo state.
- Accessibility: keyboard, visible focus, screen-reader labels, reduced motion, risk never colour-only.
- Design: follow `docs/DESIGN_SYSTEM.md` and avoid the 30 anti-patterns in MASTER_PROMPT Part 15.
- Security: no secrets in client code, validate inputs, safe errors, no sensitive data in logs.

Tooling reminders:
- Do NOT run npm install / edit dependency lists. Everything you need is installed (see root and workspace package.json files).
- TypeScript is 7.0 (`npx tsc -p <dir> --noEmit`), Vite 8, Vitest 5 (`npx vitest run <path>` from the repo root or `npx vitest run` in a workspace), React 19, three 0.187, @react-three/fiber 9, drei 10, anime.js **5.0.1** (successor of v4; read docs/reference/animejs-v5.md), @mediapipe/tasks-vision 1.4, firebase 13, zod 4, idb 8.
- Screenshots: `node scripts/shoot.mjs --help`-style usage is documented at the top of `scripts/shoot.mjs`. It uses headless Chrome with SwiftShader WebGL. Read the PNGs you produce to check your work visually. Iterate until it looks right.
- Use your assigned preview port and a private Vite cache dir/out dir (ARCHITECTURE §10.3). Stop every background process you start (find it by port with PowerShell `Get-NetTCPConnection -LocalPort <port>` and stop only that PID).
- Keep files focused and modular. Business logic outside JSX.

When finished, return the structured report requested by the orchestrator: files changed, verification commands and their results, incomplete/untested items (be candid), and any requests for changes in files you do not own.
