# R3F 9.8 + drei 10.7 + three 0.187: practical reference for MoveGuard 3D

Installed (root `node_modules`): `three@0.187.0`, `@types/three@0.187.0`, `@react-three/fiber@9.8.2`, `@react-three/drei@10.7.9`, `@react-three/postprocessing@3.2.2`, `postprocessing@6.39.6`, `n8ao@2.1.1`, `react@19.3.1`, `three-stdlib@2.36.1`, `troika-three-text@0.52.5`.

Verification tags used below:
- **[R]** runtime-verified in headless Chrome + SwiftShader (the `scripts/shoot.mjs` setup), Vite production build and Vite dev server (StrictMode on). Scratch app: `.agent-builds/research-3d/` (`src/verify-r3f.tsx`, `src/materialPatch.ts`, `src/surfaceNets.ts`, `test-mesher.mjs`), screenshots in `.agent-builds/research-3d/shots/`.
- **[T]** type-checked against the installed types (`npx tsc -p .agent-builds/research-3d/tsconfig.json` and the brief's single-file command: both clean). Every `ts`/`tsx` block in this document was extracted into `src/docCheck.tsx` / `src/docMesher.ts` and type-checks; the document's mesher passes `test-doc-mesher.mjs`; the document's shader patch ran in the probe without shader errors (`shots/doc-patch-check.png`).
- **[S]** read in the installed source (path given where useful).
- **[U]** not verified here; from docs or general knowledge. Treat with care.

---

## 1. Imports and addon paths [T][S]

```ts
import * as THREE from 'three';
import { Canvas, useFrame, useThree, extend, events, type ThreeEvent, type RootState, type RootStore, type EventManager, type ThreeElement } from '@react-three/fiber';
import { Environment, Lightformer, ContactShadows, Line, Html, Billboard, Instances, Instance, RoundedBox, PerformanceMonitor } from '@react-three/drei';
import { EffectComposer, N8AO, SMAA, Bloom, ToneMapping, Vignette } from '@react-three/postprocessing';
import { ToneMappingMode } from 'postprocessing';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { mergeGeometries, mergeVertices, toCreasedNormals } from 'three/addons/utils/BufferGeometryUtils.js';
import { MarchingCubes } from 'three/addons/objects/MarchingCubes.js';
import { LoftGeometry } from 'three/addons/geometries/LoftGeometry.js';
import { Line2 } from 'three/addons/lines/Line2.js';
```

- three 0.187 `package.json#exports` maps `three/addons/*` to `examples/jsm/*`; `three/examples/jsm/*` is still exported. Both are typed by `@types/three`. Use `three/addons/<folder>/<File>.js` (keep the `.js`). Avoid the barrel `three/addons` (`Addons.js`).
- drei and postprocessing use `three-stdlib` internally (a separate copy of the addons on the same `three` core). drei `<Line>` is three-stdlib's `Line2`, not `three/addons`'s. Both work, but `instanceof` does not cross copies; pick one source per feature to avoid duplicate bytes.
- R3F, drei and @react-three/postprocessing are `sideEffects: false`, so named imports tree-shake.
- Only `stats-gl` (drei `<StatsGl>`) carries a nested `three@0.170`. Do not use `<StatsGl>`; everything else resolves the root three.
- `postprocessing@6.39.6` declares peer `three >=0.168 <0.188`: fine now, breaks on a three 0.188 upgrade.
- `onBeforeCompile` and `ShaderChunk` patching are WebGLRenderer-only. Do not switch to `three/webgpu`.
- Node/Vitest: `import('@react-three/drei')` resolves drei's CJS entry (no `exports` field) and loads `three.cjs`, which logs `THREE_CJS_DEPRECATED` [R]. Keep R3F/drei out of unit tests; unit-test the pure TS (physics, wipe geometry, mesher).

## 2. `<Canvas>` (defaults read in `@react-three/fiber/dist/events-e51d7528.esm.js`) [S][T][R]

| Prop | Default / behaviour |
|---|---|
| `gl` | `new WebGLRenderer({ powerPreference: 'high-performance', antialias: true, alpha: true, ...gl })`. Keys that are renderer *properties* (`localClippingEnabled`, `toneMapping`, `toneMappingExposure`, `outputColorSpace`, `transmissionResolutionScale`) are then applied with `applyProps`. Also accepts a renderer instance or `(defaults) => renderer` (may be async). The renderer is created **once** per root; later `gl` changes are shallow-compared and only re-applied, so an inline object literal is fine. |
| `dpr` | `[1, 2]`: clamps `devicePixelRatio`. A range (or the default) follows browser zoom/monitor changes; a fixed number does not. |
| `frameloop` | `'always'`. `'demand'`: renders only after `invalidate()` or any store change. `'never'`: nothing until `advance(timestamp)`. |
| `flat` | `false` gives `ACESFilmicToneMapping`; `true` gives `NoToneMapping`. Ignored when you pass `gl.toneMapping`. |
| `linear` | `false` gives `outputColorSpace = SRGBColorSpace`. Ignored when you pass `gl.outputColorSpace`. |
| `legacy` | `false` sets `ColorManagement.enabled = true`. |
| `shadows` | `false`. `true` sets `PCFSoftShadowMap`, which three 0.187 **removed**: it logs `THREE.WebGLShadowMap: PCFSoftShadowMap has been removed. Using PCFShadowMap instead.` [R]. Use `shadows="percentage"` (PCF), `"basic"`, `"variance"` or a `Partial<WebGLShadowMap>` object. |
| `camera` | `PerspectiveCamera(75, aspect, 0.1, 1000)` at `z = 5`, `lookAt(0,0,0)` unless you give `rotation`. A props object is applied to it; passing `aspect/left/right/top/bottom` (or `manual: true`) stops R3F from updating the projection on resize. A camera instance is used as is. |
| `orthographic` | `false` (`OrthographicCamera(0,0,0,0,0.1,1000)` when true). |
| `raycaster`, `scene` | New instances; a props object is merged in. |
| `events` | `createPointerEvents`, exported as `events`. |
| `eventSource` | The Canvas wrapper `div`. When set, the wrapper gets `pointer-events: none` so DOM layers above can sit on top while the 3D still receives pointers. |
| `eventPrefix` | `'offset'` (uses `event.offsetX/Y`, relative to the event's *target element*; see section 4). |
| `resize` | react-use-measure options; default `{ scroll: true, debounce: { scroll: 50, resize: 0 } }`. |
| `performance` | `{ current: 1, min: 0.5, max: 1, debounce: 200 }`. `state.performance.regress()` drops `current` to `min` for `debounce` ms. |
| `onCreated(state)` | Runs once before the first frame. |
| `onPointerMissed(e)` | A click that hit nothing (pointer moved 2 px or less). |
| other div props | `className`, `style` (merged over `position:relative; width/height:100%; overflow:hidden`), `aria-*` go on the wrapper div. `fallback` is rendered inside `<canvas>`. |

Lifecycle facts [S]: the root is created only when the wrapper has a non-zero size, then the scene mounts **synchronously inside the Canvas's layout effect** (important for the drei `Html` problem, section 13). React contexts and `<StrictMode>` from outside are bridged into the Canvas tree. If WebGL creation fails, the error is rethrown during render: wrap the Canvas in an ErrorBoundary that shows a static, labelled fallback (honest unavailable state). With `alpha: true` and `scene.background = null` the canvas is transparent and DOM layers behind it show through [R].

Hero-style Canvas (all props verified in the probe) [T][R]:

```tsx
<Canvas
  eventSource={heroRef}                 // RefObject<HTMLElement | null> of the hero section
  events={rectEvents}                   // section 4
  frameloop={onScreen ? 'always' : 'never'}
  dpr={[1, isSmall ? 1.5 : 2]}
  camera={{ position: [0, 0, 6], fov: 30, near: 0.1, far: 50 }}
  gl={{ localClippingEnabled: true, toneMapping: THREE.NeutralToneMapping, toneMappingExposure: 1 }}
  style={{ position: 'absolute', inset: 0 }}
  aria-hidden="true"
>
```

## 3. Frame loop, `useThree`, imperative updates

`useFrame((state: RootState, delta: number, xrFrame?) => void, priority = 0)` [S][T]:
- Callbacks run inside the same `requestAnimationFrame` as the render, **before** `gl.render`, sorted by ascending priority (negative first).
- **Any subscriber with `priority > 0` switches off R3F's automatic `gl.render(scene, camera)` for that root** (it keeps a counter of positive subscribers). You must render yourself: `useFrame(({ gl, scene, camera }) => gl.render(scene, camera), 1)`. `<EffectComposer>` uses priority 1. To order work (physics before consumers), use **negative** priorities, never `1`.
- `delta` comes from `state.clock.getDelta()` in seconds. Clamp it (`Math.min(delta, 1/30)`) and run fixed-step physics with an accumulator.
- `state.clock` is a `THREE.Clock`. three 0.187 deprecated Clock and logs `THREE.Clock: This module has been deprecated. Please use THREE.Timer instead.` once per Canvas [R]. `setFrameloop()` (and every `frameloop` prop change) resets `clock.elapsedTime` to 0 [S][R]: after an off-screen pause, `elapsedTime` restarts from 0. Keep your own time accumulator from clamped `delta`.

Silence only that known warning (keeps all other three logs) [T][R]:

```ts
const prev = THREE.getConsoleFunction();
THREE.setConsoleFunction((type, message, ...params) => {
  if (type === 'warn' && message.startsWith('THREE.Clock: This module has been deprecated')) return;
  if (prev) prev(type, message, ...params); else console[type](message, ...params);
});
```

`invalidate(frames?)` requests frames in `'demand'` mode (called inside `useFrame` it requests one more frame). `advance(timestamp)` steps one frame in `'never'` mode. `addEffect(cb)` / `addAfterEffect(cb)` register global before/after-render callbacks outside components; `addTail(cb)` fires when the loop stops. Each returns an unsubscribe function.

`useThree(selector)` re-renders the component only when the selected value changes [S]. Useful selections: `s.size` (CSS px, plus `top/left`), `s.viewport` (world units of the plane through the origin: `width`, `height`, `factor` = px per unit, `distance`, `aspect`, `dpr`, and `getCurrentViewport(camera, target, size)`), `s.camera`, `s.gl`, `s.scene`, `s.invalidate`, `s.setFrameloop`, `s.setDpr`, `s.performance.regress`, `s.pointer`, `s.raycaster`. Read transiently in callbacks with `useStore().getState()` or the `state` argument of `useFrame`.

Imperative per-frame updates: mutate refs (`ref.current.position.set(...)`, `plane.copy(...)`, `uniform.value = ...`) and write DOM styles directly (`el.style.clipPath = ...`) from `useFrame`; never `setState` per frame. Writing the wipe's `clip-path` in `useFrame` lands in the same rAF as the WebGL render [S].

Pause when off-screen [R] (frames stopped while scrolled away and resumed on return):

```tsx
function useOnScreen(ref: RefObject<HTMLElement | null>): boolean {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => setVisible(e.isIntersecting), { rootMargin: '100px' });
    io.observe(el);
    return () => io.disconnect();
  }, [ref]);
  return visible;
}
// <Canvas frameloop={visible ? 'always' : 'never'}>   (use 'demand' for static scenes / reduced motion)
```

## 4. Pointer events on meshes [S][T][R]

- Handlers: `onClick, onContextMenu, onDoubleClick, onWheel, onPointerDown/Up/Move/Over/Out/Enter/Leave/Cancel, onPointerMissed, onLostPointerCapture`, typed `ThreeEvent<PointerEvent>` / `ThreeEvent<MouseEvent>`.
- Only objects that have handlers are raycast; events bubble to ancestors with handlers; `e.stopPropagation()` stops lower hits.
- Event fields: `e.point` (world hit), `e.ray` (fresh every event), `e.pointer` (NDC), `e.unprojectedPoint`, `e.distance`, `e.object`, `e.eventObject`, `e.intersections`, `e.camera`, `e.nativeEvent`, copied native fields (`pointerId`, `pointerType`, `clientX`...), and `e.delta` = px between pointerdown and **click** events only (use it to tell a tap from a drag).
- R3F adds pointer and wheel listeners as **passive**: `preventDefault()` does nothing. Control touch scrolling with CSS `touch-action` (e.g. `pan-y` on the hero), and treat `onPointerCancel` (browser took over to scroll) like pointer-up.
- Raycasting ignores `visible` (three's `Raycaster` never checks it) and ignores clipping planes and shader `discard`. Put handlers on one invisible hit proxy, not on the two clipped copies [R].

Drag with capture (verified: grab, drag off the mesh, release keeps momentum) [R]:

```tsx
const SWING_PLANE = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0); // z = 0, through the anchor
const onDown = (e: ThreeEvent<PointerEvent>) => {
  e.stopPropagation();
  (e.target as Element).setPointerCapture(e.pointerId);   // R3F's wrapper also routes later moves to this mesh
  drag.current.active = true;
  e.ray.intersectPlane(SWING_PLANE, drag.current.target);
};
const onMove = (e: ThreeEvent<PointerEvent>) => {
  if (drag.current.active) e.ray.intersectPlane(SWING_PLANE, drag.current.target); // stored hit is stale, ray is fresh
};
const onUp = (e: ThreeEvent<PointerEvent>) => {
  (e.target as Element).releasePointerCapture(e.pointerId);
  drag.current.active = false;
};
<mesh visible={false} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
  <capsuleGeometry args={[0.28, 0.9, 4, 12]} />
</mesh>
```

DOM layers above the canvas: `eventPrefix='offset'` is wrong when the event target is an overlay child (offsets become relative to that child); `'client'` only works when the canvas sits at the viewport origin. Use a custom compute that measures the canvas, and skip events that start on interactive DOM (R3F skips raycasting when `raycaster.camera` is left unset, so nothing is hit) [S][R: a drag starting on a `<button>` over the model was ignored, a drag on the model worked]:

```ts
export function rectEvents(store: RootStore): EventManager<HTMLElement> {
  const base = events(store);
  return {
    ...base,
    compute(event, state) {
      const t = event.target instanceof Element ? event.target : null;
      if (t?.closest('a, button, input, select, textarea, label, [role="tab"], [data-no-3d]')) return;
      const r = state.gl.domElement.getBoundingClientRect();
      state.pointer.set(((event.clientX - r.left) / r.width) * 2 - 1, -((event.clientY - r.top) / r.height) * 2 + 1);
      state.raycaster.setFromCamera(state.pointer, state.camera);
    },
  };
}
```

drei `useCursor(hovered, 'grab', 'auto')` sets `document.body.style.cursor` [T].

## 5. World to screen, screen to plane, the split plane [R]

```ts
const _ndc = new THREE.Vector3();
/** World -> CSS px relative to the canvas. false if outside the depth range (behind the camera). */
export function worldToCanvasPx(world: THREE.Vector3, camera: THREE.Camera, size: { width: number; height: number }, out: THREE.Vector2): boolean {
  _ndc.copy(world).project(camera); // uses camera.matrixWorldInverse + projectionMatrix
  out.set(((_ndc.x + 1) / 2) * size.width, ((1 - _ndc.y) / 2) * size.height);
  return _ndc.z >= -1 && _ndc.z <= 1;
}

const _p = new THREE.Vector2(), _rc = new THREE.Raycaster();
/** Canvas CSS px -> point on `plane` (null when parallel or behind). */
export function canvasPxToPlane(x: number, y: number, size: { width: number; height: number }, camera: THREE.Camera, plane: THREE.Plane, out: THREE.Vector3) {
  _p.set((x / size.width) * 2 - 1, -(y / size.height) * 2 + 1);
  _rc.setFromCamera(_p, camera);
  return _rc.ray.intersectPlane(plane, out);
}

const _eye = new THREE.Vector3();
/** Plane through eye, anchor and hang point projects exactly onto the screen line anchor->hang. */
export function updateSplitPlanes(camera: THREE.Camera, anchor: THREE.Vector3, hang: THREE.Vector3,
  sideA: THREE.Plane, sideB: THREE.Plane, pointOnA: THREE.Vector3): void {
  _eye.setFromMatrixPosition(camera.matrixWorld);
  sideA.setFromCoplanarPoints(_eye, anchor, hang);          // normal = (hang - anchor) x (eye - anchor)
  if (sideA.distanceToPoint(pointOnA) < 0) sideA.negate();  // keep side A where pointOnA is (e.g. far screen-left)
  sideB.copy(sideA).negate();
}
```

- Call `camera.updateMatrixWorld()` before projecting if the camera changed this frame (the renderer only updates it inside `render`, after `useFrame`). Run physics first, then planes, then the DOM wipe polygon, all from the same projected points [R: projected anchor matched the cable top pixel].
- Orthographic camera: use the view direction instead of the eye: `sideA.setFromCoplanarPoints(tmp.copy(anchor).add(camera.getWorldDirection(dir)), anchor, hang)`, then the same sign check.
- `Plane.setFromNormalAndCoplanarPoint`, `distanceToPoint`, `projectPoint`, `negate`, `copy` all exist [T].

## 6. Clipping planes [S][T][R]

- Enable once: `gl={{ localClippingEnabled: true }}`.
- `material.clippingPlanes = [plane]` (world space). Points with **negative** signed distance are discarded, so the normal points to the kept side. `clipIntersection` (default `false`: any plane clips; `true`: only the intersection is clipped). `clipShadows` (default `false`).
- The plane **count** is compiled into the shader (`NUM_CLIPPING_PLANES`): keep the array length constant and mutate the `Plane` objects each frame (no recompile). To "turn off" a plane without recompiling, keep everything on its positive side, e.g. `plane.set(UP, 1e6)` (distance = n·p + 1e6 > 0).
- Supported: all built-in materials, `LineMaterial` (it sets `clipping: true`), custom `ShaderMaterial` with `clipping: true` plus the four chunks (section 9). Not affected: DOM (`Html`), raycasting, ContactShadows/AccumulativeShadows depth passes (they use `scene.overrideMaterial`).
- Two complementary renders (`planeA` and `planeA.clone().negate()`) give a gap-free seam [R].
- **Do not set `alphaToCoverage: true`** on those two materials: it fades each side's coverage at the plane and the background shows through as a light hairline along the split [R: `shots/seam-a2c-zoom.png` vs `seam-noa2c-zoom.png`].
- Set `clipShadows: true` if the clipped copies cast shadows.

## 7. MeshPhysicalMaterial (three 0.187) [T][S]

| Property | Default | Notes |
|---|---|---|
| `sheen`, `sheenColor`, `sheenRoughness` | 0, `#000`, 1 | Soft velvet rim; cheap. `sheenColor` defaults to black, so sheen is invisible until you set it. |
| `clearcoat`, `clearcoatRoughness`, `clearcoatNormalMap` | 0, 0 | Second specular layer: cartilage, markers. |
| `transmission`, `thickness`, `ior` | 0, 0, 1.5 | `opacity` must stay 1. `thickness` (mesh units) makes it a volume. |
| `attenuationColor`, `attenuationDistance` | `#fff`, `Infinity` | Volume tint with transmission. |
| `iridescence`, `iridescenceIOR`, `iridescenceThicknessMinimum/Maximum` | 0, 1.3, 100, 400 | `iridescenceThicknessRange` is **deprecated since r187**. |
| `specularIntensity`, `specularColor` | 1, `#fff` | Dielectric specular control. |
| `diffuseRoughness` | 0 | New: EON rough-diffuse model (clay/chalky bone look). |
| `retroreflectivity` | 0 | New in 0.187: retroreflective lobe, made for "reflective tape". Ideal for motion-capture markers. |
| `dispersion`, `anisotropy`, `anisotropyRotation` | 0 | Extra cost; not needed. |

Cost [S]: `sheen`, `clearcoat`, `iridescence`, `transmission`, `dispersion`, `anisotropy`, `retroreflectivity`, `diffuseRoughness` are setters that bump `material.version` when crossing 0, which **recompiles** the program. Pick values per quality level at creation, not by animating through 0. Transmission is the expensive one: while any transmissive object is visible, three renders all opaque objects again into an MSAA (at least 4 samples) half-float render target with mipmaps, every frame, sized by `renderer.transmissionResolutionScale` (default 1; 0.5 is much cheaper). Transmissive objects do not see each other. Use transmission only on `quality='high'`; fake translucency with the rim/wrap patch otherwise.

Verified anatomy starting point (rendered in the probe) [R]:

```ts
new THREE.MeshPhysicalMaterial({
  color: '#E9E1D0', roughness: 0.55, metalness: 0, sheen: 0.35, sheenRoughness: 0.6, sheenColor: '#fff4e2',
  clearcoat: 0.15, clearcoatRoughness: 0.5, specularIntensity: 0.6, ior: 1.45, diffuseRoughness: 0.3,
  transmission: high ? 0.15 : 0, thickness: 0.2, attenuationColor: '#f2d9c4', attenuationDistance: 0.5,
  clippingPlanes: [planeA], clipShadows: true,
});
```

## 8. `onBeforeCompile` patch: dissolve, fresnel rim, fake SSS wrap [S][T][R]

Anchors present in three 0.187 `meshphysical.glsl.js` (used by Standard and Physical): vertex `#include <common>`, `#include <begin_vertex>` (declares `transformed`), `#include <project_vertex>` (declares `mvPosition`, applies `instanceMatrix`); fragment `#include <common>`, `#include <clipping_planes_fragment>` (first line of `main`, the right place to `discard`), `#include <normal_fragment_begin>` (declares view-space `normal`), `#include <emissivemap_fragment>` (after normal maps; `totalEmissiveRadiance` is writable), `#include <lights_physical_pars_fragment>` (contains `RE_Direct_Physical`), `#include <opaque_fragment>` (writes `gl_FragColor`; `output_fragment` no longer exists), `#include <tonemapping_fragment>`, `#include <colorspace_fragment>`. Available: `vViewPosition` (= `-mvPosition.xyz`), `uniform bool isOrthographic`.

This code compiled and rendered on MeshPhysicalMaterial (with sheen/clearcoat/transmission) and MeshStandardMaterial in the production probe; the same GLSL also ran in dev with StrictMode [R] (`shots/dissolve-compare.png` shows uAppear 0.25 / 0.55 / 0.85):

```ts
export interface MgPatchUniforms {
  [name: string]: THREE.IUniform;
  uAppear: THREE.IUniform<number>; uEdgeWidth: THREE.IUniform<number>; uEdgeColor: THREE.IUniform<THREE.Color>;
  uNoiseScale: THREE.IUniform<number>; uRimColor: THREE.IUniform<THREE.Color>; uRimPower: THREE.IUniform<number>;
  uRimStrength: THREE.IUniform<number>; uWrap: THREE.IUniform<number>; uSssColor: THREE.IUniform<THREE.Color>;
}
export const createPatchUniforms = (): MgPatchUniforms => ({
  uAppear: { value: 1 }, uEdgeWidth: { value: 0.06 }, uEdgeColor: { value: new THREE.Color('#ff5fa2') },
  uNoiseScale: { value: 6 }, uRimColor: { value: new THREE.Color('#ff5fa2') }, uRimPower: { value: 3 },
  uRimStrength: { value: 0 }, uWrap: { value: 0 }, uSssColor: { value: new THREE.Color('#ffb59a') },
});

const FRAG_DECL = /* glsl */ `#include <common>
varying vec3 vMgObjPos;
uniform float uAppear; uniform float uEdgeWidth; uniform vec3 uEdgeColor; uniform float uNoiseScale;
uniform vec3 uRimColor; uniform float uRimPower; uniform float uRimStrength; uniform float uWrap; uniform vec3 uSssColor;
float mgHash( vec3 p ) { p = fract( p * 0.1031 ); p += dot( p, p.zyx + 31.32 ); return fract( ( p.x + p.y ) * p.z ); }
float mgValueNoise( vec3 p ) {
  vec3 i = floor( p ); vec3 f = fract( p ); vec3 u = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( mgHash( i ), mgHash( i + vec3( 1, 0, 0 ) ), u.x ), mix( mgHash( i + vec3( 0, 1, 0 ) ), mgHash( i + vec3( 1, 1, 0 ) ), u.x ), u.y ),
              mix( mix( mgHash( i + vec3( 0, 0, 1 ) ), mgHash( i + vec3( 1, 0, 1 ) ), u.x ), mix( mgHash( i + vec3( 0, 1, 1 ) ), mgHash( i + vec3( 1, 1, 1 ) ), u.x ), u.y ), u.z );
}
float mgFbm( vec3 p ) { return 0.5333 * mgValueNoise( p ) + 0.2667 * mgValueNoise( p * 2.03 ) + 0.1333 * mgValueNoise( p * 4.01 ) + 0.0667 * mgValueNoise( p * 8.07 ); }`;

const FRAG_DISSOLVE = /* glsl */ `#include <clipping_planes_fragment>
float mgEdge = 0.0;
{
  float mgN = clamp( ( mgFbm( vMgObjPos * uNoiseScale ) - 0.5 ) * 2.4 + 0.5, 0.0, 1.0 ); // fbm clusters near 0.5: stretch
  float mgTh = mix( - uEdgeWidth, 1.0 + uEdgeWidth, uAppear );                         // 0 = all gone, 1 = all kept
  if ( mgN > mgTh ) discard;
  mgEdge = smoothstep( mgTh - uEdgeWidth, mgTh, mgN );
}`;

const FRAG_EMISSIVE = /* glsl */ `#include <emissivemap_fragment>
{
  vec3 mgViewDir = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );
  float mgFres = pow( 1.0 - saturate( dot( normal, mgViewDir ) ), uRimPower );
  totalEmissiveRadiance += uRimColor * ( mgFres * uRimStrength ) + uEdgeColor * ( mgEdge * 3.0 );
}`;

const DIFFUSE_LINE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const DIFFUSE_WRAPPED = DIFFUSE_LINE + /* glsl */ `
  {
    float mgNL = dot( geometryNormal, directLight.direction );
    float mgWrapNL = saturate( ( mgNL + uWrap ) / ( 1.0 + uWrap ) );
    reflectedLight.directDiffuse += ( mgWrapNL - saturate( mgNL ) ) * directLight.color * uSssColor * diffuseBRDF;
  }`;

function replaceOnce(src: string, anchor: string, replacement: string, label: string): string {
  if (!src.includes(anchor)) { if (import.meta.env.DEV) console.warn(`[mg-patch] anchor missing: ${label}`); return src; }
  return src.replace(anchor, replacement);
}

export function applyMgPatch(material: THREE.MeshStandardMaterial, uniforms: MgPatchUniforms): void {
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms); // shared by reference: set uniforms.uAppear.value, no needsUpdate
    shader.vertexShader = replaceOnce(replaceOnce(shader.vertexShader, '#include <common>', '#include <common>\nvarying vec3 vMgObjPos;', 'v common'),
      '#include <project_vertex>', `#include <project_vertex>
{ vec4 mgP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    mgP = instanceMatrix * mgP;
  #endif
  vMgObjPos = mgP.xyz; }`, 'project_vertex');
    let fs = replaceOnce(shader.fragmentShader, '#include <common>', FRAG_DECL, 'f common');
    fs = replaceOnce(fs, '#include <clipping_planes_fragment>', FRAG_DISSOLVE, 'clipping_planes_fragment');
    fs = replaceOnce(fs, '#include <emissivemap_fragment>', FRAG_EMISSIVE, 'emissivemap_fragment');
    fs = replaceOnce(fs, '#include <lights_physical_pars_fragment>',
      replaceOnce(THREE.ShaderChunk.lights_physical_pars_fragment, DIFFUSE_LINE, DIFFUSE_WRAPPED, 'RE_Direct_Physical'), 'lights_physical_pars');
    shader.fragmentShader = fs;
  };
  material.customProgramCacheKey = () => 'mg-patch-v1'; // include every flag that changes the GLSL
  material.needsUpdate = true;
}
```

