# Brief: core-exercises (packages/core — exercise library + six-minute routine planner)

Runs after core-pose (the rig exists; use it to sanity-check demos).

**Owns:** `packages/core/src/exercises/**`, `packages/core/data/exercises.json`, tests. Keep the scaffold's exported signatures.

## Library (`data/exercises.json`)
`{ "version": "library-2026-12-dev", "reviewStatus": "pending_clinical_review", "exercises": Exercise[] }` with exactly these ids (shared contract):
`marching_warm_up`, `ankle_knee_to_wall`, `hip_flexor_kneeling_stretch`, `glute_bridge`, `side_lying_hip_abduction`, `clamshell`, `banded_lateral_walk`, `dead_bug`, `side_plank_knees`, `bodyweight_box_squat`, `tempo_squat_pause`, `split_squat_supported`, `lateral_step_down`, `single_leg_balance`, `snap_down_soft_landing`, `drop_landing_stick`, `calf_raise`, `a_march_posture`, `quick_step_cadence_drill`.

Each exercise: every `Exercise` field filled. Content standards:
- Conservative, widely used injury-prevention/strength-and-conditioning exercises with accurate, plain instructions (3–6 steps), sensible beginner dosage, rest times, equipment (prefer none; mini band optional with a no-band alternative in the description), and specific precautions (always include stopping on sharp pain; avoid medical claims; no promises of injury prevention).
- `targets` use only `ErrorTagId`s and must be consistent with `data/error_tags.json` exerciseTargets (written by core-analysis in parallel; if that file exists when you finish, cross-check and report mismatches).
- `level`: beginner unless clearly intermediate (`drop_landing_stick`, `snap_down_soft_landing`, `lateral_step_down` may be intermediate).
- `reviewStatus: "pending_clinical_review"` for every item. This is honest: the library has not been reviewed by a physiotherapist. The UI will say so.
- `demo`: rig keyframes (`RigPose`) that clearly show the movement in the stated `view`. Verify with `poseFromRig` + `projectToImage` in tests: no NaN, standing feet on the ground, joint angles within human ranges, the key position actually reached (e.g. glute bridge hips extended, box squat knee flexion ≥ 80°).

## Planner (`exercises/**`)
Deterministic rules, documented in a header comment, `PLANNER_RULES_VERSION = "planner-v1"`:
1. `painReported` → `{status: "withheld", withheldReason}` (plain language: see a qualified professional before starting new exercises).
2. Start with `marching_warm_up` (≈ 45 s).
3. Targeted items: tags sorted by severity (desc), each tag contributes the first exercise from its priority list (from `error_tags.json` exerciseTargets; fall back to library `targets` matching) that is not already chosen and fits the experience level (`new` → beginner only).
4. Fill with foundation exercises (`glute_bridge`, `single_leg_balance`, `dead_bug`, `calf_raise`) if time remains.
5. Item time = `sets × (reps × secPerRep or holdSec) × (perSide ? 2 : 1) + (sets − 1) × restSec + 10 s transition`. Adjust sets (min 1) to land within `targetSec ± 30` (default 360). Never exceed `targetSec + 30`. Max 5 items including the warm-up.
6. `rationale` lists each tag (and side) with the exercise ids chosen for it; with no tags, a general maintenance routine with rationale `general`.
7. Ids: deterministic from `seed` when provided (hash), else `crypto.randomUUID()`.
- `buildAssignedRoutine(ids, opts)`: validates ids against the library (throw on unknown), computes timing, `source: "clinician"`, `assignedByLabel: "Assigned by your physiotherapist"`.
- `computeAdherence(logs, days, now)`: target one session per day; `plannedSessions = days`; `completedSessions`, `partialSessions`, `streakDays` (consecutive days ending today with a completed session), `byDay` (UTC date keys, oldest first). Document the UTC choice.
- `listExercises`, `getExercise`, `getLibraryVersion`.

## Tests
Determinism with a seed; total time within bounds for many tag combinations; pain withholding; only library ids; per-side timing; experience filtering; unknown id rejected in `buildAssignedRoutine`; adherence streak/date math across month boundaries; demo keyframe sanity via the rig. Run `npx vitest run packages/core` and `npx tsc -p packages/core --noEmit` until clean.
