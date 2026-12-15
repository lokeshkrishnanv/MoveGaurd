import { useLayoutEffect, useMemo, useRef, type ReactNode } from 'react';
import { useFrame } from '@react-three/fiber';
import { Billboard } from '@react-three/drei';
import * as THREE from 'three';
import { useModelMaterials } from '../materials/useModelMaterials';
import type { ModelMaterialSet } from '../materials/ModelMaterialSet';
import { getCachedGeometry, useMeshGeometries, type MeshRequest } from '../mesh/geometryCache';
import { meshJobKey } from '../mesh/jobs';
import { Hanger } from '../parts/Hanger';
import type { ModelQuality, VariationModelProps } from '../types';
import { skinLigament, type LigamentBuild } from './rig/ligament';
import {
  computeLayout,
  getLigaments,
  getMarkers,
  partQuality,
  partsFor,
  restBones,
  type PlacedMarker,
  type RigDef,
  type RigLayout,
} from './rig/rig';
import type { BoneMatrices, PartSpec, SurfaceRole } from './rig/types';
import { UNIT_CYLINDER, UNIT_SPHERE, UNIT_SPHERE_LOW } from './overlays/primitives';

/** Live state shared with the analysis overlays (updated every frame before they run). */
export interface RigRuntime<P> {
  def: RigDef<P>;
  set: ModelMaterialSet;
  layout: RigLayout;
  bones: BoneMatrices;
  pose: P;
  /** Centimetres per world unit (line widths are authored in world units). */
  cmPerWorld: number;
  reducedMotion: boolean;
  /** Seconds since mount (0 when reduced motion). */
  time: number;
}

export interface RigModelProps<P> extends Omit<VariationModelProps, 'id'> {
  def: RigDef<P>;
  /** Analysis overlays, rendered in the rig frame (cm) only in analysis mode. */
  overlay?: (runtime: RigRuntime<P>) => ReactNode;
  /** Collar radius of the hanger (world units). */
  collarRadius?: number;
}

/** useFrame priorities: the rig poses first, overlays read the pose after it. */
export const POSE_PRIORITY = -3;
export const OVERLAY_PRIORITY = -2;

const layoutCache = new Map<string, RigLayout>();

function requestsFor(parts: readonly PartSpec[], quality: ModelQuality): MeshRequest[] {
  const seen = new Set<string>();
  const out: MeshRequest[] = [];
  for (const p of parts) {
    const q = partQuality(p, quality);
    const k = meshJobKey(p.job, q);
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ id: p.job, quality: q });
  }
  return out;
}

function getLayout<P>(def: RigDef<P>, quality: ModelQuality, ligaments: readonly LigamentBuild[]): RigLayout {
  const key = `${def.key}@${quality}`;
  let layout = layoutCache.get(key);
  if (!layout) {
    layout = computeLayout(
      def,
      quality,
      (part) => getCachedGeometry(part.job, partQuality(part, quality))?.attributes.position.array as Float32Array | undefined,
      ligaments,
    );
    layoutCache.set(key, layout);
  }
  return layout;
}

/** Layout of a rig once its meshes are cached (the lab reads it for the stats readout). */
export function peekLayout<P>(def: RigDef<P>, quality: ModelQuality): RigLayout | undefined {
  return layoutCache.get(`${def.key}@${quality}`);
}

function surfaceMaterial(set: ModelMaterialSet, role: SurfaceRole): THREE.Material | THREE.Material[] {
  const s = set.surfaces;
  if (role === 'bone') return [s.bone, s.boneSection];
  return role === 'cartilage' ? s.cartilage : s.meniscus;
}

const UP = new THREE.Vector3(0, 1, 0);
const haloGeometry = new THREE.PlaneGeometry(1, 1);

function Marker({ m, radius, set, analysis, low }: { m: PlacedMarker; radius: number; set: ModelMaterialSet; analysis: boolean; low: boolean }) {
  const t = useMemo(() => {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, m.normal);
    const baseH = radius * 0.45;
    const base = m.point.clone().addScaledVector(m.normal, baseH * 0.5 - radius * 0.08);
    const ball = m.point.clone().addScaledVector(m.normal, baseH + radius * 0.92);
    return { q, base, ball, baseH };
  }, [m, radius]);
  return (
    <group>
      <mesh
        geometry={UNIT_CYLINDER}
        material={set.surfaces.markerBase}
        position={t.base}
        quaternion={t.q}
        scale={[radius * 0.72, t.baseH, radius * 0.72]}
        onBeforeRender={set.beforeRender}
      />
      <mesh geometry={low ? UNIT_SPHERE_LOW : UNIT_SPHERE} material={set.surfaces.marker} position={t.ball} scale={radius} onBeforeRender={set.beforeRender} />
      {analysis ? (
        <Billboard position={t.ball}>
          <mesh geometry={haloGeometry} material={set.overlays.halo} scale={radius * 4.2} renderOrder={2} />
        </Billboard>
      ) : null}
    </group>
  );
}