Notes:
- Patch once at creation (`useMemo`), then only change uniform values. `onBeforeCompile` runs per material whenever its program is acquired, so shared uniform objects work across many materials [S].
- Noise is in **object space** (`transformed`), so the pattern sticks to the swinging model and is identical in both clipped renders. Use `modelMatrix * mgP` for a world-fixed pattern.
- With `side: FrontSide`, dissolve holes show the background; use `DoubleSide` to see the inner wall. Keep these materials opaque (discard needs no transparency sorting).
- Rim and edge glow go through `totalEmissiveRadiance`, so they are tone-mapped like other emissive light.
- Lines/overlays (`LineMaterial`, ShaderMaterial) do not get this patch: fade them with `opacity` + `transparent`.

## 9. ShaderMaterial, colour management, tone mapping

Minimal ShaderMaterial with clipping and correct output (compiled and rendered [R]):

```ts
new THREE.ShaderMaterial({
  uniforms: { uColor: { value: new THREE.Color('#5ec8ff') } },
  vertexShader: /* glsl */ `#include <common>
    #include <clipping_planes_pars_vertex>
    varying vec3 vN; varying vec3 vV;
    void main() {
      vN = normalize( normalMatrix * normal );
      vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );   // the clipping chunk needs this name
      vV = - mvPosition.xyz;
      gl_Position = projectionMatrix * mvPosition;
      #include <clipping_planes_vertex>
    }`,
  fragmentShader: /* glsl */ `#include <common>
    #include <clipping_planes_pars_fragment>
    uniform vec3 uColor; varying vec3 vN; varying vec3 vV;
    void main() {
      #include <clipping_planes_fragment>
      float f = pow( 1.0 - saturate( dot( normalize( vN ), normalize( vV ) ) ), 2.5 );
      gl_FragColor = vec4( uColor * ( 0.15 + f ), 1.0 );
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
  clipping: true,
  clippingPlanes: [plane],
});
```

three injects `modelViewMatrix`, `projectionMatrix`, `normalMatrix`, `position`, `normal`, `uv`, and GLSL1 style (`varying`, `gl_FragColor`) is converted for WebGL2. Without the last two chunks the output skips tone mapping and sRGB conversion (colours look wrong) [S].

Colour management (r152+ model) [S][T]: `ColorManagement.enabled` is true; hex/CSS colours in materials and `new THREE.Color('#...')` uniforms are converted from sRGB to the linear working space; colour textures (canvas paintings, albedo) need `texture.colorSpace = THREE.SRGBColorSpace`; data textures (normal, roughness, noise) keep the default `NoColorSpace`; output is `SRGBColorSpace`.

Tone mapping constants [T]: `NoToneMapping 0`, `ACESFilmicToneMapping 4` (R3F default, shifts hues and adds contrast), `AgXToneMapping 6` (filmic, desaturates), `NeutralToneMapping 7` (Khronos PBR Neutral: keeps base colours, compresses highlights). Recommended for MoveGuard: `gl={{ toneMapping: THREE.NeutralToneMapping }}` (R3F honours it [R]). For UI-matched flat colours (accent lines, markers) set `toneMapped: false` so a CSS hex renders as the same hex [U visually exact; mechanism from S]. That flag has **no effect under postprocessing** (section 14) [R].

## 10. Environment lighting without network [S][R]

Procedural studio from `<Lightformer>`s: zero requests [R: resource timing and request log empty]. With children (and no `files/preset/map`), `<Environment>` renders its children once into a half-float cube render target (`resolution` 256, `frames` 1, `near` 0.1, `far` 1000) and sets `scene.environment`. Lightformer defaults: `form='rect'`, `intensity=1`, `color='white'`, `scale=1`, `target=[0,0,0]` (looks at it), `toneMapped=false`; forms `'rect' | 'plane' | 'circle' | 'ring' | 'box'`.

```tsx
export function StudioEnvironment({ dark }: { dark: boolean }) {
  return (
    <Environment resolution={256} frames={1} environmentIntensity={dark ? 0.6 : 1}>
      <Lightformer form="rect" intensity={3} color="#ffffff" position={[0, 3, 3]} scale={[6, 2, 1]} />
      <Lightformer form="rect" intensity={1.2} color="#ffe9d6" position={[-4, 1, -1]} scale={[3, 4, 1]} />
      <Lightformer form="ring" intensity={2} color="#dfe8ff" position={[4, 2, -2]} scale={2} />
      <Lightformer form="circle" intensity={0.6} position={[0, -3, 0]} scale={4} />
    </Environment>
  );
}
```

It re-captures when its children change identity (parent re-render) or with `frames={Infinity}` (expensive). Alternative, neutral and cheap [R]:

```tsx
function RoomEnvironmentLighting() {
  const gl = useThree((s) => s.gl), scene = useThree((s) => s.scene);
  useEffect(() => {
    const pmrem = new THREE.PMREMGenerator(gl), room = new RoomEnvironment();
    const target = pmrem.fromScene(room, 0.04);           // returns WebGLCubeRenderTarget in 0.187 types
    scene.environment = target.texture; scene.environmentIntensity = 0.9;
    room.dispose(); pmrem.dispose();
    return () => { if (scene.environment === target.texture) scene.environment = null; target.dispose(); };
  }, [gl, scene]);
  return null;
}
```

drei helpers that fetch remote/unknown assets by default (avoid, or self-host and pass URLs):

| Helper | What it fetches |
|---|---|
| `<Environment preset="...">`, `useEnvironment({ preset })`, `<Stage>` (default `environment='city'`) | `https://raw.githack.com/pmndrs/drei-assets/.../hdri/*.hdr` [R for preset] |
| `<Environment />` with no `files/preset/map/children` | `/px.png … /nz.png` from **your** origin, then throws "Could not load …", taking down the Canvas [R] |
| `<Text>` (troika) without `font`, and any glyph missing from your font | `https://cdn.jsdelivr.net/gh/lojjic/unicode-font-resolver@v1.0.1/...` JSON + `.woff`, from blob-URL workers [R] |
| `useGLTF` / `<Gltf>` with Draco | `https://www.gstatic.com/draco/versioned/decoders/1.5.5/` [S] |
| `useKTX2` / `<Ktx2>` | `https://cdn.jsdelivr.net/gh/pmndrs/drei-assets@master/...` transcoder [S] |
| `<Cloud>` default texture, `<MatcapTexture>`, `<NormalTexture>` | raw githack / jsDelivr drei-assets [S] |
| `useDetectGPU` / `<DetectGPU>` | detect-gpu benchmarks from `https://unpkg.com/detect-gpu@5.0.70/dist/benchmarks` [S] |
| `<FaceLandmarker>` | MediaPipe wasm (jsDelivr) + model (storage.googleapis.com) [S] |

