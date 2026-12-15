# Brief: core-analysis (packages/core — offline analysis, risk heuristic, explanations, protocols, cues)

Runs after core-pose (the rig and `synthesizeSessionWithTruth` exist; read `packages/core/src/rig` first).

**Owns:** `packages/core/src/analysis/**`, `src/risk/**`, `src/protocols/**`, `src/cues.ts`, `packages/core/data/thresholds.json`, `data/error_tags.json`, `data/cues.json`, `packages/core/fixtures/**`, `src/fixtures.gen.test.ts`, and tests. Keep all exported signatures from the scaffold (add new exports if useful; never remove).
**Spec:** `docs/ANALYSIS_SPEC.md` — implement it exactly; it is mirrored in Python later, so ambiguity is a bug. If you find a genuine flaw in the spec, implement the most sensible interpretation, document it in a short "Spec notes" section appended to ANALYSIS_SPEC.md, and report it.

## Analysis (`analysis/**`)
- Modules: preprocessing (usable test, body scale, glitch removal, 30 Hz resampling with ≤ 200 ms gap rule, Savitzky–Golay 7/2 `nearest` per run, gradient semantics), view detection, segmentation per type, metrics per type with `perRep`, derived metrics, tracking summary + confidence, `extractFeatures`, `summarizeTracking`.
- `extractFeatures` never throws on bad input; it returns a FeatureSet with `failure` and null metrics (with reasons) when tracking is insufficient. Never invent values.
- `createLiveRepCounter(type, video)`: online detector over live-smoothed frames for counting/cues (squat reps, jump flight/landing, running strikes). Display only; document that offline segmentation is authoritative.
- `toSubmission`/`fromSubmission` (132-number packing via `packLandmarks`), `buildReplay` (≤ 30 fps, ≤ 900 frames, keyFrames from events: initial contact, peak knee-in, bottom, stabilised, a few foot strikes), `compareToBaseline` (§8).
- Performance: a 60 s session analyses in < 150 ms on a laptop.

## Risk (`risk/**`, `data/thresholds.json`, `data/error_tags.json`)
- `thresholds.json`: exactly the §9 table (array of `MetricThreshold`, with `types`). Add `"$comment"`-free plain JSON (it is parsed by Python too). Include `version: "thresholds-dev-1"` at top level: `{ "version": ..., "status": "development_defaults_not_validated", "thresholds": [...] }`.
- `error_tags.json`: the 12 `ErrorTagId`s with `label`, `observation` template (`{side}`, `{value}` placeholders), `context` (calm, non-alarming, no diagnosis), and `exerciseTargets` drawn **only** from the canonical exercise ids below (priority order).
- `scoreHeuristic` (§9), `LIMITATIONS_HEURISTIC` (fill with the three statements: development heuristic not validated; single 2D camera; screening indicator, not a diagnosis or injury probability), `getThresholds`, `getErrorTag`, `listErrorTags`.
- `buildTemplateExplanation`: grounded only in produced tags + measured values; summary depends on status/category; observations per tag with side and value ("Your left knee moved inward during landing (peak 14°)."); next steps reference reviewing the replay, the recommended routine, re-testing in N weeks; if `painReported`, next steps lead with consulting a qualified healthcare professional and say no routine was generated; `disclaimer` states it is a screening result, not a diagnosis. Calm language (MASTER_PROMPT Part 8).
- `metricLabel`, `formatMetricValue` (deg with °, seconds with 2 decimals, percent, spm, LL/TL/HW ratios with 2 decimals; null → "Not measured").

## Protocols (`protocols/index.ts`), version `"p1"`
Four protocols with complete user-facing copy (what is measured, camera position, how to perform, approx duration, safety, equipment, live cues):
- `jump_landing`: drop landing from a stable 20–30 cm box, or a countermovement jump when no box; 3 landings; frontal view; camera 2.5–3.5 m away at hip height; `requiredReps: 3`, `maxDurationSec: 60`; safety (stable surface, clear space, suitable footwear, skip if you have current pain or a recent lower-limb injury, stop if pain).
- `squat`: 8 bodyweight squats at a controlled pace; frontal view; note that trunk forward lean and depth are best seen from the side and a second side-view recording can be added; `requiredReps: 8` (drift needs ≥ 6 valid), `maxDurationSec: 60`.
- `single_leg_squat`: 5 per leg, near a support; frontal; `requiredReps: 10`; `maxDurationSec: 90`.
- `running`: treadmill, side view (sagittal), 30–45 s at a comfortable pace; explain running in place is less representative; pelvic drop needs a rear or front view (second recording); `requiredReps: 16` (foot strikes), `maxDurationSec: 60`.

## Cues (`cues.ts`, `data/cues.json`)
`data/cues.json`: `{ "version": "cues-1", "cues": CoachingCue[] }` — snake_case ids, ≤ 120 chars, categories setup/form/encouragement/routine/system, priorities (system highest). Must include the four examples from the brief: "Keep your knees aligned.", "Maintain a controlled movement.", "Try a softer landing.", "Good, that movement was more consistent." Plus setup ("Step back a little.", "Come a little closer.", "Hold still for a moment.", "Recording starts in three, two, one."), progress ("That's one.", up to rep counts as needed or a generic "Rep counted."), routine ("Next exercise.", "Rest for N seconds" variants as fixed strings, "Switch sides.", "Routine complete. Nice work."), system ("Assessment paused. The camera is unavailable.", "Tracking lost. Step back into view."). The API's TTS proxy only accepts these ids.

## Canonical exercise ids (shared with core-exercises; use exactly these)
`marching_warm_up`, `ankle_knee_to_wall`, `hip_flexor_kneeling_stretch`, `glute_bridge`, `side_lying_hip_abduction`, `clamshell`, `banded_lateral_walk`, `dead_bug`, `side_plank_knees`, `bodyweight_box_squat`, `tempo_squat_pause`, `split_squat_supported`, `lateral_step_down`, `single_leg_balance`, `snap_down_soft_landing`, `drop_landing_stick`, `calf_raise`, `a_march_posture`, `quick_step_cadence_drill`.

## Fixtures (`fixtures/`, `src/fixtures.gen.test.ts`)
Scenarios generated from `synthesizeSessionWithTruth` with fixed seeds: `squat_clean`, `squat_valgus_left`, `squat_fatigue_drift`, `jump_soft`, `jump_stiff_valgus_right`, `single_leg_left_valgus`, `running_overstride`, `low_confidence_dropouts`. For each: `<name>.submission.json` (AssessmentSubmission wire format via `toSubmission`) and `<name>.expected.json` (`{metrics, tracking, risk: {status, score?, category?, tagIds}}`). `fixtures.gen.test.ts` rewrites them only when `MG_WRITE_FIXTURES=1`, otherwise asserts the current implementation reproduces them. Keep each submission under ~1.2 MB (round numbers to 5 decimals).

## Tests
Accuracy vs synthetic truth: requested valgus → measured knee-in within ±3°; knee flexion within ±4°; exact rep counts on clean data; initial contact within ±1 sample; soft vs stiff landing excursion ordering; fatigue drift positive for drift scenario; dropout scenario → `retake_required`; view mismatch → `not_applicable_for_view` metrics; SG coefficients and edge handling equal the SciPy definition (hard-code a small input/expected pair computed by hand from the formula); gradient semantics incl. NaN propagation; all-null session handled. Run `npx vitest run packages/core` and `npx tsc -p packages/core --noEmit` until clean.
