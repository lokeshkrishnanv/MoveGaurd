import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { UNIT_CYLINDER, UNIT_SPHERE, placeSegment } from '../anatomy/overlays/primitives';
import type { ModelMaterialSet } from '../materials/ModelMaterialSet';
import { useModelMaterials } from '../materials/useModelMaterials';
import { Hanger } from '../parts/Hanger';
import type { ModelQuality, VariationModelProps } from '../types';
import { overlayMaterial, patchedPhysical, useExtraMaterials } from '../figures/materials';
import { HINGE, PASSPORT, PASSPORT_ATTACH_Y, PASSPORT_CENTRE_Y, TILE, tileCentres } from './layout';
import { getPassportTextures } from './textures';

const { width: W, height: H, coverThickness: CT, blockThickness: BT, inset: IN, clip: CLIP } = PASSPORT;
const UP = new THREE.Vector3(0, 1, 0);
/** Rest yaw the hero applies (MODEL_META.passport.defaultYaw); tiles are turned to face the camera at it. */
export const PASSPORT_DEFAULT_YAW = -0.42;

interface PassportGeometry {
  cover: THREE.BufferGeometry;
  block: THREE.BufferGeometry;
  spine: THREE.BufferGeometry;
  clip: THREE.BufferGeometry;
  tile: THREE.BufferGeometry;
  plane: THREE.PlaneGeometry;
}

const geometryCache = new Map<ModelQuality, PassportGeometry>();

function getGeometry(quality: ModelQuality): PassportGeometry {
  let g = geometryCache.get(quality);
  if (g) return g;
  const hi = quality === 'high';
  const blockW = W - IN - 0.012;
  g = {
    cover: new THREE.BoxGeometry(W, H, CT),
    block: new THREE.BoxGeometry(blockW, H - 2 * IN, BT),
    spine: new THREE.CylinderGeometry(BT / 2 + CT, BT / 2 + CT, H, hi ? 28 : 14, 1, false, Math.PI, Math.PI),
    clip: new RoundedBoxGeometry(CLIP.width, CLIP.height, BT + CT + 0.024, hi ? 4 : 2, 0.012),
    tile: new RoundedBoxGeometry(TILE.width, TILE.height, TILE.depth, hi ? 3 : 1, 0.006),
    plane: new THREE.PlaneGeometry(1, 1),
  };
  geometryCache.set(quality, g);
  return g;
}

interface PassportMaterials {
  coverFront: THREE.Material[];
  coverBack: THREE.Material[];
  spine: THREE.Material;
  block: THREE.Material[];
  tile: THREE.Material | null;
  tileFaces: THREE.Material[];
  line: THREE.Material | null;
}