Also: troika rejects WOFF2 (`'woff2 fonts not supported'` in its parser) [S], and our fonts (`@fontsource-variable/*`) ship only `.woff2`. For 3D labels use DOM (section 13) or draw text into a `CanvasTexture` after `await document.fonts.load('500 32px "Atkinson Hyperlegible Mono Variable"')` (family names: `Newsreader Variable`, `Atkinson Hyperlegible Next Variable`, `Atkinson Hyperlegible Mono Variable`) and set `texture.colorSpace = SRGBColorSpace` [U for the canvas route]. CSP note: troika needs `worker-src blob:`; nothing else here does.

## 11. Shadows [S][T]

- Real-time: `shadows="percentage"` on Canvas, `castShadow` on a light (`<directionalLight castShadow shadow-mapSize={[1024, 1024]} />`) and meshes, `receiveShadow` on receivers.
- `<ContactShadows>` defaults: `scale 10, frames Infinity, opacity 1, blur 1, near 0, far 10, resolution 512, smooth true, color '#000000'`. Each frame it re-renders the scene from below with `scene.overrideMaterial` (a MeshDepthMaterial) plus 2 to 4 blur passes. Use `frames={1}` for static setups and `resolution={256}`. The override material ignores your clipping planes and dissolve (full silhouettes), so it is not suitable under the split/dissolving hero object. A hanging object rarely needs it.
- `<AccumulativeShadows>` (with `<RandomizedLight>` children) defaults `frames 40, blend 20, scale 10, alphaTest 0.75, colorBlend 2, resolution 1024`. Converges over frames for static scenes; re-accumulate when objects move. Lab/stills only.
- `<SoftShadows size={25} samples={10} focus={0}>` (PCSS) patches `THREE.ShaderChunk.shadowmap_pars_fragment` **globally** and, because 0.187's PCF uses `sampler2DShadow`, switches `gl.shadowMap.type` to `BasicShadowMap`; it recompiles every material. Avoid in the hero.

