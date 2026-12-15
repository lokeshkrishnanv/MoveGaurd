import { useLayoutEffect, useMemo } from 'react';
import * as THREE from 'three';
import type { ModelMaterialSet } from '../materials/ModelMaterialSet';
import { applyPatch, createMaterialUniforms, type MaterialPatchUniforms, type PatchFeatures } from '../materials/patch';

/**
 * Extra materials for the figure and passport models, built on the shared material set so that every
 * one of them gets the clipping planes, the dissolve (patched surfaces) and the overlay fade.
 */

const FEATURE_DEFINES: Record<keyof PatchFeatures, string> = {
  rim: 'MG_RIM',
  wrap: 'MG_WRAP',
  variation: 'MG_VARIATION',
  bump: 'MG_BUMP',
  contour: 'MG_CONTOUR',
  section: 'MG_SECTION',
  ao: 'MG_AO',
};

/** Patch features compiled into a patched surface material (read back from its defines). */
export function featuresOf(m: THREE.Material): PatchFeatures {
  const d = (m as THREE.MeshStandardMaterial).defines ?? {};
  const out: PatchFeatures = {};
  for (const [k, def] of Object.entries(FEATURE_DEFINES)) if (def in d) out[k as keyof PatchFeatures] = true;
  return out;
}

/**
 * Copy of one of the set's patched surfaces (same look, same dissolve), optionally with its own patch
 * uniforms (e.g. a different rim colour) and translucency.
 */
export function derivePatched(
  set: ModelMaterialSet,
  source: THREE.MeshPhysicalMaterial,
  opts: { own?: MaterialPatchUniforms; opacity?: number } = {},
): THREE.MeshPhysicalMaterial {
  const m = new THREE.MeshPhysicalMaterial();
  m.copy(source);
  applyPatch(m, set.shared, opts.own ?? set.uniformsOf(source) ?? createMaterialUniforms(), featuresOf(source));
  if (opts.opacity !== undefined && opts.opacity < 1) {
    m.transparent = true;
    m.opacity = opts.opacity;
    m.userData.mgBaseOpacity = opts.opacity;
  }
  return m;
}

/** A new patched physical material (dissolve always on) for custom surfaces such as the passport. */
export function patchedPhysical(
  set: ModelMaterialSet,
  params: THREE.MeshPhysicalMaterialParameters,
  features: PatchFeatures = {},
  uniforms: Parameters<typeof createMaterialUniforms>[0] = {},
): { material: THREE.MeshPhysicalMaterial; own: MaterialPatchUniforms } {
  const material = new THREE.MeshPhysicalMaterial({ metalness: 0, side: THREE.FrontSide, ...params });
  const own = createMaterialUniforms(uniforms);
  applyPatch(material, set.shared, own, features);
  return { material, own };
}

/** Basic overlay material (lines, rings, labels) that fades with the overlays. */
export function overlayMaterial(color: THREE.ColorRepresentation, opacity: number, params: THREE.MeshBasicMaterialParameters = {}): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false, depthWrite: false, ...params });
  m.userData.mgBaseOpacity = opacity;
  return m;
}

const HALO_VERT = /* glsl */ `#include <common>
#include <clipping_planes_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 centre = vec4( 0.0, 0.0, 0.0, 1.0 );
  float size = 1.0;
  #ifdef USE_INSTANCING
    centre = instanceMatrix * centre;
    size = length( instanceMatrix[ 0 ].xyz );
  #endif
  vec4 mvPosition = modelViewMatrix * centre;
  mvPosition.xy += position.xy * size * length( modelMatrix[ 0 ].xyz );
  gl_Position = projectionMatrix * mvPosition;
  #include <clipping_planes_vertex>
}`;

const HALO_FRAG = /* glsl */ `#include <common>
#include <clipping_planes_pars_fragment>
uniform vec3 uColor;
uniform float uOpacity;
varying vec2 vUv;
void main() {
  #include <clipping_planes_fragment>
  float d = length( vUv - 0.5 ) * 2.0;
  float a = pow( saturate( 1.0 - d ), 2.2 ) * uOpacity;
  if ( a < 0.003 ) discard;
  gl_FragColor = vec4( uColor, a );
  #include <colorspace_fragment>
}`;

/** Camera-facing soft glow for instanced markers (one draw call for all 33). */
export function createInstancedHaloMaterial(color: string, opacity: number): THREE.ShaderMaterial {
  const m = new THREE.ShaderMaterial({
    uniforms: { uColor: { value: new THREE.Color(color) }, uOpacity: { value: opacity } },
    vertexShader: HALO_VERT,
    fragmentShader: HALO_FRAG,
    transparent: true,
    depthWrite: false,
    clipping: true,
    toneMapped: false,
  });
  m.userData.mgBaseOpacity = opacity;
  return m;
}

export interface ExtraMaterials<T> {
  value: T;
  /** Materials to register with the set (planes, fade) and dispose with it. */
  materials: readonly (readonly [THREE.Material, ('accent' | 'secondary')?])[];
  textures?: readonly THREE.Texture[];
}

/**
 * Create extra materials once per material set (and deps), register them for clipping planes and the
 * overlay fade, and dispose them when the set changes or the model unmounts.
 */
export function useExtraMaterials<T>(set: ModelMaterialSet, factory: (set: ModelMaterialSet) => ExtraMaterials<T>, deps: readonly unknown[]): T {
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const extra = useMemo(() => factory(set), [set, ...deps]);
  useLayoutEffect(() => {
    const off = extra.materials.map(([m, role]) => set.register(m, role));
    return () => {
      for (const f of off) f();
      for (const [m] of extra.materials) m.dispose();
      for (const t of extra.textures ?? []) t.dispose();
    };
  }, [set, extra]);
  return extra.value;
}

/** Linear blend of two hex colours. */
export function mixHex(a: string, b: string, t: number): THREE.Color {
  return new THREE.Color(a).lerp(new THREE.Color(b), t);
}
