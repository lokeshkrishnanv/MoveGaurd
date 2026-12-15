import * as THREE from 'three';
import type { ModelQuality, RenderMode } from '../types';
import {
  applyPatch,
  createMaterialUniforms,
  createSharedUniforms,
  type MaterialPatchUniforms,
  type PatchFeatures,
  type SharedPatchUniforms,
} from './patch';
import { getStriationNormalMap } from './textures';

/** Surface materials (patched: dissolve, clipping, tissue look). Same keys in both modes. */
export interface SurfaceMaterials {
  bone: THREE.MeshPhysicalMaterial;
  /** Polished saw-cut faces of truncated shafts (uses the `aSection` attribute). */
  boneSection: THREE.MeshPhysicalMaterial;
  cartilage: THREE.MeshPhysicalMaterial;
  meniscus: THREE.MeshPhysicalMaterial;
  ligament: THREE.MeshPhysicalMaterial;
  tendon: THREE.MeshPhysicalMaterial;
  /** Motion-capture marker sphere (retroreflective grey in anatomy, emissive accent in analysis). */
  marker: THREE.MeshPhysicalMaterial;
  /** Small dark marker mount. */
  markerBase: THREE.MeshPhysicalMaterial;
  /** Stainless steel: hanger eyelet, rods, wand stems. */
  metal: THREE.MeshPhysicalMaterial;
}

/** Flat, unlit overlay materials for analysis visuals (fade with opacity, not the dissolve). */
export interface OverlayMaterials {
  accent: THREE.MeshBasicMaterial;
  secondary: THREE.MeshBasicMaterial;
  /** Neutral ivory hairlines (axis extensions, ticks). */
  faint: THREE.MeshBasicMaterial;
  accentFill: THREE.MeshBasicMaterial;
  secondaryFill: THREE.MeshBasicMaterial;
  /** Soft radial glow around emissive markers (expects a plane with uv in 0..1). */
  halo: THREE.ShaderMaterial;
}

export type ColorRole = 'accent' | 'secondary';

interface ColorBinding {
  color: THREE.Color;
  role: ColorRole;
}

const PHYSICAL_BASE: THREE.MeshPhysicalMaterialParameters = { metalness: 0, side: THREE.FrontSide };

function physical(params: THREE.MeshPhysicalMaterialParameters): THREE.MeshPhysicalMaterial {
  return new THREE.MeshPhysicalMaterial({ ...PHYSICAL_BASE, ...params });
}