## 12. Geometry

Verified constructors [T][R] (all rendered in the probe catalogue):

```ts
// profile: THREE.Vector2[] (x = radius, y = height); points: THREE.Vector3[]; shape: THREE.Shape; sections: THREE.Vector3[][]
const lathe = new THREE.LatheGeometry(profile, 48, 0, Math.PI * 2);        // revolve around +Y; segments default 12
const curve = new THREE.CatmullRomCurve3(points, false, 'centripetal');    // 'centripetal' | 'chordal' | 'catmullrom' (+ tension 0.5)
const tube = new THREE.TubeGeometry(curve, 64, 0.02, 12, false);           // path, tubularSegments, radius, radialSegments, closed
const plate = new THREE.ExtrudeGeometry(shape, { depth: 0.06, bevelEnabled: true, bevelThickness: 0.015, bevelSize: 0.015,
  bevelOffset: 0, bevelSegments: 4, curveSegments: 12, steps: 1 });        // defaults: depth 1, bevelThickness 0.2, bevelSegments 3
const capsule = new THREE.CapsuleGeometry(0.1, 0.6, 8, 24, 1);             // radius, height of the MIDDLE section, capSegs, radialSegs, heightSegs
const loft = new LoftGeometry(sections, { closed: true, capStart: true, capEnd: true }); // NEW addon: skins changing cross-sections
// drei: <RoundedBox args={[w, h, d]} radius={0.05} smoothness={4} bevelSegments={4} creaseAngle={0.4} steps={1} /> (defaults shown)
```

