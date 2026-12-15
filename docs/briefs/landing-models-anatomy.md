# Brief: landing-models-anatomy (apps/landing/src/models — contract, materials, anatomical models)

Runs after research-3d (`docs/reference/r3f-drei-three.md`). The hero agent and the figures agent build against the contract you create, so create `types.ts`, `meta.ts`, `VariationModel.tsx` and the materials API **first** (within your first steps), then the models.

**Owns:** `apps/landing/src/models/**` (except `models/figures/**` and `models/passport/**`, which the figures agent creates later), `apps/landing/model-lab.html` and `apps/landing/src/models/lab/**` (dev-only lab page served by the Vite dev server; not part of the production build).
**Read:** DESIGN_SYSTEM §1, §2.6, §5; MASTER_PROMPT Parts 3.2, 3.6, 14, 15, 21; `docs/reference/r3f-drei-three.md`.
**Port:** dev server 4185 (`npx vite --port 4185 --strictPort` from `apps/landing` with `MG_VITE_CACHE_DIR=node_modules/.vite-models-anatomy`), then `http://localhost:4185/model-lab.html`.

## Contract (other agents depend on this; keep it stable)
`models/types.ts`:
```ts
export type VariationId = 'jump-landing' | 'squat' | 'running' | 'knee-alignment' | 'symmetry' | 'fatigue-drift' | 'coaching' | 'passport';
export type RenderMode = 'anatomy' | 'analysis';
export type ModelQuality = 'high' | 'low';
export interface VariationModelProps {
  id: VariationId;
  mode: RenderMode;            // anatomy = State A look, analysis = State B look
  accent: string;              // hex, the variation accent (DESIGN_SYSTEM §2.6)
  secondaryAccent: string;     // hex
  clippingPlanes?: THREE.Plane[]; // world-space planes applied to EVERY material (the line wipe)
  appear?: number;             // 0..1 dissolve amount for transitions, 1 = fully visible (default 1)
  quality?: ModelQuality;      // 'low' for mobile / low power
  reducedMotion?: boolean;     // no idle animation when true
}
export interface ModelMeta { id: VariationId; height: number; width: number; inertia: number; defaultYaw: number; label: string; }
```
`models/meta.ts`: `MODEL_META: Record<VariationId, ModelMeta>`.
`models/VariationModel.tsx`: `export function VariationModel(props: VariationModelProps)` — a switch rendering the right model; ids owned by the figures agent (`running`, `fatigue-drift`, `coaching`, `passport`) render a tasteful neutral placeholder until that agent wires its components here.
`models/index.ts` re-exports the contract, `VariationModel`, `MODEL_META`, the materials hook and `StudioLighting`.

Conventions: the model's local origin is the **hang point** (a small eyelet/hanger is part of every model so the hero's line attaches physically); the model hangs along **−y**; centred on x/z; `height` 1.6–2.2 world units, `width` ≤ 1.6. Models must render correctly with the hero rendering them **twice** (once per mode, with complementary clipping planes), so geometry is shared/cached and only materials differ.

## Materials (`models/materials/**`)
- `useModelMaterials({ mode, accent, secondaryAccent, clippingPlanes, appear, quality })` returns memoised materials; updates uniforms/colours/planes without recreating materials each render.
- Shared shader patch (`onBeforeCompile`) on all materials: world-space 3D noise **dissolve** (`uAppear`, edge glow in the accent colour), and clipping enabled.
- Anatomy set (State A, realistic and premium): bone (warm ivory ≈ #E9E1D0 with subtle variation, roughness ≈ 0.55, light sheen, fake subsurface wrap lighting), articular cartilage (pearly blue-white, low roughness, clearcoat, slight translucency faked with fresnel; real transmission only on `high`), meniscus (fibrocartilage off-white), ligaments and tendons (fibrous: procedural striation normal map from a canvas texture, warm tint), retroreflective motion-capture markers (small grey spheres, clearcoat) at key landmarks.
- Analysis set (State B, technical): graphite body with fresnel rim in the accent, iso-contour lines (shader), emissive landmark markers, thin measurement lines/arcs in accent/secondary colours, optional faint wireframe overlay.
- `StudioLighting` component (`mode` prop): key/fill/rim lights + a procedural environment built with drei `<Environment>` + `<Lightformer>` children (**no network HDRs**), soft contact shadow optional. Both the lab and the hero use it so the look is consistent.

## Models (`models/anatomy/**`)
Technique: sculpt bones from signed distance functions (smooth unions/subtractions of capsules, ellipsoids, superellipsoids) and mesh them with marching cubes or surface nets (write a compact mesher or use the three addon), smooth normals, cache geometry at module level; generate in a Web Worker when it takes > 50 ms (Vite worker syntax) with a synchronous fallback; `low` quality uses a coarser grid. Log generation time and triangle counts in the lab. Budget: ≤ 300k triangles per model on `high`, ≤ 80k on `low`.
1. **Knee joint** (the hero's default object; scientifically informed proportions): distal femur with medial and lateral condyles, intercondylar notch and trochlear groove; proximal tibia with plateau, tibial eminence and tuberosity; fibular head; patella (anterior) with quadriceps tendon above and patellar tendon to the tuberosity; medial (C-shaped) and lateral (more circular) menisci on the plateau; ACL and PCL crossing in the notch; MCL (broad flat band) and LCL (cord to the fibular head); cartilage caps; shafts truncated with clean polished cut faces like a premium anatomical specimen. Motion-analysis markers on lateral epicondyle, patella, tibial tuberosity, lateral malleolus direction. Analysis mode adds a flexion-angle arc and a hip–knee–ankle axis hint.
2. **Lower limb assembly** (single leg: femur, knee from #1 or a coarser variant, tibia/fibula, simplified anatomical foot) posable by knee flexion and ankle angle.
3. **Pelvis + two legs** assembly posable (hip flexion, knee flexion, valgus, ankle) for squat and symmetry.
Variations (each a distinct configuration with its own analysis overlays and subtle idle motion unless reduced motion):
- `jump-landing`: single limb in a landing posture (knee ≈ 45° flexed, ankle dorsiflexed), ground-contact disc and a vertical load arrow in analysis mode.
- `squat`: pelvis + legs in a deep squat posture; depth arc and knee-tracking lines in analysis mode.
- `knee-alignment`: the knee joint seen frontally with hip–knee–ankle alignment axis and a knee-in angle arc (analysis), markers in anatomy.
- `symmetry`: pelvis + legs standing; left/right load plates under the feet with L/R labels (sky / lavender) in analysis mode.

## Lab page + checks
`model-lab.html` + `src/models/lab/main.tsx`: grid or selector of every variation × mode × theme background (ivory `#F5F0E6` for anatomy, lab-dark `#1A1830` for analysis), a toggle for clipping (a moving plane) and dissolve (`appear` slider), and a stats readout. Iterate with screenshots at 1440×900 until the knee reads as a premium, realistic anatomical model (not a toy, not an icon) in both modes. Show the dissolve and clipping working. `npx tsc -p apps/landing --noEmit` clean; add small vitest tests for the mesher (non-empty, no NaN, closed bounds) and materials hook behaviour if feasible.

Report: the final contract (exact exports), meta values, performance numbers, and screenshots paths.
