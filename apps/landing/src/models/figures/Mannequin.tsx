import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { UNIT_CYLINDER, UNIT_SPHERE, UNIT_SPHERE_LOW, placeSegment } from '../anatomy/overlays/primitives';
import type { ModelMaterialSet } from '../materials/ModelMaterialSet';
import type { ModelQuality } from '../types';
import { POINT_COUNT, type PoseSource } from './body';
import { getFigureGeometry } from './geometry';
import { createInstancedHaloMaterial, useExtraMaterials } from './materials';
import { CONNECTIONS, JOINTS, LIMBS, MARKER_SURFACE, createSkeletonPose, markerRadius, poseSkeleton } from './skeleton';

/** useFrame priorities: variations write poses first, mannequins and overlays read them after. */
export const FIGURE_POSE_PRIORITY = -3;
export const FIGURE_PRIORITY = -2;

export interface MannequinProps {
  set: ModelMaterialSet;
  /** Posed landmarks (model space); the mannequin re-poses when `version` changes. */
  source: PoseSource;
  /** World units per metre (segment thickness). */
  scale: number;
  quality: ModelQuality;
  /** Motion-capture markers at the 33 landmarks with thin connecting bones (analysis look). */
  markers?: boolean;
  /** Overrides for translucent ghosts. */
  bone?: THREE.Material;
  joint?: THREE.Material;
  lines?: THREE.Material;
}

const HALO_PLANE = new THREE.PlaneGeometry(1, 1);
const _cam = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _m = new THREE.Matrix4();
const _dummy = new THREE.Object3D();

/**
 * Anatomical mannequin driven by the shared rig's 33 landmarks: sculpted bone segments placed from
 * landmark pairs every frame, subtle joint spheres, and in analysis mode motion-capture markers on the
 * body surface facing the viewer, joined by thin bones (the product's "33 landmarks" language).
 * Geometry is shared module-wide; per instance only the instance matrices differ.
 */
