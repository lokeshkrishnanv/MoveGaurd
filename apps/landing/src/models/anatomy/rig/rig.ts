/**
 * Rig definitions: which cached SDF meshes sit in which bone frame, the soft tissue between bones,
 * markers, the rest pose and idle motion, and the hanger attachment. Pure three math (no React), so
 * layout and meta values can be checked in tests.
 */
import * as THREE from 'three';
import type { Sdf } from '../../mesh/sdf';
import type { ModelQuality } from '../../types';
import { buildLigament, type LigamentBuild } from './ligament';
import type { BoneMatrices, BonePoint, LigamentSpec, MarkerSpec, PartSpec, Vec3 } from './types';

export interface RigDef<P> {
  /** Unique cache key (one per configuration). */
  key: string;
  /** World units per centimetre. */
  scale: number;
  parts: readonly PartSpec[];
  /** Ligaments/tendons per quality (assemblies drop small ones on 'low'). */
  ligaments: (quality: ModelQuality) => readonly LigamentSpec[];
  markers: readonly MarkerSpec[];
  /** Marker sphere radius in centimetres. */
  markerRadius: number;
  rest: P;
  pose: (p: P, out: BoneMatrices) => BoneMatrices;
  /** Subtle idle motion: write the pose at time `t` (seconds) into `out`. */
  idle?: (t: number, rest: P, out: P) => P;
  clonePose: (p: P) => P;
  /** Whole-rig rotation (degrees about x, then z) that balances a hanging specimen. */
  tilt?: readonly [number, number];
  /** Where the hanger rod meets the model (top of a bone). */
  attach: BonePoint;
  /** Direction of the hole/canal at the attachment in the bone frame (default +y). */
  attachAxis?: Vec3;
  /** Extra space (centimetres, rig frame) the analysis overlays need below/around the bones. */
  overlayBounds?: { min: Vec3; max: Vec3 };
  /** Rod length between the eyelet and the attachment (world units, default HANGER_DROP). */
  hangerDrop?: number;
}

export function partQuality(part: PartSpec, quality: ModelQuality): ModelQuality {
  return part.quality?.[quality] ?? quality;
}

/** Parts rendered at a model quality. */
export function partsFor(def: { parts: readonly PartSpec[] }, quality: ModelQuality): PartSpec[] {
  return def.parts.filter((p) => !p.qualities || p.qualities.includes(quality));
}

/** Hanger and placement of the rig under the hang point (origin). */
export interface RigLayout {
  /** Root group transform: position (world units), uniform scale, rotation (tilt). */
  position: THREE.Vector3;
  scale: number;
  quaternion: THREE.Quaternion;
  /** Attachment point and canal axis in root space (world units). */
  attach: THREE.Vector3;
  attachAxis: THREE.Vector3;
  /** Bounds of the bones and soft tissue in root space (world units, rest pose). */
  min: THREE.Vector3;
  max: THREE.Vector3;
  /** Height from the hang point to the lowest point incl. overlays, and widest horizontal extent. */
  height: number;
  width: number;
}

/** Eyelet ring geometry constants (world units). The ring's top tube centre is the hang point. */
export const EYELET = { radius: 0.03, tube: 0.0075 } as const;
/** Visible rod length between the eyelet and the model (world units). */
export const HANGER_DROP = 0.085;

const _m = new THREE.Matrix4();
const _v = new THREE.Vector3();

export function restBones<P>(def: RigDef<P>): BoneMatrices {
  return def.pose(def.rest, new Map());
}

export function tiltQuaternion(tilt: readonly [number, number] | undefined): THREE.Quaternion {
  const [x, z] = tilt ?? [0, 0];
  return new THREE.Quaternion().setFromEuler(new THREE.Euler((x * Math.PI) / 180, 0, (z * Math.PI) / 180, 'ZYX'));
}

/**
 * Centre the rig's rest-pose bounds on x/z under the hang point and put the attachment HANGER_DROP
 * below the eyelet. `positionsOf` returns the cm-space positions of a part's mesh.
 */
