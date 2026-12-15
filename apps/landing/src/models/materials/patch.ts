import * as THREE from 'three';

/**
 * Shared onBeforeCompile patch for every surface material of the models (three 0.187, WebGLRenderer).
 *
 * Always on: a 3D value-noise dissolve driven by `uAppear` (1 = fully visible) with an emissive edge
 * glow, evaluated in "model space" (world space relative to the model root: `uMgSpace` is the
 * inverse of the root's world matrix, refreshed right before drawing), so the pattern sticks to the
 * swinging model and is identical in both clipped renders of the hero.
 *
 * Optional features (compiled in with defines, part of the program cache key):
 * - rim:       fresnel rim emission (analysis glow, cartilage translucency fake)
 * - wrap:      wrapped diffuse lighting tinted by `uSssColor` (fake subsurface scattering)
 * - variation: low-frequency albedo variation (bone)
 * - bump:      procedural micro bump from screen-space derivatives (bone porosity, no UVs needed)
 * - contour:   iso-contour lines of model-space height with major lines every 5th step (analysis)
 * - section:   cut-face shading from the `aSection` vertex attribute (depth into the medullary canal)
 * - ao:        baked ambient occlusion from the `aOcclusion` vertex attribute (0 = open). Geometry
 *              without the attribute reads the WebGL default 0, i.e. unoccluded.
 */
export interface PatchFeatures {
  rim?: boolean;
  wrap?: boolean;
  variation?: boolean;
  bump?: boolean;
  contour?: boolean;
  section?: boolean;
  ao?: boolean;
}

/** Uniforms shared by every material of one model instance (one set per mode instance). */
export interface SharedPatchUniforms {
  [name: string]: THREE.IUniform;
  uAppear: THREE.IUniform<number>;
  uEdgeWidth: THREE.IUniform<number>;
  uEdgeColor: THREE.IUniform<THREE.Color>;
  uNoiseScale: THREE.IUniform<number>;
  uMgSpace: THREE.IUniform<THREE.Matrix4>;
  uContourColor: THREE.IUniform<THREE.Color>;
  uContourMajorColor: THREE.IUniform<THREE.Color>;
  uContourSpacing: THREE.IUniform<number>;
}

/** Uniforms owned by one material (tissue-specific look). */
export interface MaterialPatchUniforms {
  [name: string]: THREE.IUniform;
  uRimColor: THREE.IUniform<THREE.Color>;
  uRimPower: THREE.IUniform<number>;
  uRimStrength: THREE.IUniform<number>;
  uWrap: THREE.IUniform<number>;
  uSssColor: THREE.IUniform<THREE.Color>;
  uVarAmount: THREE.IUniform<number>;
  uVarScale: THREE.IUniform<number>;
  uVarColor: THREE.IUniform<THREE.Color>;
  uBumpScale: THREE.IUniform<number>;
  uBumpStrength: THREE.IUniform<number>;
  uContourStrength: THREE.IUniform<number>;
  uSectionColor: THREE.IUniform<THREE.Color>;
  uSectionDepth: THREE.IUniform<number>;
  uAoStrength: THREE.IUniform<number>;
  uAoDirect: THREE.IUniform<number>;
  /** Warm cavity tint mixed into occluded albedo (bone collects darker tones in crevices). */
  uAoTint: THREE.IUniform<THREE.Color>;
  uAoTintAmount: THREE.IUniform<number>;
}

export function createSharedUniforms(accent: string, secondary: string): SharedPatchUniforms {
  return {
    uAppear: { value: 1 },
    uEdgeWidth: { value: 0.07 },
    uEdgeColor: { value: new THREE.Color(accent) },
    uNoiseScale: { value: 3.2 },
    uMgSpace: { value: new THREE.Matrix4() },
    uContourColor: { value: new THREE.Color(accent) },
    uContourMajorColor: { value: new THREE.Color(secondary) },
    uContourSpacing: { value: 0.07 },
  };
}