- `LoftGeometry` (`three/addons/geometries/LoftGeometry.js`) is the general case of Lathe/Tube: rings of equal point count, counter-clockwise seen from the end. Good for ligaments, tendons and bone shafts with changing cross-section.
- `BufferGeometryUtils` [T]: `mergeGeometries(geos, useGroups = false)` needs identical attribute sets on all inputs (else it returns `null` with a console error [U message text]); `mergeVertices(geo, tolerance = 1e-4)` welds vertices whose **all** attributes match, so delete `normal`/`uv` first to weld by position, then `computeVertexNormals()`; `toCreasedNormals(geo, creaseAngle)` returns a non-indexed geometry, smooth except across creases.
- `computeVertexNormals()`: area-weighted smooth normals on indexed geometry, flat on non-indexed.

`MarchingCubes` addon (`three/addons/objects/MarchingCubes.js`) [S][R]: a dynamic metaball mesh. `new MarchingCubes(resolution, material, enableUvs = false, enableColors = false, maxPolyCount = 10000)`. Cubic grid only, local domain [-1, 1]^3 (scale the mesh), skips the outer 1 to 2 cells (surfaces touching the boundary get holes), inside means `field > isolation` (default 80) and normals are `-grad(field)`, so for an SDF write `setCell(i, j, k, -sdf)` with `isolation = 0`; call `reset()` before refilling (it clears the normal cache), then `update()`. Output is a non-indexed triangle soup in fixed `DynamicDrawUsage` buffers (`count` vertices via draw range; warns if `maxPolyCount` is exceeded). Fine for blobs, poor for static sculpted anatomy.

