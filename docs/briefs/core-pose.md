# Brief: core-pose (packages/core — live tracking, quality gate, synthetic rig)

**Owns:** `packages/core/src/pose/filters.ts`, `pose/tracking.ts`, `pose/geometry.ts` (may extend), `packages/core/src/quality/**`, `packages/core/src/rig/**`, `packages/core/src/util/**` (may add helpers such as a seeded PRNG), and tests next to them (`*.test.ts`). Do not change `src/types.ts` or `src/pose/landmarks.ts` signatures; if a type must change, report it.
**Specs:** `docs/ANALYSIS_SPEC.md` §1–§3, §5, §12, §13. Types in `packages/core/src/types.ts`. Replace every `notImplemented(...)` in your files with real code, keeping the exported signatures.

## 1. Live smoothing (`pose/filters.ts`)
- `OneEuroFilter` (Casiez et al.), handles irregular timestamps, first sample passthrough, `reset()`.
- `PoseSmoother.push(frame)`: One Euro on x, y, z for all 33 image landmarks and world landmarks; visibility EMA α=0.5; a landmark whose raw visibility < 0.5 holds its last good smoothed value for ≤ `holdMs` (150 ms) and is listed in `held`; after that it is passed through with its low visibility (missing). When `frame.landmarks` is null, emit null (after the hold window) and reset per-landmark filters after a long gap (> 500 ms) so the filter does not drag stale values.

## 2. Tracking monitor (`pose/tracking.ts`)
`TrackingMonitor.update(rawFrame, held?)` returns `TrackingState`:
- `confidence` = mean visibility over `REQUIRED_FOR_ANALYSIS`; `lowerLimbConfidence` over `LOWER_LIMB`.
- Glitch detection per ANALYSIS_SPEC §3.3 using `TL` (option or a running median from good frames).
- Status: `no_person` (null landmarks), `lost` (no frame with all required landmarks usable for `lostAfterMs`, default 500), `degraded` (lower-limb confidence < 0.6 or glitches present or held landmarks in the lower limb), else `tracking`.
- Real movement vs tracking failure (§12): coherent fast motion of connected joints with visibility ≥ 0.5 is movement; an isolated jump with low neighbour motion or a visibility collapse is a failure.

## 3. Quality gate (`quality/gate.ts`)
`evaluateQuality(input)` implements every check in §13 with exact thresholds and plain-language `message` + `fix`. Rules:
- Return `pending` checks (not failures) when the window has < 10 frames.
- `full_body`: list missing `regions` and the `edge` they leave through (top/bottom/left/right), e.g. message "Feet are out of frame", fix "Move the camera back or tilt it down so your feet are visible." Arms are a non-required warning.
- Direction words: the camera faces the person in both front and rear camera use, so in RAW frame coordinates moving toward **+x** means the person moves to **their own left**. Phrase framing fixes from the user's point of view ("Move a little to your left"). The `mirrored` flag only affects how overlays are drawn, not the instruction.
- `lighting` and `camera_motion` use `input.stats` (latest few samples; tolerate missing optional fields with `pending`).
- `stability` only applies when `input.expectStill` is true (otherwise `pass` with message "Not checked while moving").
- `view_angle`: live view detection (SWR median over the window) vs `input.protocol.view`; plus camera height via midHip y.
- `primaryIssue`: the first failing required check in this priority: person_present, full_body, distance, view_angle, framing, lighting, occlusion, camera_motion, stability.
- `QualityGate.update(report, nowMs)`: opens after all required checks pass continuously for `holdMs`; then counts down `countdownMs`; any required failure resets.
- Budget: < 2 ms for a 45-frame window.

## 4. Synthetic rig (`rig/**`)
Purpose: deterministic, anatomically plausible MediaPipe-compatible poses for exercise demos, landing visuals, the labelled landing demo, and analysis test fixtures. It must never be used to produce user results.
- Coordinate convention (document it in a header comment and test it): world landmarks in metres, origin between the hips, **+y down** (MediaPipe convention), the person faces the camera along the camera axis. For a frontal camera, the person's **left** hip/knee/ankle must project to a **larger image x** than the right ones (camera faces the person). Left/right labels are anatomical.
- `poseFromRig(pose, body)`: forward kinematics with standard anthropometric segment proportions (e.g. from height: thigh ≈ 0.245 H, shank ≈ 0.246 H, foot, torso, upper arm, forearm, head landmarks for nose/eyes/ears/mouth). All 33 landmarks. Joint angle semantics as documented in `RigPose` (types.ts). `kneeValgus` displaces the knee medially in the frontal plane while keeping hip and ankle positions consistent. `pelvisDrop` lowers the pelvis (squat) with feet planted (solve knee/hip flexion consistently or document that callers supply consistent angles; feet must stay on the ground for standing clips unless `rootLift` is set).
- `projectToImage(world, camera)`: pinhole projection (camera position from `view`, `distanceM`, `heightM`, `fovDeg`, `width`, `height`, `facing` for sagittal), normalised output, `z` relative depth like MediaPipe, visibility model: 0.95–0.99 for clearly visible landmarks, reduced (0.4–0.8) for far-side limbs in sagittal view, low for out-of-frame points.
- `interpolateRigPose`, `sampleDemo` (smooth easing, looping).
- `sampleClip(clip, t, params, rep)`: realistic timing and kinematics for `standing`, `squat` (≈2.4 s per rep, depth param, valgus at the bottom, trunk lean, weight shift, fatigue drift growing with `rep`), `jump_landing` (stand → countermovement ≈0.5 s → flight ≈0.4 s with `rootLift` → initial contact → flexion with `landingFlexion` excursion → stabilisation sway decaying over ≈1 s; per-foot contact offset; valgus at landing), `single_leg_squat` (alternating stance side per rep or param), `running` (in-place gait cycle at `cadence`, `overstride`, vertical oscillation, arm swing).
- `synthesizeSession(spec)` and an extra export `synthesizeSessionWithTruth(spec)` returning `{ session, truth }` where truth contains rep start/bottom/end times, initial-contact times per side, strike times per side and the requested parameters, so analysis tests can check accuracy. Deterministic seeded PRNG (e.g. mulberry32). Default camera: frontal for jump/squat/single-leg, sagittal for running. fps default 30 with ±2 ms timestamp jitter, Gaussian-ish noise (default 0.002 normalised), optional dropouts (null frames or low-visibility landmarks). Include both image and world landmarks.

## 5. Tests (vitest, `packages/core/src/**/*.test.ts`)
Filters (step response settles, jitter RMS reduced ≥ 50% on noisy static input, hold/expiry), tracking (glitch flagged; coherent fast squat descent not flagged; lost after timeout), quality (each check has pass and fail cases built from rig poses projected with different cameras: too close, too far, feet cut off, side-on when frontal is required, dark stats, moving background), rig (segment lengths constant across poses ±1 mm; frontal left/right x-ordering; knee flexion computed from world landmarks matches requested ±2°; valgus produces medial displacement; feet on ground for standing clips; determinism with same seed). Run `npx vitest run packages/core` and `npx tsc -p packages/core --noEmit` until clean.

Report the exact exported names you added (other agents depend on them), especially `synthesizeSessionWithTruth` and its `truth` shape.
