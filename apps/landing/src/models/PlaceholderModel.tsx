import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { EYELET, HANGER_DROP } from './anatomy/rig/rig';
import { useModelMaterials } from './materials/useModelMaterials';
import { MODEL_META } from './meta';
import { Hanger } from './parts/Hanger';
import type { ModelQuality, VariationModelProps } from './types';

const pebbles = new Map<string, THREE.LatheGeometry>();

/** Smooth superellipse "pebble" of revolution hanging below y = 0 (cached per size and quality). */
function pebble(height: number, radius: number, quality: ModelQuality): THREE.LatheGeometry {
  const key = `${height.toFixed(3)}:${radius.toFixed(3)}:${quality}`;
  let g = pebbles.get(key);
  if (!g) {
    const steps = quality === 'high' ? 48 : 24;
    const pts: THREE.Vector2[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      const k = Math.abs(2 * t - 1);
      const r = radius * Math.pow(Math.max(0, 1 - Math.pow(k, 2.6)), 1 / 2.6) * (1 - 0.12 * t);
      pts.push(new THREE.Vector2(Math.max(r, 1e-4), -t * height));
    }
    g = new THREE.LatheGeometry(pts, quality === 'high' ? 64 : 32);
    pebbles.set(key, g);
  }
  return g;
}

/**
 * Neutral stand-in for variations whose models live in another module (figures, passport) until
 * they are wired into VariationModel: a smooth pebble on the same hanger, sized from MODEL_META.
 */
export function PlaceholderModel({ id, mode, accent, secondaryAccent, clippingPlanes, appear = 1, quality = 'high' }: VariationModelProps) {
  const set = useModelMaterials({ mode, accent, secondaryAccent, clippingPlanes, appear, quality });
  const outer = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    set.setRoot(outer.current);
    return () => set.setRoot(null);
  }, [set]);
  const meta = MODEL_META[id];
  const top = -(2 * EYELET.radius + HANGER_DROP);
  const bodyHeight = Math.max(0.4, meta.height + top);
  const geometry = pebble(bodyHeight, Math.min(meta.width * 0.3, bodyHeight * 0.22), quality);
  const hang = useMemo(() => ({ attach: new THREE.Vector3(0, top, 0), axis: new THREE.Vector3(0, 1, 0) }), [top]);
  return (
    <group ref={outer} visible={appear > 0}>
      <Hanger set={set} attach={hang.attach} axis={hang.axis} collarRadius={0.034} />
      <mesh geometry={geometry} material={set.surfaces.bone} position={[0, top, 0]} onBeforeRender={set.beforeRender} />
    </group>
  );
}