const HALO_VERT = /* glsl */ `#include <common>
#include <clipping_planes_pars_vertex>
varying vec2 vUv;
void main() {
  vUv = uv;
  vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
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

export function createHaloMaterial(color: string, opacity: number): THREE.ShaderMaterial {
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

function overlay(color: string, opacity: number, side: THREE.Side = THREE.FrontSide): THREE.MeshBasicMaterial {
  const m = new THREE.MeshBasicMaterial({ color, transparent: true, opacity, toneMapped: false, depthWrite: false, side });
  m.userData.mgBaseOpacity = opacity;
  return m;
}

/** Overlays fade out first and fade in last during a dissolve. */
export function overlayFade(appear: number): number {
  const t = Math.min(1, Math.max(0, (appear - 0.25) / 0.75));
  return t * t * (3 - 2 * t);
}

function setOpacity(m: THREE.Material, factor: number): void {
  const base = typeof m.userData.mgBaseOpacity === 'number' ? (m.userData.mgBaseOpacity as number) : 1;
  const sm = m as THREE.ShaderMaterial;
  if (sm.isShaderMaterial && sm.uniforms && sm.uniforms.uOpacity) sm.uniforms.uOpacity.value = base * factor;
  else m.opacity = base * factor;
}

/**
 * One material set per model instance and mode. Created once (memoised by the hook) and then only
 * updated in place: accent colours, clipping planes and the dissolve amount never recreate materials.
 */
export class ModelMaterialSet {
  readonly mode: RenderMode;
  readonly quality: ModelQuality;
  readonly shared: SharedPatchUniforms;
  readonly surfaces: SurfaceMaterials;
  readonly overlays: OverlayMaterials;
  /** Every material owned by the set (surfaces + overlays), for bulk updates and disposal. */
  readonly all: THREE.Material[];
  accent: string;
  secondary: string;
  appear = 1;
  planes: THREE.Plane[] | null = null;
  private readonly bindings: ColorBinding[] = [];
  private readonly extras = new Set<THREE.Material>();
  private readonly own = new Map<THREE.Material, MaterialPatchUniforms>();
  private root: THREE.Object3D | null = null;
  private lastFrame = -1;
  private disposed = false;

  constructor(mode: RenderMode, quality: ModelQuality, accent: string, secondary: string) {
    this.mode = mode;
    this.quality = quality;
    this.accent = accent;
    this.secondary = secondary;
    this.shared = createSharedUniforms(accent, secondary);
    this.bindings.push({ color: this.shared.uEdgeColor.value, role: 'accent' });
    this.bindings.push({ color: this.shared.uContourColor.value, role: 'accent' });
    this.bindings.push({ color: this.shared.uContourMajorColor.value, role: 'secondary' });
    this.surfaces = mode === 'anatomy' ? this.createAnatomy(quality) : this.createAnalysis(quality);
    this.overlays = {
      accent: overlay(accent, 0.95),
      secondary: overlay(secondary, 0.95),
      faint: overlay('#ece6d8', 0.42),
      accentFill: overlay(accent, 0.16, THREE.DoubleSide),
      secondaryFill: overlay(secondary, 0.16, THREE.DoubleSide),
      halo: createHaloMaterial(accent, 0.55),
    };
    this.bind(this.overlays.accent.color, 'accent');
    this.bind(this.overlays.accentFill.color, 'accent');
    this.bind(this.overlays.secondary.color, 'secondary');
    this.bind(this.overlays.secondaryFill.color, 'secondary');
    this.bind(this.overlays.halo.uniforms.uColor.value as THREE.Color, 'accent');
    this.all = [...Object.values(this.surfaces), ...Object.values(this.overlays)];
    for (const m of this.all) m.clipShadows = true;
  }

  /** Track a colour that follows the accent or secondary accent. */
  bind(color: THREE.Color, role: ColorRole): void {
    this.bindings.push({ color, role });
    color.set(role === 'accent' ? this.accent : this.secondary);
  }

  /** Per-material patch uniforms (tissue look) for tuning, e.g. in the lab. */
  uniformsOf(material: THREE.Material): MaterialPatchUniforms | undefined {
    return this.own.get(material);
  }

  setAccent(accent: string, secondary: string): void {
    this.accent = accent;
    this.secondary = secondary;
    for (const b of this.bindings) b.color.set(b.role === 'accent' ? accent : secondary);
  }

  setPlanes(planes: THREE.Plane[] | undefined | null): void {
    this.planes = planes && planes.length ? planes : null;
    for (const m of this.all) m.clippingPlanes = this.planes;
    for (const m of this.extras) m.clippingPlanes = this.planes;
  }

  setAppear(appear: number): void {
    const a = Math.min(1, Math.max(0, appear));
    this.appear = a;
    this.shared.uAppear.value = a;
    const f = overlayFade(a);
    for (const m of Object.values(this.overlays)) setOpacity(m, f);
    for (const m of this.extras) if (m.transparent) setOpacity(m, f);
  }

  /**
   * Register a material created by a model component (labels, gauges) so it receives the clipping
   * planes and overlay fade. Returns an unregister function. The component still owns disposal.
   */
  register(material: THREE.Material, colorRole?: ColorRole): () => void {
    this.extras.add(material);
    material.clippingPlanes = this.planes;
    material.clipShadows = true;
    if (colorRole) {
      const c = (material as THREE.MeshBasicMaterial).color ?? ((material as THREE.ShaderMaterial).uniforms?.uColor?.value as THREE.Color | undefined);
      if (c) this.bind(c, colorRole);
    }
    if (material.transparent) setOpacity(material, overlayFade(this.appear));
    return () => {
      this.extras.delete(material);
    };
  }

  /** The model root whose world matrix defines "model space" for the noise and contours. */
  setRoot(root: THREE.Object3D | null): void {
    this.root = root;
    this.lastFrame = -1;
  }

  /**
   * Assign as `onBeforeRender` of every patched mesh: refreshes `uMgSpace` once per rendered frame,
   * after three has updated world matrices (no frame lag whatever order the hero's useFrame runs in).
   */
  readonly beforeRender = (renderer: THREE.WebGLRenderer): void => {
    const frame = renderer.info.render.frame;
    if (frame === this.lastFrame || !this.root) return;
    this.lastFrame = frame;
    this.shared.uMgSpace.value.copy(this.root.matrixWorld).invert();
  };

  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    for (const m of this.all) m.dispose();
  }

  /** Re-arm after a StrictMode simulated unmount (three re-uploads disposed materials on next use). */
  revive(): void {
    this.disposed = false;
  }

  // ---------------------------------------------------------------------------------------------

  private patch(
    material: THREE.MeshPhysicalMaterial,
    features: PatchFeatures,
    uniforms: Parameters<typeof createMaterialUniforms>[0] = {},
    rimRole?: ColorRole,
  ): THREE.MeshPhysicalMaterial {
    const own = createMaterialUniforms(uniforms);
    if (rimRole) this.bind(own.uRimColor.value, rimRole);
    applyPatch(material, this.shared, own, features);
    this.own.set(material, own);
    return material;
  }

  private createAnatomy(quality: ModelQuality): SurfaceMaterials {
    const high = quality === 'high';
    const striation = getStriationNormalMap();
    const bone = this.patch(
      physical({
        color: '#e6d9c1',
        roughness: 0.6,
        sheen: 0.22,
        sheenRoughness: 0.6,
        sheenColor: '#fff1dc',
        clearcoat: 0.08,
        clearcoatRoughness: 0.6,
        specularIntensity: 0.5,
        ior: 1.45,
        diffuseRoughness: 0.35,
      }),
      { wrap: true, variation: true, bump: high, ao: true },
      { uWrap: 0.22, uSssColor: '#dc9a78', uVarAmount: 0.32, uVarScale: 2.6, uVarColor: '#cdb089', uBumpScale: 150, uBumpStrength: 0.00042, uAoDirect: 0.7, uAoTint: '#b39066', uAoTintAmount: 0.85 },
    );
    const boneSection = this.patch(
      physical({
        color: '#f1eadc',
        roughness: 0.3,
        clearcoat: 0.65,
        clearcoatRoughness: 0.18,
        specularIntensity: 0.75,
        ior: 1.5,
      }),
      { wrap: true, variation: true, section: true, ao: true },
      { uWrap: 0.25, uSssColor: '#e9b596', uVarAmount: 0.14, uVarScale: 7, uVarColor: '#dccaa6', uSectionColor: '#8f6a45', uSectionDepth: 1.1, uAoDirect: 0.75, uAoTint: '#b39066', uAoTintAmount: 0.6 },
    );
    const cartilage = this.patch(
      physical({
        color: '#e9eff1',
        roughness: 0.34,
        clearcoat: 0.55,
        clearcoatRoughness: 0.16,
        sheen: 0.3,
        sheenColor: '#eef5ff',
        sheenRoughness: 0.45,
        specularIntensity: 0.7,
        ior: 1.4,
        envMapIntensity: 0.75,
        // Translucency is faked with the fresnel rim + wrap. Real transmission (allowed on 'high' only)
        // stays off: on these thin shells it sampled the bone behind as sparkles and doubled the frame cost.
        transmission: 0,
      }),
      { rim: true, wrap: true, ao: true },
      { uRimColor: '#e4eeff', uRimStrength: 0.22, uRimPower: 2.2, uWrap: 0.45, uSssColor: '#c6d8e6', uAoDirect: 0.45 },
    );
    const meniscus = this.patch(
      physical({
        color: '#ebe1cf',
        roughness: 0.36,
        clearcoat: 0.35,
        clearcoatRoughness: 0.3,
        sheen: 0.3,
        sheenColor: '#fff8ee',
        sheenRoughness: 0.5,
        specularIntensity: 0.6,
      }),
      { wrap: true, rim: true, ao: true },
      { uWrap: 0.4, uSssColor: '#e7c2a2', uRimColor: '#fff3e6', uRimStrength: 0.08, uRimPower: 2.5, uAoDirect: 0.55 },
    );
    const ligament = this.patch(
      physical({
        color: '#ead9cb',
        roughness: 0.4,
        normalMap: striation,
        normalScale: new THREE.Vector2(0.7, 0.7),
        sheen: 0.6,
        sheenColor: '#fff0e2',
        sheenRoughness: 0.35,
        clearcoat: 0.25,
        clearcoatRoughness: 0.35,
        specularIntensity: 0.7,
      }),
      { wrap: true, ao: true },
      { uWrap: 0.24, uSssColor: '#d9b9a6', uAoDirect: 0.4 },
    );
    const tendon = this.patch(
      physical({
        color: '#f1ede6',
        roughness: 0.34,
        normalMap: striation,
        normalScale: new THREE.Vector2(0.6, 0.6),
        sheen: 0.7,
        sheenColor: '#fff6ec',
        sheenRoughness: 0.32,
        clearcoat: 0.3,
        clearcoatRoughness: 0.3,
        specularIntensity: 0.75,
      }),
      { wrap: true, ao: true },
      { uWrap: 0.24, uSssColor: '#e0c6b6', uAoDirect: 0.4 },
    );
    const marker = this.patch(
      physical({
        color: '#c4c4bf',
        roughness: 0.5,
        clearcoat: 0.5,
        clearcoatRoughness: 0.25,
        retroreflectivity: 0.8,
        specularIntensity: 1,
      }),
      {},
    );
    const markerBase = this.patch(physical({ color: '#2b2927', roughness: 0.62, specularIntensity: 0.4 }), {});
    const metal = this.patch(physical({ color: '#cfd2d6', metalness: 1, roughness: 0.24 }), {});
    return { bone, boneSection, cartilage, meniscus, ligament, tendon, marker, markerBase, metal };
  }

  private createAnalysis(_quality: ModelQuality): SurfaceMaterials {
    const striation = getStriationNormalMap();
    const graphite = (color: string, extra: THREE.MeshPhysicalMaterialParameters = {}) =>
      physical({ color, roughness: 0.46, metalness: 0.12, clearcoat: 0.3, clearcoatRoughness: 0.3, specularIntensity: 0.55, envMapIntensity: 0.55, ...extra });
    const bone = this.patch(graphite('#2a2c36'), { rim: true, contour: true, ao: true }, { uRimStrength: 0.36, uRimPower: 3.2, uContourStrength: 0.34 }, 'accent');
    const boneSection = this.patch(
      graphite('#383b49', { roughness: 0.3 }),
      { rim: true, contour: true, section: true, ao: true },
      { uRimStrength: 0.4, uRimPower: 2.4, uContourStrength: 0.3, uSectionColor: '#17171f', uSectionDepth: 1.1 },
      'accent',
    );
    const cartilage = this.patch(
      graphite('#3a3f50', { roughness: 0.28, clearcoat: 0.6 }),
      { rim: true, contour: true, ao: true },
      { uRimStrength: 0.8, uRimPower: 2.2, uContourStrength: 0.25 },
      'accent',
    );
    const meniscus = this.patch(
      graphite('#383a48', { roughness: 0.34 }),
      { rim: true, contour: true, ao: true },
      { uRimStrength: 0.7, uRimPower: 2.2, uContourStrength: 0.22 },
      'secondary',
    );
    const ligament = this.patch(
      graphite('#33303d', { normalMap: striation, normalScale: new THREE.Vector2(0.6, 0.6), roughness: 0.4 }),
      { rim: true, contour: true },
      { uRimStrength: 0.5, uRimPower: 2.4, uContourStrength: 0.15 },
      'secondary',
    );
    const tendon = this.patch(
      graphite('#363443', { normalMap: striation, normalScale: new THREE.Vector2(0.5, 0.5), roughness: 0.38 }),
      { rim: true, contour: true },
      { uRimStrength: 0.48, uRimPower: 2.4, uContourStrength: 0.15 },
      'secondary',
    );
    const marker = this.patch(physical({ color: '#121218', roughness: 0.3, emissive: this.accent, emissiveIntensity: 1.25 }), {});
    this.bind(marker.emissive, 'accent');
    const markerBase = this.patch(physical({ color: '#1c1b23', roughness: 0.5 }), {});
    const metal = this.patch(physical({ color: '#6b6f7e', metalness: 0.85, roughness: 0.32 }), { rim: true }, { uRimStrength: 0.5, uRimPower: 3 }, 'accent');
    return { bone, boneSection, cartilage, meniscus, ligament, tendon, marker, markerBase, metal };
  }
}
