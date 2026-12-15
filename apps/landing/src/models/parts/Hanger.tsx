import { useMemo } from 'react';
import * as THREE from 'three';
import type { ModelMaterialSet } from '../materials/ModelMaterialSet';
import { EYELET } from '../anatomy/rig/rig';

/**
 * Stainless steel hanger in root space (world units): an eyelet whose top tube centre is the hang
 * point (origin), a rod down to the model (straight, or an L-shaped armature when the attachment is
 * off-axis) and a collar seated on the attachment.
 */
export interface HangerProps {
  set: ModelMaterialSet;
  /** Attachment point (root space) and the direction pointing out of the model there. */
  attach: THREE.Vector3;
  axis: THREE.Vector3;
  /** Collar radius (world units). */
  collarRadius?: number;
  rodRadius?: number;
}

const ringGeometry = new THREE.TorusGeometry(EYELET.radius, EYELET.tube, 14, 40);
const collarGeometry = new THREE.CylinderGeometry(1, 1, 1, 28, 1);
const pathCache = new Map<string, THREE.TubeGeometry>();

function rodGeometry(attach: THREE.Vector3, axis: THREE.Vector3, r: number): THREE.TubeGeometry {
  const key = [attach.x, attach.y, attach.z, axis.x, axis.y, axis.z, r].map((v) => v.toFixed(4)).join(',');
  const cached = pathCache.get(key);
  if (cached) return cached;
  const top = new THREE.Vector3(0, -2 * EYELET.radius + EYELET.tube * 0.5, 0);
  // Rod enters the attachment a little (into the canal / hole).
  const end = attach.clone().addScaledVector(axis, -0.02);
  const entry = attach.clone().addScaledVector(axis, 0.035);
  const offAxis = Math.hypot(attach.x, attach.z);
  const path = new THREE.CurvePath<THREE.Vector3>();
  if (offAxis < 0.03) {
    path.add(new THREE.LineCurve3(top, entry));
    path.add(new THREE.LineCurve3(entry, end));
  } else {
    // L-shaped armature: down, across, down into the model, with rounded bends.
    const bendY = Math.max(entry.y + 0.05, top.y - 0.06);
    const rad = Math.min(0.025, offAxis * 0.4);
    const h = new THREE.Vector3(entry.x, 0, entry.z).normalize();
    const c1 = new THREE.Vector3(0, bendY, 0);
    const c2 = new THREE.Vector3(entry.x, bendY, entry.z);
    const a1 = c1.clone().add(new THREE.Vector3(0, rad, 0));
    const b1 = c1.clone().addScaledVector(h, rad);
    const a2 = c2.clone().addScaledVector(h, -rad);
    const b2 = c2.clone().add(new THREE.Vector3(0, -rad, 0));
    path.add(new THREE.LineCurve3(top, a1));
    path.add(new THREE.QuadraticBezierCurve3(a1, c1, b1));
    path.add(new THREE.LineCurve3(b1, a2));
    path.add(new THREE.QuadraticBezierCurve3(a2, c2, b2));
    path.add(new THREE.LineCurve3(b2, entry));
    path.add(new THREE.LineCurve3(entry, end));
  }
  const g = new THREE.TubeGeometry(path, offAxis < 0.03 ? 8 : 64, r, 12, false);
  pathCache.set(key, g);
  return g;
}

const UP = new THREE.Vector3(0, 1, 0);

export function Hanger({ set, attach, axis, collarRadius = 0.03, rodRadius = 0.0085 }: HangerProps) {
  const rod = useMemo(() => rodGeometry(attach, axis, rodRadius), [attach, axis, rodRadius]);
  const collar = useMemo(() => {
    const h = 0.012;
    const q = new THREE.Quaternion().setFromUnitVectors(UP, axis);
    const p = attach.clone().addScaledVector(axis, h * 0.5 - 0.002);
    return { q, p, h };
  }, [attach, axis]);
  const metal = set.surfaces.metal;
  return (
    <group>
      <mesh geometry={ringGeometry} material={metal} position={[0, -EYELET.radius, 0]} onBeforeRender={set.beforeRender} />
      <mesh geometry={rod} material={metal} onBeforeRender={set.beforeRender} />
      <mesh
        geometry={collarGeometry}
        material={metal}
        position={collar.p}
        quaternion={collar.q}
        scale={[collarRadius, collar.h, collarRadius]}
        onBeforeRender={set.beforeRender}
      />
    </group>
  );
}
