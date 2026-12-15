import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { UNIT_CYLINDER, UNIT_SPHERE, placeSegment } from '../anatomy/overlays/primitives';
import { overlayFade, type ModelMaterialSet } from '../materials/ModelMaterialSet';
import { useModelMaterials } from '../materials/useModelMaterials';
import { Hanger } from '../parts/Hanger';
import type { VariationModelProps } from '../types';
import type { PoseSource } from './body';
import { FIGURE_PRIORITY } from './Mannequin';

export type FigureModelProps = Omit<VariationModelProps, 'id'>;

/** Material set + model root for a figure variation (the root defines "model space" for the dissolve). */
export function useFigureSet(props: FigureModelProps) {
  const { mode, accent, secondaryAccent, clippingPlanes, appear = 1, quality = 'high' } = props;
  const set = useModelMaterials({ mode, accent, secondaryAccent, clippingPlanes, appear, quality });
  const root = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    set.setRoot(root.current);
    return () => set.setRoot(null);
  }, [set]);
  return { set, root };
}

/** Accumulated animation time from clamped frame deltas (R3F's clock restarts when the frameloop changes). */
export function useAnimationClock(running: boolean, priority: number, tick: (time: number) => void) {
  const time = useRef(0);
  useFrame((_, delta) => {
    if (!running) return;
    time.current += Math.min(delta, 0.1);
    tick(time.current);
  }, priority);
  return time;
}

/** Set an animated overlay opacity, combined with the dissolve fade of the set. */
export function setOverlayOpacity(set: ModelMaterialSet, m: THREE.Material, value: number): void {
  m.opacity = Math.max(0, value) * overlayFade(set.appear);
}

const UP = new THREE.Vector3(0, 1, 0);
const BALL = new THREE.SphereGeometry(1, 18, 12);

/**
 * Steel hanger ending in a swivel ball seated on the crown of the skull: the eyelet at the origin,
 * a straight rod or an L-shaped armature (shared Hanger) and the ball, half sunk into the crown.
 */
export function FigureHanger({ set, attach, scale }: { set: ModelMaterialSet; attach: THREE.Vector3; scale: number }) {
  const ballR = 0.017 * scale;
  const rodEnd = useMemo(() => attach.clone().addScaledVector(UP, ballR * 0.8), [attach, ballR]);
  return (
    <group>
      <Hanger set={set} attach={rodEnd} axis={UP} collarRadius={0.011} />
      <mesh geometry={BALL} material={set.surfaces.metal} position={attach} scale={ballR} onBeforeRender={set.beforeRender} />
    </group>
  );
}

/** Pairs drawn by line figures (trunk and limbs; the face stays clean). */
export const BODY_LINES: readonly (readonly [number, number])[] = [
  [11, 12], [11, 23], [12, 24], [23, 24],
  [11, 13], [13, 15], [12, 14], [14, 16],
  [23, 25], [25, 27], [27, 29], [29, 31], [27, 31],
  [24, 26], [26, 28], [28, 30], [30, 32], [28, 32],
];

const _dummy = new THREE.Object3D();

/**
 * A thin line skeleton of a pose (motion trails, ghost echoes): one instanced draw for every bone and
 * one for the joint dots.
 */
export function LineFigure({ source, material, radius, dotRadius = 0, pairs = BODY_LINES }: { source: PoseSource; material: THREE.Material; radius: number; dotRadius?: number; pairs?: readonly (readonly [number, number])[] }) {
  const lines = useRef<THREE.InstancedMesh>(null);
  const dots = useRef<THREE.InstancedMesh>(null);
  const joints = useMemo(() => [...new Set(pairs.flat())], [pairs]);
  const last = useRef(-1);
  const apply = () => {
    const l = lines.current;
    if (!l) return;
    pairs.forEach(([a, b], k) => {
      placeSegment(_dummy, source.points[a], source.points[b], radius);
      _dummy.updateMatrix();
      l.setMatrixAt(k, _dummy.matrix);
    });
    l.instanceMatrix.needsUpdate = true;
    const d = dots.current;
    if (d) {
      joints.forEach((j, k) => {
        _dummy.position.copy(source.points[j]);
        _dummy.quaternion.identity();
        _dummy.scale.setScalar(dotRadius);
        _dummy.updateMatrix();
        d.setMatrixAt(k, _dummy.matrix);
      });
      d.instanceMatrix.needsUpdate = true;
    }
    last.current = source.version;
  };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(apply, [source, material, radius, dotRadius, pairs]);
  useFrame(() => {
    if (last.current !== source.version) apply();
  }, FIGURE_PRIORITY);
  return (
    <group>
      <instancedMesh ref={lines} args={[UNIT_CYLINDER, material, pairs.length]} frustumCulled={false} renderOrder={3} dispose={null} />
      {dotRadius > 0 ? <instancedMesh ref={dots} args={[UNIT_SPHERE, material, joints.length]} frustumCulled={false} renderOrder={3} dispose={null} /> : null}
    </group>
  );
}