export function computeLayout<P>(
  def: RigDef<P>,
  quality: ModelQuality,
  positionsOf: (part: PartSpec) => Float32Array | undefined,
  ligaments: readonly LigamentBuild[],
): RigLayout {
  const bones = restBones(def);
  const q = tiltQuaternion(def.tilt);
  const tilt = new THREE.Matrix4().makeRotationFromQuaternion(q);
  const min = new THREE.Vector3(Infinity, Infinity, Infinity);
  const max = new THREE.Vector3(-Infinity, -Infinity, -Infinity);
  const add = (m: THREE.Matrix4, P: Float32Array, stride = 1) => {
    for (let i = 0; i < P.length; i += 3 * stride) {
      _v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m);
      min.min(_v);
      max.max(_v);
    }
  };
  for (const part of partsFor(def, quality)) {
    const P = positionsOf(part);
    const bm = bones.get(part.bone);
    if (!P || !bm) continue;
    add(_m.multiplyMatrices(tilt, bm), P, 2);
  }
  for (const lig of ligaments) add(tilt, lig.restPos);
  const attachRig = new THREE.Vector3(...def.attach.p).applyMatrix4(bones.get(def.attach.bone) ?? _m.identity());
  attachRig.applyMatrix4(tilt);
  const s = def.scale;
  const cx = (min.x + max.x) * 0.5;
  const cz = (min.z + max.z) * 0.5;
  const position = new THREE.Vector3(-cx * s, -attachRig.y * s - (def.hangerDrop ?? HANGER_DROP) - 2 * EYELET.radius, -cz * s);
  const toRoot = (v: THREE.Vector3) => v.multiplyScalar(s).add(position);
  const attach = toRoot(attachRig.clone());
  const axisBone = new THREE.Vector3(...(def.attachAxis ?? [0, 1, 0]));
  const attachAxis = axisBone.transformDirection(bones.get(def.attach.bone) ?? _m.identity()).applyQuaternion(q).normalize();
  const rMin = toRoot(min.clone());
  const rMax = toRoot(max.clone());
  let lowest = rMin.y;
  let wMinX = rMin.x, wMaxX = rMax.x, wMinZ = rMin.z, wMaxZ = rMax.z;
  if (def.overlayBounds) {
    const oMin = toRoot(new THREE.Vector3(...def.overlayBounds.min).applyMatrix4(tilt));
    const oMax = toRoot(new THREE.Vector3(...def.overlayBounds.max).applyMatrix4(tilt));
    lowest = Math.min(lowest, oMin.y, oMax.y);
    wMinX = Math.min(wMinX, oMin.x, oMax.x);
    wMaxX = Math.max(wMaxX, oMin.x, oMax.x);
    wMinZ = Math.min(wMinZ, oMin.z, oMax.z);
    wMaxZ = Math.max(wMaxZ, oMin.z, oMax.z);
  }
  return {
    position,
    scale: s,
    quaternion: q,
    attach,
    attachAxis,
    min: rMin,
    max: rMax,
    height: -lowest,
    width: Math.max(wMaxX - wMinX, wMaxZ - wMinZ),
  };
}

// ---- Markers ------------------------------------------------------------------------------------

export interface PlacedMarker {
  key: string;
  bone: string;
  /** Surface point and outward normal in the bone frame (cm). */
  point: THREE.Vector3;
  normal: THREE.Vector3;
}

function gradient(sdf: Sdf, p: THREE.Vector3, out: THREE.Vector3): THREE.Vector3 {
  const e = 0.03;
  return out
    .set(
      sdf(p.x + e, p.y, p.z) - sdf(p.x - e, p.y, p.z),
      sdf(p.x, p.y + e, p.z) - sdf(p.x, p.y - e, p.z),
      sdf(p.x, p.y, p.z + e) - sdf(p.x, p.y, p.z - e),
    )
    .normalize();
}

/** Project a landmark guess onto its bone surface (a few Newton steps on the SDF). */
export function placeMarker(spec: MarkerSpec): PlacedMarker {
  const p = new THREE.Vector3(...spec.p);
  const g = new THREE.Vector3();
  for (let i = 0; i < 6; i++) {
    const d = spec.sdf(p.x, p.y, p.z);
    gradient(spec.sdf, p, g);
    p.addScaledVector(g, -d);
  }
  const normal = spec.dir ? new THREE.Vector3(...spec.dir).normalize() : gradient(spec.sdf, p, new THREE.Vector3());
  return { key: spec.key, bone: spec.bone, point: p, normal };
}

// ---- Caches (geometry shared by both hero renders) -------------------------------------------------

const ligamentCache = new Map<string, LigamentBuild[]>();
const markerCache = new Map<string, PlacedMarker[]>();

/** Ligament segments/radial resolution per quality. */
export const LIGAMENT_DETAIL: Record<ModelQuality, { segments: number; radial: number }> = {
  high: { segments: 36, radial: 14 },
  low: { segments: 18, radial: 8 },
};

export function getLigaments<P>(def: RigDef<P>, quality: ModelQuality): LigamentBuild[] {
  const key = `${def.key}@${quality}`;
  let builds = ligamentCache.get(key);
  if (!builds) {
    const rest = restBones(def);
    builds = def.ligaments(quality).map((spec) => buildLigament(spec, rest, LIGAMENT_DETAIL[quality]));
    ligamentCache.set(key, builds);
  }
  return builds;
}

export function getMarkers<P>(def: RigDef<P>): PlacedMarker[] {
  let placed = markerCache.get(def.key);
  if (!placed) {
    placed = def.markers.map(placeMarker);
    markerCache.set(def.key, placed);
  }
  return placed;
}