export function createMaterialUniforms(overrides: Partial<Record<keyof MaterialPatchUniforms, number | string>> = {}): MaterialPatchUniforms {
  const num = (k: keyof MaterialPatchUniforms, d: number): THREE.IUniform<number> => ({ value: typeof overrides[k] === 'number' ? (overrides[k] as number) : d });
  const col = (k: keyof MaterialPatchUniforms, d: string): THREE.IUniform<THREE.Color> => ({
    value: new THREE.Color(typeof overrides[k] === 'string' ? (overrides[k] as string) : d),
  });
  return {
    uRimColor: col('uRimColor', '#ffffff'),
    uRimPower: num('uRimPower', 3),
    uRimStrength: num('uRimStrength', 0),
    uWrap: num('uWrap', 0),
    uSssColor: col('uSssColor', '#ffb59a'),
    uVarAmount: num('uVarAmount', 0),
    uVarScale: num('uVarScale', 3),
    uVarColor: col('uVarColor', '#d8c6a4'),
    uBumpScale: num('uBumpScale', 60),
    uBumpStrength: num('uBumpStrength', 0),
    uContourStrength: num('uContourStrength', 0),
    uSectionColor: col('uSectionColor', '#9c7b55'),
    uSectionDepth: num('uSectionDepth', 1.2),
    uAoStrength: num('uAoStrength', 1),
    uAoDirect: num('uAoDirect', 0.55),
    uAoTint: col('uAoTint', '#a98c66'),
    uAoTintAmount: num('uAoTintAmount', 0),
  };
}

const VERT_DECL = /* glsl */ `#include <common>
varying vec3 vMgPos;
uniform mat4 uMgSpace;
#ifdef MG_SECTION
attribute float aSection;
varying float vMgSection;
#endif
#ifdef MG_AO
attribute float aOcclusion;
varying float vMgAo;
#endif`;

const VERT_POS = /* glsl */ `#include <project_vertex>
{
  vec4 mgP = vec4( transformed, 1.0 );
  #ifdef USE_INSTANCING
    mgP = instanceMatrix * mgP;
  #endif
  vMgPos = ( uMgSpace * ( modelMatrix * mgP ) ).xyz;
  #ifdef MG_SECTION
    vMgSection = aSection;
  #endif
  #ifdef MG_AO
    vMgAo = 1.0 - aOcclusion;
  #endif
}`;

const FRAG_DECL = /* glsl */ `#include <common>
varying vec3 vMgPos;
uniform float uAppear;
uniform float uEdgeWidth;
uniform vec3 uEdgeColor;
uniform float uNoiseScale;
#ifdef MG_RIM
uniform vec3 uRimColor;
uniform float uRimPower;
uniform float uRimStrength;
#endif
#ifdef MG_WRAP
uniform float uWrap;
uniform vec3 uSssColor;
#endif
#ifdef MG_VARIATION
uniform float uVarAmount;
uniform float uVarScale;
uniform vec3 uVarColor;
#endif
#ifdef MG_BUMP
uniform float uBumpScale;
uniform float uBumpStrength;
#endif
#ifdef MG_CONTOUR
uniform vec3 uContourColor;
uniform vec3 uContourMajorColor;
uniform float uContourSpacing;
uniform float uContourStrength;
#endif
#ifdef MG_SECTION
varying float vMgSection;
uniform vec3 uSectionColor;
uniform float uSectionDepth;
#endif
#ifdef MG_AO
varying float vMgAo;
uniform float uAoStrength;
uniform float uAoDirect;
uniform vec3 uAoTint;
uniform float uAoTintAmount;
#endif
float mgHash( vec3 p ) {
  p = fract( p * 0.1031 );
  p += dot( p, p.zyx + 31.32 );
  return fract( ( p.x + p.y ) * p.z );
}
float mgValueNoise( vec3 p ) {
  vec3 i = floor( p );
  vec3 f = fract( p );
  vec3 u = f * f * ( 3.0 - 2.0 * f );
  return mix(
    mix( mix( mgHash( i ), mgHash( i + vec3( 1.0, 0.0, 0.0 ) ), u.x ), mix( mgHash( i + vec3( 0.0, 1.0, 0.0 ) ), mgHash( i + vec3( 1.0, 1.0, 0.0 ) ), u.x ), u.y ),
    mix( mix( mgHash( i + vec3( 0.0, 0.0, 1.0 ) ), mgHash( i + vec3( 1.0, 0.0, 1.0 ) ), u.x ), mix( mgHash( i + vec3( 0.0, 1.0, 1.0 ) ), mgHash( i + vec3( 1.0, 1.0, 1.0 ) ), u.x ), u.y ),
    u.z );
}
float mgFbm( vec3 p ) {
  return 0.5333 * mgValueNoise( p ) + 0.2667 * mgValueNoise( p * 2.03 ) + 0.1333 * mgValueNoise( p * 4.01 ) + 0.0667 * mgValueNoise( p * 8.07 );
}`;