function createMaterials(set: ModelMaterialSet, quality: ModelQuality) {
  const tex = getPassportTextures(quality);
  const analysis = set.mode === 'analysis';
  const created: THREE.Material[] = [];
  const phys = (params: THREE.MeshPhysicalMaterialParameters, features: Parameters<typeof patchedPhysical>[2] = {}, uniforms: Parameters<typeof patchedPhysical>[3] = {}) => {
    const { material } = patchedPhysical(set, params, features, uniforms);
    created.push(material);
    return material;
  };
  let front: THREE.MeshPhysicalMaterial, back: THREE.MeshPhysicalMaterial, inside: THREE.MeshPhysicalMaterial, page: THREE.MeshPhysicalMaterial, edge: THREE.MeshPhysicalMaterial;
  let tile: THREE.MeshPhysicalMaterial | null = null;
  if (!analysis) {
    const linen = { roughness: 0.84, sheen: 0.55, sheenRoughness: 0.65, sheenColor: '#8f95cf', specularIntensity: 0.35 };
    front = phys({ color: '#ffffff', map: tex.coverFront, bumpMap: tex.bumpFront, bumpScale: 1.6, ...linen });
    back = phys({ color: '#ffffff', map: tex.coverBack, bumpMap: tex.bumpBack, bumpScale: 1.2, ...linen });
    inside = phys({ color: '#d8d5e2', roughness: 0.9 });
    page = phys({ color: '#ffffff', map: tex.page, roughness: 0.9, specularIntensity: 0.3 }, { wrap: true }, { uWrap: 0.2, uSssColor: '#e8dcc4' });
    edge = phys({ color: '#efe8d8', roughness: 0.95 }, { wrap: true }, { uWrap: 0.2, uSssColor: '#e8dcc4' });
  } else {
    const graphite = { color: '#262838', roughness: 0.44, metalness: 0.14, clearcoat: 0.32, clearcoatRoughness: 0.3, specularIntensity: 0.55, envMapIntensity: 0.55 };
    // Rim light only: iso-contours would read as stripes on the flat card.
    const rim = { uRimStrength: 0.42, uRimPower: 3 };
    front = phys({ ...graphite, emissiveMap: tex.coverGlow, emissive: set.accent, emissiveIntensity: 1.25 }, { rim: true }, rim);
    back = phys(graphite, { rim: true }, rim);
    inside = phys({ ...graphite, color: '#1d1e2a' }, { rim: true }, { uRimStrength: 0.3, uRimPower: 3 });
    page = phys({ ...graphite, color: '#17171f', roughness: 0.6, emissiveMap: tex.pageGlow, emissive: set.accent, emissiveIntensity: 1.15 }, {}, {});
    edge = phys({ ...graphite, color: '#2c2e3e' }, { rim: true }, { uRimStrength: 0.3, uRimPower: 3 });
    tile = phys({ ...graphite, color: '#2a2c3d' }, { rim: true }, { uRimStrength: 0.7, uRimPower: 2.2 });
    for (const m of [front, page]) set.bind(m.emissive, 'accent');
  }
  // Rim colours follow the accent.
  for (const m of created) {
    const own = set.uniformsOf(m);
    if (own) set.bind(own.uRimColor.value, 'accent');
  }
  const tileFaces = analysis
    ? tex.tiles.map((t) => {
        const m = overlayMaterial(set.accent, 1, { map: t, blending: THREE.AdditiveBlending });
        created.push(m);
        return m;
      })
    : [];
  const line = analysis ? overlayMaterial(set.accent, 0.9) : null;
  if (line) created.push(line);
  // Box faces: +x, -x, +y, -y, +z, -z.
  const value: PassportMaterials = {
    coverFront: [back, back, back, back, front, inside],
    coverBack: [back, back, back, back, inside, back],
    spine: back,
    block: [edge, edge, edge, edge, page, edge],
    tile,
    tileFaces,
    line,
  };
  return {
    value,
    materials: created.map((m) => [m, (tileFaces as THREE.Material[]).includes(m) || m === line ? ('accent' as const) : undefined] as const),
  };
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();
/** Timeline node on the left edge of each tile (tile-local), and the same offset turned to the face yaw. */
const NODE = new THREE.Vector3(-TILE.width / 2 - 0.016, 0, 0);
const NODE_OFFSET = NODE.clone().applyAxisAngle(UP, -PASSPORT_DEFAULT_YAW);

/**
 * 08 Risk Passport: a thick booklet with an embossed MoveGuard mark on a linen cover, slightly open to
 * reveal a printed page (trend line, assessment tiles). Analysis mode: graphite card with luminous data
 * lines and a rising timeline of assessment tiles. Generic labels only ("Assessment 1" to "4").
 */
export function PassportObject({ mode, accent, secondaryAccent, clippingPlanes, appear = 1, quality = 'high', reducedMotion = false }: Omit<VariationModelProps, 'id'>) {
  const set = useModelMaterials({ mode, accent, secondaryAccent, clippingPlanes, appear, quality });
  const root = useRef<THREE.Group>(null);
  useLayoutEffect(() => {
    set.setRoot(root.current);
    return () => set.setRoot(null);
  }, [set]);
  const geo = getGeometry(quality);
  const mats = useExtraMaterials(set, (s) => createMaterials(s, quality), [quality]);
  const analysis = mode === 'analysis';
  const tiles = useMemo(() => tileCentres(), []);
  const tileGroups = useRef<(THREE.Group | null)[]>([]);
  const lineMeshes = useRef<(THREE.Mesh | null)[]>([]);
  const time = useRef(0);
  const attach = useMemo(() => new THREE.Vector3(0, PASSPORT_ATTACH_Y, -CT / 2), []);

  const place = () => {
    tiles.forEach((c, i) => {
      const g = tileGroups.current[i];
      if (g) g.position.set(c.x, c.y + (reducedMotion ? 0 : 0.012 * Math.sin(time.current * 1.1 + i * 0.85)), c.z);
    });
    for (let i = 0; i < tiles.length - 1; i++) {
      const m = lineMeshes.current[i];
      const g0 = tileGroups.current[i];
      const g1 = tileGroups.current[i + 1];
      if (!m || !g0 || !g1) continue;
      _a.copy(g0.position).add(NODE_OFFSET);
      _b.copy(g1.position).add(NODE_OFFSET);
      placeSegment(m, _a, _b, 0.0032);
    }
  };
  useLayoutEffect(place);
  useFrame((_, delta) => {
    if (!analysis || reducedMotion) return;
    time.current += Math.min(delta, 0.1);
    place();
  });

  const faceYaw = -PASSPORT_DEFAULT_YAW;
  return (
    <group ref={root} visible={appear > 0}>
      <Hanger set={set} attach={attach} axis={UP} collarRadius={0.02} />
      <group position={[0, PASSPORT_CENTRE_Y, 0]}>
        <mesh geometry={geo.clip} material={set.surfaces.metal} position={[0, H / 2 + CLIP.height / 2 - CLIP.overlap, -CT / 2]} onBeforeRender={set.beforeRender} />
        <mesh geometry={geo.cover} material={mats.coverBack} position={[0, 0, -BT / 2 - CT / 2]} onBeforeRender={set.beforeRender} />
        <mesh geometry={geo.block} material={mats.block} position={[-W / 2 + 0.006 + (W - IN - 0.012) / 2, 0, 0]} onBeforeRender={set.beforeRender} />
        <mesh geometry={geo.spine} material={mats.spine} position={[-W / 2, 0, 0]} onBeforeRender={set.beforeRender} />
        <group position={[HINGE.x, 0, HINGE.z]} rotation-y={-PASSPORT.open}>
          <mesh geometry={geo.cover} material={mats.coverFront} position={[W / 2, 0, 0]} onBeforeRender={set.beforeRender} />
        </group>
        {analysis && mats.tile
          ? tiles.map((_, i) => (
              <group key={i} ref={(g) => void (tileGroups.current[i] = g)} rotation-y={faceYaw}>
                <mesh geometry={geo.tile} material={mats.tile ?? undefined} onBeforeRender={set.beforeRender} />
                {mats.tileFaces[i] ? (
                  <mesh geometry={geo.plane} material={mats.tileFaces[i]} position={[0, 0, TILE.depth / 2 + 0.0015]} scale={[TILE.width * 0.94, TILE.height * 0.9, 1]} renderOrder={4} />
                ) : null}
                <mesh geometry={UNIT_SPHERE} material={mats.line ?? undefined} position={NODE} scale={0.0085} renderOrder={4} />
              </group>
            ))
          : null}
        {analysis && mats.line
          ? [0, 1, 2].map((i) => <mesh key={`l${i}`} ref={(m) => void (lineMeshes.current[i] = m)} geometry={UNIT_CYLINDER} material={mats.line ?? undefined} renderOrder={3} />)
          : null}
      </group>
    </group>
  );
}