export function Mannequin({ set, source, scale, quality, markers = false, bone, joint, lines }: MannequinProps) {
  const geo = getFigureGeometry(quality);
  const camera = useThree((s) => s.camera);
  const pose = useMemo(() => createSkeletonPose(), []);
  const markerPos = useMemo(() => Array.from({ length: POINT_COUNT }, () => new THREE.Vector3()), []);
  const group = useRef<THREE.Group>(null);
  const singles = useRef<Record<'skull' | 'neck' | 'thorax' | 'pelvis', THREE.Mesh | null>>({ skull: null, neck: null, thorax: null, pelvis: null });
  const limbs = useRef<(THREE.InstancedMesh | null)[]>([]);
  const joints = useRef<THREE.InstancedMesh>(null);
  const markerMesh = useRef<THREE.InstancedMesh>(null);
  const haloMesh = useRef<THREE.InstancedMesh>(null);
  const lineMesh = useRef<THREE.InstancedMesh>(null);
  const posed = useRef(-1);
  const dirty = useRef(true);

  const halo = useExtraMaterials(
    set,
    (s) => {
      if (!markers || quality === 'low') return { value: null, materials: [] };
      const m = createInstancedHaloMaterial(s.accent, 0.5);
      return { value: m, materials: [[m, 'accent']] };
    },
    [markers, quality],
  );

  const boneMat = bone ?? set.surfaces.bone;
  const jointMat = joint ?? set.surfaces.cartilage;
  const lineMat = lines ?? set.overlays.faint;

  const applyPose = () => {
    poseSkeleton(source.points, scale, pose);
    const s = singles.current;
    const put = (mesh: THREE.Mesh | null, m: THREE.Matrix4) => {
      if (!mesh) return;
      mesh.matrix.copy(m);
      mesh.matrixWorldNeedsUpdate = true;
    };
    put(s.skull, pose.skull);
    put(s.neck, pose.neck);
    put(s.thorax, pose.thorax);
    put(s.pelvis, pose.pelvis);
    LIMBS.forEach((key, i) => {
      const inst = limbs.current[i];
      if (!inst) return;
      inst.setMatrixAt(0, pose.limbs[key][0]);
      inst.setMatrixAt(1, pose.limbs[key][1]);
      inst.instanceMatrix.needsUpdate = true;
    });
    const j = joints.current;
    if (j) {
      for (let k = 0; k < JOINTS.length; k++) j.setMatrixAt(k, pose.joints[k]);
      j.instanceMatrix.needsUpdate = true;
    }
  };

  const applyMarkers = () => {
    const g = group.current;
    const mk = markerMesh.current;
    if (!g || !mk) return;
    g.updateWorldMatrix(true, false);
    g.worldToLocal(_cam.copy(camera.position));
    const pts = source.points;
    for (let i = 0; i < POINT_COUNT; i++) {
      const r = markerRadius(i) * scale;
      _dir.subVectors(_cam, pts[i]).normalize();
      markerPos[i].copy(pts[i]).addScaledVector(_dir, MARKER_SURFACE[i] * scale + r * 0.55);
      _m.makeScale(r, r, r).setPosition(markerPos[i]);
      mk.setMatrixAt(i, _m);
      if (haloMesh.current) {
        const h = r * 4.2;
        _m.makeScale(h, h, h).setPosition(markerPos[i]);
        haloMesh.current.setMatrixAt(i, _m);
      }
    }
    mk.instanceMatrix.needsUpdate = true;
    if (haloMesh.current) haloMesh.current.instanceMatrix.needsUpdate = true;
    const lm = lineMesh.current;
    if (lm) {
      const lr = 0.0026 * scale;
      CONNECTIONS.forEach(([a, b], k) => {
        placeSegment(_dummy, markerPos[a], markerPos[b], lr);
        _dummy.updateMatrix();
        lm.setMatrixAt(k, _dummy.matrix);
      });
      lm.instanceMatrix.needsUpdate = true;
    }
  };

  useLayoutEffect(() => {
    dirty.current = true;
    applyPose();
    if (markers) applyMarkers();
    posed.current = source.version;
    dirty.current = false;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [set, source, scale, quality, markers, boneMat, jointMat, lineMat, halo]);

  useFrame(() => {
    if (dirty.current || posed.current !== source.version) {
      applyPose();
      posed.current = source.version;
      dirty.current = false;
    }
    if (markers) applyMarkers();
  }, FIGURE_PRIORITY);

  const markDirty = () => {
    dirty.current = true;
  };
  const low = quality === 'low';
  return (
    <group ref={group}>
      {(['skull', 'neck', 'thorax', 'pelvis'] as const).map((k) => (
        <mesh
          key={k}
          ref={(m) => {
            singles.current[k] = m;
            markDirty();
          }}
          geometry={geo[k]}
          material={boneMat}
          matrixAutoUpdate={false}
          onBeforeRender={set.beforeRender}
          dispose={null}
        />
      ))}
      {LIMBS.map((key, i) => (
        <instancedMesh
          key={key}
          ref={(m) => {
            limbs.current[i] = m;
            markDirty();
          }}
          args={[geo[key], boneMat, 2]}
          frustumCulled={false}
          onBeforeRender={set.beforeRender}
          dispose={null}
        />
      ))}
      <instancedMesh
        ref={(m) => {
          joints.current = m;
          markDirty();
        }}
        args={[geo.joint, jointMat, JOINTS.length]}
        frustumCulled={false}
        onBeforeRender={set.beforeRender}
        dispose={null}
      />
      {markers ? (
        <>
          <instancedMesh
            ref={markerMesh}
            args={[low ? UNIT_SPHERE_LOW : UNIT_SPHERE, set.surfaces.marker, POINT_COUNT]}
            frustumCulled={false}
            onBeforeRender={set.beforeRender}
            dispose={null}
          />
          {halo ? <instancedMesh ref={haloMesh} args={[HALO_PLANE, halo, POINT_COUNT]} frustumCulled={false} renderOrder={2} dispose={null} /> : null}
          <instancedMesh ref={lineMesh} args={[UNIT_CYLINDER, lineMat, CONNECTIONS.length]} frustumCulled={false} renderOrder={3} dispose={null} />
        </>
      ) : null}
    </group>
  );
}