const FRAG_DISSOLVE = /* glsl */ `#include <clipping_planes_fragment>
float mgEdge = 0.0;
if ( uAppear < 0.9999 ) {
  float mgN = clamp( ( mgFbm( vMgPos * uNoiseScale ) - 0.5 ) * 2.4 + 0.5, 0.0, 1.0 );
  float mgTh = mix( - uEdgeWidth, 1.0 + uEdgeWidth, uAppear );
  if ( mgN > mgTh ) discard;
  mgEdge = smoothstep( mgTh - uEdgeWidth, mgTh, mgN );
}`;

const FRAG_COLOR = /* glsl */ `#include <color_fragment>
#ifdef MG_VARIATION
{
  float mgV = mgFbm( vMgPos * uVarScale );
  diffuseColor.rgb = mix( diffuseColor.rgb, uVarColor, smoothstep( 0.38, 0.78, mgV ) * uVarAmount );
  diffuseColor.rgb *= 1.0 + uVarAmount * 0.5 * ( mgValueNoise( vMgPos * uVarScale * 6.1 ) - 0.5 );
}
#endif
#ifdef MG_SECTION
{
  float mgS = smoothstep( 0.0, uSectionDepth, vMgSection );
  diffuseColor.rgb = mix( diffuseColor.rgb, uSectionColor, mgS );
}
#endif
#ifdef MG_AO
diffuseColor.rgb = mix( diffuseColor.rgb, diffuseColor.rgb * uAoTint, ( 1.0 - vMgAo ) * uAoTintAmount );
#endif`;

const FRAG_NORMAL = /* glsl */ `#include <normal_fragment_maps>
#ifdef MG_BUMP
{
  vec3 mgQ = vMgPos * uBumpScale;
  float mgH = ( mgValueNoise( mgQ ) * 0.65 + mgValueNoise( mgQ * 2.71 ) * 0.35 ) * uBumpStrength;
  vec3 mgSx = dFdx( - vViewPosition );
  vec3 mgSy = dFdy( - vViewPosition );
  vec3 mgR1 = cross( mgSy, normal );
  vec3 mgR2 = cross( normal, mgSx );
  float mgDet = dot( mgSx, mgR1 ) * faceDirection;
  vec3 mgGrad = sign( mgDet ) * ( dFdx( mgH ) * mgR1 + dFdy( mgH ) * mgR2 );
  normal = normalize( abs( mgDet ) * normal - mgGrad );
}
#endif`;

const FRAG_EMISSIVE = /* glsl */ `#include <emissivemap_fragment>
{
  #ifdef MG_RIM
  {
    vec3 mgViewDir = isOrthographic ? vec3( 0.0, 0.0, 1.0 ) : normalize( vViewPosition );
    float mgFres = pow( 1.0 - saturate( abs( dot( normal, mgViewDir ) ) ), uRimPower );
    totalEmissiveRadiance += uRimColor * ( mgFres * uRimStrength );
  }
  #endif
  #ifdef MG_CONTOUR
  {
    float mgCv = vMgPos.y / uContourSpacing;
    float mgCw = max( fwidth( mgCv ), 1e-4 );
    float mgMinor = 1.0 - smoothstep( 0.0, mgCw * 1.25, abs( fract( mgCv + 0.5 ) - 0.5 ) );
    float mgMv = mgCv / 5.0;
    float mgMw = max( fwidth( mgMv ), 1e-4 );
    float mgMajor = 1.0 - smoothstep( 0.0, mgMw * 1.6, abs( fract( mgMv + 0.5 ) - 0.5 ) );
    float mgFade = 1.0 - smoothstep( 0.18, 0.45, mgCw );
    totalEmissiveRadiance += ( uContourColor * mgMinor * 0.55 + uContourMajorColor * mgMajor ) * ( uContourStrength * mgFade );
  }
  #endif
  totalEmissiveRadiance += uEdgeColor * ( mgEdge * 3.0 );
}`;

