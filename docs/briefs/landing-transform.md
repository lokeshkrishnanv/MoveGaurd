> **LEAN SCOPE (usage limit, overrides below):** phone from drei RoundedBox/cylinders (frame, back glass, camera plateau with 3 lenses, sensor, board, battery: 6 parts), exploded continuously, then a 33-point rig skeleton and four simple 3D cards for stage 4. Keep the four stages, headlines and scroll sync; skip extra polish. At most 4 screenshots.

# Brief: landing-transform (apps/landing/src/transform — scroll-driven 3D transformation)

**Owns:** `apps/landing/src/transform/**` (default export `TransformSection`, no required props, section `id="movement-analysis"`).
**Read:** MASTER_PROMPT Part 4 (all) and Parts 14, 15, 21; DESIGN_SYSTEM; `docs/reference/animejs-v5.md` (onScroll / ScrollObserver, timelines, three adapter), `docs/reference/r3f-drei-three.md`; the shared look in `apps/landing/src/models` (`StudioLighting`, materials hook) for visual consistency; `@moveguard/core` (`LANDMARK`, `POSE_CONNECTIONS`, `poseFromRig`, `sampleClip`) for the 33-landmark skeleton.
**Port:** preview 4194 (`MG_VITE_CACHE_DIR=node_modules/.vite-landing-transform`, outDir `.agent-builds/landing-transform`).

## Structure
- A tall section (desktop ≈ 450–520 vh; mobile shorter) with a **sticky, pinned** full-viewport canvas. Native scrolling only: no wheel/touch interception, no scroll snapping that fights the user.
- Progress `p ∈ [0, 1]` comes from anime.js `onScroll` (ScrollObserver bound to the section, `sync` with light smoothing) and drives a pure function `sceneAt(p)` that returns every object's transform, opacity and label visibility. Because the scene is a pure function of `p`, scrolling backwards reverses exactly. Interpolate continuously (no jumps); the camera path is a smooth spline with eased timing.
- Copy lives in the DOM (accessible), positioned in a column beside the canvas, revealed per stage (anime.js). Labels attached to 3D parts are DOM/SVG overlays positioned by projecting 3D anchor points each frame, with thin technical connector lines.

## Stages
1. **The camera** (p ≈ 0–0.18): a fully assembled, recognisable premium smartphone (procedural: anodised aluminium frame with chamfers, glass back, camera plateau with three lenses + flash + sensor dot, side buttons, front display with a subtle MoveGuard capture-screen texture drawn on a canvas). Headline "Everything starts with movement." Copy "MoveGuard uses your camera to understand how your body moves."
2. **Exploded view** (≈ 0.18–0.45): the device separates continuously along its depth axis into its major components with realistic relative positions: outer casing/frame, back glass, camera lens elements (glass discs), lens assembly (barrel), image sensor (with a pixel/Bayer grid texture), processing module (SoC on the logic board with shields), battery, display stack, supporting electronics (flex cables, connectors). Technical connector lines + carefully designed labels (mono eyebrow style) for: Camera lens, Lens assembly, Image sensor, Processing module, Outer casing, Supporting electronics.
3. **Movement intelligence** (≈ 0.45–0.75): the components transform into the processing pipeline: light through the lens lands on the sensor; the sensor's pixels become points that assemble into a human skeleton with clearly identifiable joints (all **33 landmarks** from the core topology, posed with the rig, e.g. a landing or squat); the processing module becomes "movement features" (angle arcs at the knees, alignment lines, numeric readouts as illustrative values clearly not a live measurement); then a "risk model" visual (compact 3-class bar or dial) and an "explanation" card with a plain sentence. A progressive pipeline label row: Camera input → Human pose tracking → 33 landmarks → Movement features → Risk model → Explanation.
4. **Connected experience** (≈ 0.75–1): the parts settle into a complete MoveGuard composition: pose skeleton, movement measurements, a risk assessment interface card, an exercise recommendation card (small looping exercise figure from the rig), a progress chart card, a Risk Passport preview. Headline "From movement to meaningful insight." Copy "Understand your movement patterns, build better habits and track your progress through one connected experience."
Everything is an actual 3D transformation of persistent objects (no image sequences, GIFs or video). Objects move continuously rather than disappearing (fade only when an object genuinely becomes another).

## Quality bar
Premium materials and lighting consistent with the hero (`StudioLighting`), crisp labels, restrained colour: blue/indigo for technical visualisation, the pink accent sparingly, teal for positive states. No random floating objects, no excessive parallax.

## Responsiveness, performance, accessibility
- Mobile/tablet: reduced geometry, fewer particles (instanced), shorter scroll, labels simplified/abbreviated, copy above the canvas.
- Pause rendering when off-screen; DPR clamp; instancing for points; dispose on unmount.
- Reduced motion: no pinning; four stage blocks, each with a still render of `sceneAt(stageKeyP)` (one canvas reused or stills) and the stage copy; no tweening.
- Canvas `aria-hidden` with an adjacent text description; stage copy as headings + paragraphs; the pipeline as an ordered list for screen readers.

## Verify
Unit tests for `sceneAt` (stage boundaries, monotonic camera path, determinism, reversibility) and label projection helpers. Screenshots at scroll positions corresponding to p = 0, 0.12, 0.3, 0.45, 0.6, 0.75, 0.9, 1.0 (desktop 1440×900), a subset on 390×844, dark theme, reduced motion. No console errors. `npx tsc -p apps/landing --noEmit` and `npx vitest run apps/landing` clean.
