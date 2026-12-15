# Brief: ui-viz (packages/ui — accessible charts, pose rendering, icons)

**Owns:** `packages/ui/src/charts/**`, `packages/ui/src/pose/**`, `packages/ui/src/icons/**`, `packages/ui/gallery-viz/**` + `packages/ui/vite.gallery-viz.config.ts` (dev-only gallery), tests. Export public members from each folder's `index.ts`.
**Read:** `docs/DESIGN_SYSTEM.md` §2.4–§2.6, §6; `packages/ui/src/styles/tokens.css`; core types (`packages/core/src/types.ts`, `pose/landmarks.ts`); MASTER_PROMPT Parts 8, 11, 12, 21.
**Port:** gallery dev server 4183.

## Charts (SVG, responsive via viewBox/ResizeObserver, theme via CSS variables, print-friendly)
Every chart: `role="img"` + an `aria-label` summary, plus an optional visually-hidden data table (`<table>`) or `description` prop; never colour-only (shapes, labels, patterns); clear "No data" handling; no animations except a short reveal that respects reduced motion.
- `TrendChart` — time series (dates on x), multiple series, gaps drawn as breaks with a "No data" marker, optional baseline reference line, optional category bands (low/moderate/elevated) drawn subtly with labels, point markers with focusable tooltips (keyboard reachable), y-unit formatting via prop.
- `SymmetryBar` — left/right distribution (e.g. 46% L / 54% R or two values) with L/R labels, `--mg-left`/`--mg-right` colours and a centre line; shows the difference.
- `ScoreDial` — 0–100 dial/arc with the category **shape** (circle/triangle/diamond) and label; supports `status: 'retake_required' | 'unavailable'` (dashed ring, no number) and a `source` caption ("Development heuristic (not validated)" / "Trained model vX").
- `RiskBadge` — shape + label (+ optional score), compact and large sizes.
- `ConfidenceMeter` — three segments + word label + percentage.
- `Sparkline`, `BaselineCompare` (baseline vs current per metric with improved/worsened/stable markers and units), `AngleReadout` (mono readout with a small angle glyph).

## Pose rendering (`pose/**`)
- `drawPose(ctx, landmarks, options)` for 33 normalised landmarks: fit modes (`contain`/`cover`) into a given canvas rect, `mirrored` drawing, bones (indigo/periwinkle via resolved CSS vars passed in options), left/right side colouring, joints as small rings, low-visibility landmarks hollow + faded (threshold option), highlighted joints (orange ring), annotations: angle arcs at a vertex with a mono label, alignment lines (e.g. hip–knee–ankle), labels for a few landmarks. Must be fast (≤ 1 ms per frame).
- `<PoseCanvas>` React wrapper (DPR-aware, resizes with its container, accepts `landmarks | null`, `video` geometry, `annotations`, `theme` colours from CSS custom properties at draw time).
- `<PoseReplay>` — skeleton replay player for recorded/demonstration keypoints: props `{ fps, t: number[], landmarks: (number[] | null)[] (132 per frame), keyFrames, video, annotate?(frameIndex) => Annotation[], label }`; controls: play/pause, scrubber (keyboard accessible slider with time readout), step frame back/forward, playback speed (0.25×/0.5×/1×), jump-to-key-frame chips; shows "No pose detected" for null frames; respects reduced motion (no autoplay). Used by the landing demo and the app results screen.
- Helper `resolveThemeColors(element)` reading the CSS variables.

## Icons (`icons/**`)
A small original set on a 24 px grid, 1.5 px stroke, square caps, `currentColor`, each a React component with `title` support or `aria-hidden` by default: camera, camera-switch, mic, mic-off, speaker, speaker-off, play, pause, step-back, step-forward, replay, check, alert, info, close, menu, search, chevron-left/right/down, external, copy, download, share, lock, user, settings, home, activity, routine (stopwatch), progress (line chart), passport (document), clinician (stethoscope-free generic "people" glyph), sun, moon, wifi-off, battery-low, refresh, trash, eye, eye-off, arrow-right (used sparingly). Do not use any icon library.

## Gallery + tests
Gallery shows all charts with real-looking but clearly fake sample data inside the gallery only (never exported), both themes, empty states. Tests: TrendChart gap handling + aria-label summary, ScoreDial retake state renders no number, RiskBadge shape per category, drawPose calls on a fake 2D context (record calls), PoseReplay keyboard scrubbing. `npx tsc -p packages/ui --noEmit` and `npx vitest run packages/ui` clean (coordinate with ui-components which shares the package; only touch your folders).