const FRAG_AO = /* glsl */ `#include <aomap_fragment>
#ifdef MG_AO
{
  float mgAo = mix( 1.0, vMgAo, uAoStrength );
  reflectedLight.indirectDiffuse *= mgAo;
  reflectedLight.directDiffuse *= mix( 1.0, mgAo, uAoDirect );
  #if defined( USE_CLEARCOAT )
    clearcoatSpecularIndirect *= mgAo;
  #endif
  #if defined( USE_SHEEN )
    sheenSpecularIndirect *= mgAo;
  #endif
  #if defined( USE_ENVMAP ) && defined( STANDARD )
    float mgNV = saturate( dot( geometryNormal, geometryViewDir ) );
    reflectedLight.indirectSpecular *= computeSpecularOcclusion( mgNV, mgAo, material.roughness );
  #endif
}
#endif`;

const DIFFUSE_LINE = 'reflectedLight.directDiffuse += irradiance * diffuseBRDF * ( 1.0 - F );';
const DIFFUSE_WRAPPED = `${DIFFUSE_LINE}
  #ifdef MG_WRAP
  {
    float mgNL = dot( geometryNormal, directLight.direction );
    float mgWrapNL = saturate( ( mgNL + uWrap ) / ( 1.0 + uWrap ) );
    reflectedLight.directDiffuse += ( mgWrapNL - saturate( mgNL ) ) * directLight.color * uSssColor * diffuseBRDF;
  }
  #endif`;

let warned = false;
function replaceOnce(src: string, anchor: string, replacement: string, label: string): string {
  if (!src.includes(anchor)) {
    if (import.meta.env.DEV && !warned) {
      warned = true;
      console.warn(`[models] shader patch anchor missing: ${label}`);
    }
    return src;
  }
  return src.replace(anchor, replacement);
}

function featureKey(f: PatchFeatures): string {
  return ['rim', 'wrap', 'variation', 'bump', 'contour', 'section', 'ao']
    .filter((k) => f[k as keyof PatchFeatures])
    .join('+');
}

/**
 * Patch a Standard/Physical material once. Uniform objects are shared by reference: later updates
 * only set `.value` (no recompile, no needsUpdate).
 */
export function applyPatch(
  material: THREE.MeshStandardMaterial,
  shared: SharedPatchUniforms,
  own: MaterialPatchUniforms,
  features: PatchFeatures,
): void {
  const defines: Record<string, string> = {};
  if (features.rim) defines.MG_RIM = '';
  if (features.wrap) defines.MG_WRAP = '';
  if (features.variation) defines.MG_VARIATION = '';
  if (features.bump) defines.MG_BUMP = '';
  if (features.contour) defines.MG_CONTOUR = '';
  if (features.section) defines.MG_SECTION = '';
  if (features.ao) defines.MG_AO = '';
  material.defines = { ...(material.defines ?? {}), ...defines };
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, shared, own);
    let vs = replaceOnce(shader.vertexShader, '#include <common>', VERT_DECL, 'vertex common');
    vs = replaceOnce(vs, '#include <project_vertex>', VERT_POS, 'project_vertex');
    shader.vertexShader = vs;
    let fs = replaceOnce(shader.fragmentShader, '#include <common>', FRAG_DECL, 'fragment common');
    fs = replaceOnce(fs, '#include <clipping_planes_fragment>', FRAG_DISSOLVE, 'clipping_planes_fragment');
    fs = replaceOnce(fs, '#include <color_fragment>', FRAG_COLOR, 'color_fragment');
    fs = replaceOnce(fs, '#include <normal_fragment_maps>', FRAG_NORMAL, 'normal_fragment_maps');
    fs = replaceOnce(fs, '#include <emissivemap_fragment>', FRAG_EMISSIVE, 'emissivemap_fragment');
    fs = replaceOnce(fs, '#include <aomap_fragment>', FRAG_AO, 'aomap_fragment');
    if (features.wrap) {
      fs = replaceOnce(
        fs,
        '#include <lights_physical_pars_fragment>',
        replaceOnce(THREE.ShaderChunk.lights_physical_pars_fragment, DIFFUSE_LINE, DIFFUSE_WRAPPED, 'RE_Direct_Physical diffuse'),
        'lights_physical_pars_fragment',
      );
    }
    shader.fragmentShader = fs;
  };
  const key = `mg-patch-v3:${featureKey(features)}`;
  material.customProgramCacheKey = () => key;
  material.needsUpdate = true;
}