/**
 * Renders a rig: SDF meshes in posed bone frames, skinned ligaments, markers, the hanger and the
 * analysis overlays. Geometry is cached at module level; only materials are per instance.
 */
export function RigModel<P>({
  def,
  mode,
  accent,
  secondaryAccent,
  clippingPlanes,
  appear = 1,
  quality = 'high',
  reducedMotion = false,
  overlay,
  collarRadius,
}: RigModelProps<P>) {
  const set = useModelMaterials({ mode, accent, secondaryAccent, clippingPlanes, appear, quality });
  const parts = useMemo(() => partsFor(def, quality), [def, quality]);
  const requests = useMemo(() => requestsFor(parts, quality), [parts, quality]);
  const geoms = useMeshGeometries(requests);
  const ready = geoms !== null;
  const ligaments = useMemo(() => (ready ? getLigaments(def, quality) : null), [def, quality, ready]);
  const markers = useMemo(() => getMarkers(def), [def]);
  const layout = useMemo(() => (ready && ligaments ? getLayout(def, quality, ligaments) : null), [def, quality, ready, ligaments]);

  const outer = useRef<THREE.Group>(null);
  const boneGroups = useRef(new Map<string, THREE.Group>());
  const runtime = useMemo<RigRuntime<P> | null>(
    () =>
      layout
        ? {
            def,
            set,
            layout,
            bones: restBones(def),
            pose: def.clonePose(def.rest),
            cmPerWorld: 1 / def.scale,
            reducedMotion,
            time: 0,
          }
        : null,
    [def, set, layout, reducedMotion],
  );

  useLayoutEffect(() => {
    set.setRoot(outer.current);
    return () => set.setRoot(null);
  }, [set, ready]);

  // Apply the rest pose immediately (first frame correct even before useFrame runs).
  useLayoutEffect(() => {
    if (!runtime) return;
    for (const [bone, g] of boneGroups.current) {
      const m = runtime.bones.get(bone);
      if (m) {
        g.matrix.copy(m);
        g.matrixWorldNeedsUpdate = true;
      }
    }
  }, [runtime]);

  const animated = !!def.idle && !reducedMotion;
  const clock = useRef(0);
  useFrame((state) => {
    if (!runtime || !ligaments) return;
    if (animated && def.idle) {
      clock.current = state.clock.elapsedTime;
      runtime.time = clock.current;
      def.idle(clock.current, def.rest, runtime.pose);
      def.pose(runtime.pose, runtime.bones);
      for (const [bone, g] of boneGroups.current) {
        const m = runtime.bones.get(bone);
        if (m) {
          g.matrix.copy(m);
          g.matrixWorldNeedsUpdate = true;
        }
      }
      for (const lig of ligaments) skinLigament(lig, runtime.bones, clock.current);
    } else {
      // Static: make sure shared ligament geometry shows the rest pose (another instance may animate).
      for (const lig of ligaments) if (lig.lastToken !== -1 && !Number.isNaN(lig.lastToken)) skinLigament(lig, runtime.bones, -1);
    }
  }, POSE_PRIORITY);

  const bonesWithParts = useMemo(() => {
    const map = new Map<string, { parts: PartSpec[]; markers: PlacedMarker[] }>();
    for (const p of parts) {
      if (!map.has(p.bone)) map.set(p.bone, { parts: [], markers: [] });
      map.get(p.bone)!.parts.push(p);
    }
    for (const m of markers) {
      if (!map.has(m.bone)) map.set(m.bone, { parts: [], markers: [] });
      map.get(m.bone)!.markers.push(m);
    }
    return [...map.entries()];
  }, [parts, markers]);

  if (!geoms || !layout || !ligaments || !runtime) return <group ref={outer} />;
  const analysis = mode === 'analysis';
  return (
    <group ref={outer} visible={appear > 0}>
      <Hanger set={set} attach={layout.attach} axis={layout.attachAxis} collarRadius={collarRadius} />
      <group position={layout.position} quaternion={layout.quaternion} scale={layout.scale}>
        {bonesWithParts.map(([bone, content]) => (
          <group
            key={bone}
            matrixAutoUpdate={false}
            ref={(g) => {
              if (g) boneGroups.current.set(bone, g);
              else boneGroups.current.delete(bone);
            }}
          >
            {content.parts.map((p) => (
              <mesh
                key={p.key}
                geometry={geoms.get(meshJobKey(p.job, partQuality(p, quality)))}
                material={surfaceMaterial(set, p.role)}
                onBeforeRender={set.beforeRender}
              />
            ))}
            {content.markers.map((m) => (
              <Marker key={m.key} m={m} radius={def.markerRadius} set={set} analysis={analysis} low={quality === 'low'} />
            ))}
          </group>
        ))}
        {ligaments.map((lig) => (
          <mesh
            key={lig.key}
            geometry={lig.geometry}
            material={lig.material === 'tendon' ? set.surfaces.tendon : set.surfaces.ligament}
            frustumCulled={false}
            onBeforeRender={set.beforeRender}
          />
        ))}
        {analysis && overlay ? overlay(runtime) : null}
      </group>
    </group>
  );
}