### Recommended: SDF + Surface Nets, in a worker, cached at module level [R]

Naive Surface Nets gives an indexed, watertight, consistently wound mesh with one vertex per surface cell and per-axis bounds (no wasted cubic grid); normals come from the SDF gradient. Test results (`node .agent-builds/research-3d/test-mesher.mjs`): 0 open edges, 0 duplicated directed edges, 100 % outward winding, no NaN; femur-like SDF: 26k triangles in about 60 ms at cell 0.01, 72k triangles in about 200 ms at cell 0.006 (Node, single thread). Triangles scale with surface area / cell².

```ts
export type Sdf = (x: number, y: number, z: number) => number; // negative inside
export function sdCapsule(x: number, y: number, z: number, ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number) {
  const pax = x - ax, pay = y - ay, paz = z - az, bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}
export function sdEllipsoid(x: number, y: number, z: number, rx: number, ry: number, rz: number) { // IQ bound approximation
  const k0 = Math.hypot(x / rx, y / ry, z / rz), k1 = Math.hypot(x / (rx * rx), y / (ry * ry), z / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}
export function smin(a: number, b: number, k: number) { const h = Math.max(k - Math.abs(a - b), 0) / k; return Math.min(a, b) - h * h * k * 0.25; }
export const ssub = (a: number, b: number, k: number) => -smin(-a, b, k); // carve b out of a

export function surfaceNets(sdf: Sdf, min: [number, number, number], max: [number, number, number], cell: number) {
  const ox = min[0] - 2 * cell, oy = min[1] - 2 * cell, oz = min[2] - 2 * cell; // 2-cell pad: zero set never touches the grid edge
  const nx = Math.ceil((max[0] - min[0]) / cell) + 5, ny = Math.ceil((max[1] - min[1]) / cell) + 5, nz = Math.ceil((max[2] - min[2]) / cell) + 5;
  const sxy = nx * ny, field = new Float32Array(nx * ny * nz);
  for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[i + j * nx + k * sxy] = sdf(ox + i * cell, oy + j * cell, oz + k * cell);
  const cellVert = new Int32Array(nx * ny * nz).fill(-1), pos: number[] = [];
  const C = [0, 1, nx, nx + 1, sxy, sxy + 1, sxy + nx, sxy + nx + 1], cx = [0, 1, 0, 1, 0, 1, 0, 1], cy = [0, 0, 1, 1, 0, 0, 1, 1], cz = [0, 0, 0, 0, 1, 1, 1, 1];
  const E = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const b = i + j * nx + k * sxy; let mask = 0;
    for (let c = 0; c < 8; c++) if (field[b + C[c]] < 0) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (const [p0, p1] of E) {
      const va = field[b + C[p0]], vb = field[b + C[p1]];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb); sx += cx[p0] + (cx[p1] - cx[p0]) * t; sy += cy[p0] + (cy[p1] - cy[p0]) * t; sz += cz[p0] + (cz[p1] - cz[p0]) * t; n++;
    }
    cellVert[b] = pos.length / 3; pos.push(ox + (i + sx / n) * cell, oy + (j + sy / n) * cell, oz + (k + sz / n) * cell);
  }
  const idx: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    const va = cellVert[a], vb = cellVert[b], vc = cellVert[c], vd = cellVert[d];
    if (va < 0 || vb < 0 || vc < 0 || vd < 0) return;
    if (flip) idx.push(va, vc, vb, va, vd, vc); else idx.push(va, vb, vc, va, vc, vd);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const p = i + j * nx + k * sxy, inside = field[p] < 0;
    if (inside !== (field[p + 1] < 0)) quad(p - nx - sxy, p - sxy, p, p - nx, !inside);   // x-edge, cells in (y,z)
    if (inside !== (field[p + nx] < 0)) quad(p - 1 - sxy, p - 1, p, p - sxy, !inside);   // y-edge, cells in (z,x)
    if (inside !== (field[p + sxy] < 0)) quad(p - 1 - nx, p - nx, p, p - 1, !inside);    // z-edge, cells in (x,y)
  }
  const positions = new Float32Array(pos), normals = new Float32Array(positions.length), e = cell * 0.5;
  for (let v = 0; v < positions.length; v += 3) {
    const x = positions[v], y = positions[v + 1], z = positions[v + 2];
    const gx = sdf(x + e, y, z) - sdf(x - e, y, z), gy = sdf(x, y + e, z) - sdf(x, y - e, z), gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const len = Math.hypot(gx, gy, gz) || 1; normals[v] = gx / len; normals[v + 1] = gy / len; normals[v + 2] = gz / len;
  }
  return { positions, normals, indices: new Uint32Array(idx) };
}
```

