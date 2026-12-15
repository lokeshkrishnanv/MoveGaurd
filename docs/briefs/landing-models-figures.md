> **LEAN SCOPE (usage limit, overrides below):** build the four figures quickly from the rig skeleton (instanced spheres + capsules with the shared materials; no sculpting); passport = a clean rounded card with a printed chart texture. Wire them into VariationModel. At most 3 screenshots.

# Brief: landing-models-figures (apps/landing/src/models — figure models and the Risk Passport object)

Runs after landing-models-anatomy (contract, materials, StudioLighting and the lab exist; read `apps/landing/src/models/**` first) and after core-pose (the rig exists in `@moveguard/core`). Runs in parallel with landing-hero.

**Owns:** `apps/landing/src/models/figures/**`, `apps/landing/src/models/passport/**`; you may edit `models/VariationModel.tsx`, `models/meta.ts` and the lab page entries to wire your four variations (the anatomy agent has finished; the hero agent only imports these files).
**Read:** the anatomy agent's code and report notes, `packages/core/src/rig/**` (`poseFromRig`, `sampleClip`), DESIGN_SYSTEM §2.6, MASTER_PROMPT Parts 3.6, 14, 15.
**Port:** dev server 4186 (`MG_VITE_CACHE_DIR=node_modules/.vite-models-figures`).

## Mannequin figure (`figures/Mannequin.tsx`)
A premium anatomical mannequin driven by the shared rig (`poseFromRig` → 33 landmarks): sculpted bone-like segments (skull, ribcage hint, spine, pelvis basin, humerus, forearm, femur, tibia, foot) built once (lathe/capsule/SDF), positioned each frame from landmark pairs (midpoint, orientation, length), joints as subtle spheres, motion-capture markers at the 33 landmark positions in analysis mode with thin connecting bones (this is the "33 landmarks" visual language of the product). Uses the shared materials hook (anatomy/analysis, clipping planes, dissolve). Hangs from its own hanger at the origin per the contract (e.g. a minimal suspension harness/frame attached at the upper back or a hanging plinth: choose the most elegant physically plausible attachment, it must read as hanging from the line).

## Variations
- `running`: the mannequin mid-stride animating an in-place gait loop from `sampleClip('running', t, {cadence: 170})`; analysis mode adds a short motion trail of 3–4 previous poses and foot-strike markers.
- `fatigue-drift`: 5 ghost poses at the bottom of a squat (rep 1 → rep 5) built from `sampleClip('squat', bottomTime, { kneeValgusL/R increasing, depth decreasing, fatigueDrift })`, layered with increasing translucency; analysis mode colours them along a golden → orange ramp and shows the knee-in angle growth with small mono labels (illustrative, no claims).
- `coaching`: the mannequin performing a slow squat loop with feedback indicators: soft pulsing rings at the knees when the knee-in angle exceeds a threshold, a small chevron cue near the knee showing the correction direction, and concentric sound-wave rings near the head (coach voice) in analysis mode. Subtle, purposeful motion only.
- `passport` (`passport/PassportObject.tsx`): a crafted 3D Risk Passport: a thick card/booklet with an embossed MoveGuard mark on a linen-textured cover (procedural canvas texture), slightly open to reveal a page with a printed trend line and assessment tiles; analysis mode: graphite card with luminous data lines and a stacked timeline of assessment tiles rising (progress). No real personal data, generic labels only ("Assessment 1 … 4").
All four respect `quality` ('low' reduces geometry, trail length, ghost count) and `reducedMotion` (static poses).

## Checks
Extend the lab with your variations; screenshot each in both modes and both backgrounds; check clipping and dissolve work on every material; verify consistent style with the anatomy models. `npx tsc -p apps/landing --noEmit` clean. Report performance and anything the hero agent should know (heights, recommended camera distance per variation).