To BufferGeometry: `g.setAttribute('position', new THREE.BufferAttribute(m.positions, 3)); g.setAttribute('normal', new THREE.BufferAttribute(m.normals, 3)); g.setIndex(new THREE.BufferAttribute(m.indices, 1)); g.computeBoundingSphere();`

- Workflow: compose the SDF from capsules/ellipsoids with `smin` (blend radius in world units) and `ssub` for notches/grooves; mesh per bone (each bone its own bounds and cell size) and cache the `BufferGeometry` in a module-level `Map` keyed by `id + quality`.
- Worker (Vite): keep the mesher file free of three/React imports; `new Worker(new URL('./mesher.worker.ts', import.meta.url), { type: 'module' })`; post back `{ positions, normals, indices }` with the three `.buffer`s in the transfer list. Avoid `?worker&inline` (needs `blob:` in CSP). Keep a synchronous fallback (call `surfaceNets` directly).
- Cost is dominated by SDF evaluations (grid nodes + 6 per vertex): keep SDFs scalar (no `Vector3` allocation), and bound primitives (return a cheap distance when far from a primitive's box). A few zero-area triangles can appear at coarse cells; harmless.

## 13. Lines, Html, Billboard, instancing

- drei `<Line points={[[x,y,z], ...]} color lineWidth={0.01} worldUnits dashed={false} />` [T][R]: `lineWidth` in world units with `worldUnits` (else px). It rebuilds geometry when `points` changes identity, so do not feed new arrays per frame. Pass `clippingPlanes={planes}` (LineMaterial supports clipping) [S].
- Animated line without allocation: `LineGeometry.setPositions()` allocates a new instanced buffer every call [S]. Update in place: `const a = line.geometry.attributes.instanceStart as THREE.InterleavedBufferAttribute; (a.data.array as Float32Array).set([ax, ay, az, bx, by, bz]); a.data.needsUpdate = true;` and set `frustumCulled={false}` [U for the in-place path]. For the pendulum cable a thin cylinder is simpler, lit, clippable and allocation-free [R]: `mesh.position.copy(anchor).add(hang).multiplyScalar(0.5); mesh.quaternion.setFromUnitVectors(Y_UP, dir.copy(anchor).sub(hang).normalize()); mesh.scale.set(1, length, 1)` on a `cylinderGeometry args={[r, r, 1, 8]}`.
- Hairlines: `<lineSegments>` + `lineBasicMaterial` draw 1 px regardless of `linewidth` on WebGL [U]. JSX name for `THREE.Line` is `<threeLine>` (`<line>` is SVG) [S].
- Addon classes in JSX [T][R]: `extend({ Line2, LineGeometry, LineMaterial })` plus `declare module '@react-three/fiber' { interface ThreeElements { line2: ThreeElement<typeof Line2>; lineGeometry: ThreeElement<typeof LineGeometry>; lineMaterial: ThreeElement<typeof LineMaterial> } }`.
- **drei `<Html>` renders an empty box in this stack unless given a stable `portal`** [R, reproduced in prod and dev, with and without `eventSource`]: its target is `events.connected || gl.domElement.parentNode`; R3F connects events after the first (synchronous, nested) mount, Html re-runs its mount effect and unmounts a react-dom root inside react-dom's commit (dev logs "Attempted to synchronously unmount a root while React was already rendering"), and the content is lost. Working fixes [R]: pass `portal={containerRef}` (an element aligned with the canvas, e.g. the `eventSource`), or mount `<Html>` only after the first frame. Also set `zIndexRange={[20, 0]}` (default `[16777271, 0]` puts labels above your nav). Html content is DOM: not clipped by clipping planes, not part of the WebGL image. For per-frame DOM labels in the hero, prefer your own absolutely positioned elements moved with `worldToCanvasPx` (no React state).
- `<Billboard follow lockX={false} lockY={false} lockZ={false}>` faces the camera [T][R].
- Instancing: `<instancedMesh args={[geometry, material, count]}>` then `setMatrixAt(i, m)`, `setColorAt(i, c)`, `instanceMatrix.needsUpdate = true`, `instanceColor!.needsUpdate = true`, `computeBoundingSphere()` [T]. drei `<Instances limit={64} range={n}>{geometry}{material}<Instance position color /></Instances>` is convenient for tens to hundreds of markers [R]. The dissolve patch handles `USE_INSTANCING`.

## 14. Postprocessing (@react-three/postprocessing 3.2.2) [S][R]

```tsx
{usePost ? ( // mount/unmount; do not rely on `enabled` (see below)
  <EffectComposer multisampling={4}>
    <N8AO aoRadius={0.4} distanceFalloff={1} intensity={2} quality="performance" halfRes />
    <ToneMapping mode={ToneMappingMode.NEUTRAL} />
    <SMAA />
  </EffectComposer>
) : null}
```

- `EffectComposer` defaults: `renderPriority 1` (takes over rendering), `multisampling 4`, `frameBufferType HalfFloatType`, `autoClear true`, `mergeMode 'auto'` (merges compatible effects into one EffectPass), `enableNormalPass` only for SSAO.
- While **mounted** it sets `gl.toneMapping = NoToneMapping` (restored only on unmount) because three never tone-maps into render targets. **Add `<ToneMapping mode={ToneMappingMode.NEUTRAL} />` yourself** (default mode `ACES_FILMIC`; modes include `AGX`, `NEUTRAL`). Every pixel is then tone-mapped, including `toneMapped: false` materials [R: accent colour shifted]. `enabled={false}` only drops its frame priority to 0 so R3F renders directly again, but the forced `NoToneMapping` stays: the scene then renders with no tone mapping at all [S]. Switch quality by conditional mounting.
- Order: N8AO (needs depth) then Bloom (HDR) then ToneMapping then SMAA (expects LDR) then Vignette.
- `N8AO` wrapper defaults: `aoRadius 5` (world units; n8ao README suggests 1/10 to 1/100 of scene size), `distanceFalloff 1`, `intensity 1`, `aoSamples 16`, `denoiseSamples 4`, `denoiseRadius 12`, `depthAwareUpsampling true`, `quality` one of `'performance' | 'low' | 'medium' | 'high' | 'ultra'` (changing quality recompiles), `halfRes` about 2x to 4x faster per README. It reads the composer's depth buffer, so clipping and dissolve `discard` are respected [S]. `n8ao/dist/N8AO.js` is about 300 KB.
- `Bloom` wrapper default `blendFunction ADD`; postprocessing defaults `luminanceThreshold 1`, `luminanceSmoothing 0.03`, `mipmapBlur true`, `intensity 1`, `radius 0.85`, `levels 8`; threshold/smoothing/mipmapBlur/radius/levels are constructor args (changing them rebuilds the effect). On a **transparent canvas** the glow is added over the DOM (premultiplied alpha): with threshold 1 our lit ivory model produced a screen-wide haze and a colour shift [R: `shots/post-compare.png`]. In the hero: skip it, or use threshold 1.5 to 3 with only emissive markers pushed above it.
- `Vignette` defaults `offset 0.5`, `darkness 0.5`. On a transparent canvas it darkens only rendered pixels, never the DOM behind [R]. Use a CSS radial gradient instead.
- `SMAA` default preset `MEDIUM`; cheap. `ToneMapping`, `SMAA`, `Vignette` are single full-screen passes; N8AO and Bloom's mip chain are the costly ones [U for GPU timings]. In SwiftShader the full stack cut the probe from about 4 fps to about 1 fps [R]. Brief rule: no postprocessing on mobile.

## 15. Performance, disposal, StrictMode, SwiftShader

- `<PerformanceMonitor onDecline onIncline onChange onFallback flipflops>` [S][T]: defaults `ms 250`, `iterations 10`, `threshold 0.75`, `step 0.1`, `factor 0.5`, `flipflops Infinity`, `bounds = (refresh) => refresh > 100 ? [60, 100] : [40, 60]`. Use `onDecline={() => setQuality('low')}` and `flipflops={3}` + `onFallback` to stop oscillation.
- `<AdaptiveDpr pixelated />` only reacts to `state.performance.current` (set by `performance.regress()`); it does nothing unless something calls `regress()` (e.g. during drags). PerformanceMonitor does not call it. Simpler: set `dpr` from your quality state.
- Low-power heuristics: `matchMedia('(pointer: coarse)')`, small viewport, `navigator.hardwareConcurrency <= 4`, `prefers-reduced-motion`, PerformanceMonitor decline, and a software renderer string. Do not use `useDetectGPU` (network). Renderer check [R: string was `ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) ...), SwiftShader driver)`]:
  ```ts
  const ctx = gl.getContext(); const ext = ctx.getExtension('WEBGL_debug_renderer_info');
  const software = /swiftshader|llvmpipe|software/i.test(String(ext ? ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL) : ctx.getParameter(ctx.RENDERER)));
  ```
- Disposal rules [S]: on unmount R3F calls `.dispose()` (on an idle callback) on objects **created by JSX** (`<meshStandardMaterial/>`, `<boxGeometry/>`...). Objects passed as props (`geometry={shared}`, `material={mat}`) are not disposed, `<primitive object>` is never disposed, `dispose={null}` opts a subtree out. Canvas unmount disposes the scene's direct texture props (environment/background), then the renderer plus `forceContextLoss()`. Module-level cached geometry survives remounts; dispose objects you create in `useMemo` in a `useEffect` cleanup.
- React 19 StrictMode [S][R]: R3F 9.8.2 keeps the root through StrictMode replay (`useInsertionEffect` cleanup), so the WebGL context is not recreated in dev. StrictMode *is* bridged into the Canvas, so effects inside double-run in dev: a material disposed by the simulated unmount and reused rendered fine (three re-uploads disposed geometry/materials/textures on next use). Never dispose shared module-level geometry in component cleanup.
- First-frame hitch: every material/light combination compiles a program (23 programs in the probe). `await gl.compileAsync(scene, camera)` precompiles; it uses `KHR_parallel_shader_compile`, which SwiftShader lacks [R].
- Browsers cap live WebGL contexts (around 16 [U]); one Canvas per 3D region, and R3F force-loses the context on unmount.

SwiftShader headless (shoot.mjs flags `--use-angle=swiftshader --enable-unsafe-swiftshader --ignore-gpu-blocklist`, `deviceScaleFactor 1`) [R]:
- WebGL2, `MAX_SAMPLES` 4, `MAX_TEXTURE_SIZE` 8192, `EXT_color_buffer_float`/`_half_float` and `OES_texture_float_linear` present, `KHR_parallel_shader_compile` absent; `failIfMajorPerformanceCaveat: true` still gets a context; `devicePixelRatio` 1.
- Speed at 1440x900: 73k triangles, no transmission/shadows: about 8 to 12 fps; 182k triangles with transmission + shadow map + ContactShadows: about 3.5 to 4 fps; plus postprocessing: about 1 fps. A `--wait 1500` screenshot may show only a handful of frames: delta-driven animation will be early in its motion and clamped-delta simulations run slower than real time. Use longer waits, a quality path for software renderers, or a URL/reduced-motion state for deterministic shots.
- Benign console noise to expect in shoot reports: `[.WebGL-...] GL Driver Message (OpenGL, Performance, GL_CLOSE_PATH_NV, High): GPU stall due to ReadPixels` (also printed for a bare WebGL2 canvas), and a 404 for `/favicon.ico` if the page has none. Real problems look like `THREE.WebGLProgram: Shader Error`, `THREE.Clock ...` (filter it, section 3) or `PCFSoftShadowMap has been removed` (use `shadows="percentage"`).

## 16. Gotcha checklist

1. `useFrame(cb, 1)` (any positive priority) silently stops R3F's rendering. Order with negative priorities.
2. `shadows` (true) means `PCFSoftShadowMap`, which warns in 0.187. Use `shadows="percentage"`.
3. R3F 9.8.2 + three 0.187 warns `THREE.Clock ... deprecated` per Canvas; filter with `setConsoleFunction`.
4. `clock.elapsedTime` resets to 0 on every `frameloop` change; keep your own time.
5. Raycasting ignores `visible`, clipping and dissolve: one invisible hit proxy, no handlers on the clipped copies.
6. R3F pointer listeners are passive; use `touch-action` and handle `onPointerCancel`.
7. `eventSource` + DOM overlays: use the `getBoundingClientRect` compute and skip interactive targets.
8. Clipping plane count is compiled in: mutate planes, never add/remove per frame.
9. No `alphaToCoverage` on complementary-clipped materials (see-through seam).
10. Never use bare `<Environment />`, presets, `<Stage>`, `<Text>` without self-hosted assets, or `useDetectGPU`.
11. drei `<Html>`: always pass `portal={ref}` (or mount after the first frame) and a small `zIndexRange`.
12. EffectComposer forces `NoToneMapping` while mounted (even with `enabled={false}`): add `<ToneMapping>`, mount it conditionally; `toneMapped: false` stops working under post.
13. Bloom/Vignette misbehave on a transparent canvas over DOM backgrounds.
14. Transmission re-renders all opaque objects every frame: high quality only; or lower `transmissionResolutionScale`.
15. Crossing 0 on `sheen/clearcoat/transmission/iridescence/...` recompiles the material.
16. `iridescenceThicknessRange` is deprecated (r187): use `iridescenceThicknessMinimum/Maximum`.
17. SwiftShader is 1 to 12 fps here: plan screenshot waits and a software-renderer quality path.
