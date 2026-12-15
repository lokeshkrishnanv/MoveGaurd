import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { KNEE_SPECIMEN_META, MODEL_META } from '../../meta';
import { runMeshJob, type MeshJobResult } from '../../mesh/jobs';
import type { ModelQuality, VariationId } from '../../types';
import { getVariationRig } from '../../VariationModel';
import { KNEE_SPECIMEN_DEF } from '../knee/kneeRig';
import { computeLayout, getLigaments, getMarkers, partQuality, partsFor, restBones, type RigDef } from '../rig/rig';
import { UNIT_CYLINDER, UNIT_SPHERE, UNIT_SPHERE_LOW } from '../overlays/primitives';
import { rightLoadShare, SYMMETRY_DEF, SYMMETRY_REST } from './pelvisRig';
import { JUMP_LANDING_DEF } from './limbRig';

const meshCache = new Map<string, MeshJobResult>();
function mesh(job: string, quality: ModelQuality): MeshJobResult {
  const key = `${job}@${quality}`;
  let r = meshCache.get(key);
  if (!r) meshCache.set(key, (r = runMeshJob(job, quality)));
  return r;
}

const trisOf = (g: { index: { count: number } | null }) => (g.index ? g.index.count / 3 : 0);
const markerTris = (quality: ModelQuality) => trisOf(quality === 'low' ? UNIT_SPHERE_LOW : UNIT_SPHERE) + trisOf(UNIT_CYLINDER);

/** Rendered triangles of one model instance (bone/cartilage meshes, ligaments, markers). */
function budget(def: RigDef<unknown>, quality: ModelQuality): number {
  let tris = 0;
  for (const p of partsFor(def, quality)) tris += mesh(p.job, partQuality(p, quality)).triangles;
  for (const l of getLigaments(def, quality)) tris += trisOf(l.geometry);
  return tris + def.markers.length * markerTris(quality);
}

function layoutOf(def: RigDef<unknown>, quality: ModelQuality) {
  return computeLayout(def, quality, (p) => mesh(p.job, partQuality(p, quality)).positions, getLigaments(def, quality));
}

/**
 * Horizontal extent on screen (orthographic, camera looking down -z) once the model is turned by
 * `yaw`: mesh vertices of every rendered part plus the corners of the overlay space.
 */
function projectedWidth(def: RigDef<unknown>, quality: ModelQuality, yaw: number): number {
  const layout = layoutOf(def, quality);
  const bones = restBones(def);
  const tilt = new THREE.Matrix4().makeRotationFromQuaternion(layout.quaternion);
  const c = Math.cos(yaw), s = Math.sin(yaw);
  const v = new THREE.Vector3();
  let lo = Infinity, hi = -Infinity;
  const add = () => {
    v.multiplyScalar(layout.scale).add(layout.position);
    const x = v.x * c + v.z * s;
    lo = Math.min(lo, x);
    hi = Math.max(hi, x);
  };
  for (const p of partsFor(def, quality)) {
    const P = mesh(p.job, partQuality(p, quality)).positions;
    const m = new THREE.Matrix4().multiplyMatrices(tilt, bones.get(p.bone) ?? new THREE.Matrix4());
    for (let i = 0; i < P.length; i += 3) {
      v.set(P[i], P[i + 1], P[i + 2]).applyMatrix4(m);
      add();
    }
  }
  const o = def.overlayBounds;
  if (o) {
    for (const x of [o.min[0], o.max[0]])
      for (const y of [o.min[1], o.max[1]])
        for (const z of [o.min[2], o.max[2]]) {
          v.set(x, y, z).applyMatrix4(tilt);
          add();
        }
  }
  return hi - lo;
}

const ASSEMBLIES: VariationId[] = ['jump-landing', 'squat', 'symmetry', 'knee-alignment'];
/** Every SDF model with its meta: the anatomy variations plus the hero's default knee specimen. */
const FRAMED = [
  ...ASSEMBLIES.map((id) => ({ id: id as string, def: getVariationRig(id), meta: MODEL_META[id] })),
  { id: 'knee-specimen', def: KNEE_SPECIMEN_DEF as RigDef<unknown>, meta: KNEE_SPECIMEN_META },
];

describe('anatomy variations', () => {
  for (const { id, def, meta } of FRAMED) {
    it(`${id}: framing follows the contract and matches its meta`, () => {
      expect(def).toBeDefined();
      if (!def) return;
      const layout = layoutOf(def, 'low');
      const width = projectedWidth(def, 'low', meta.defaultYaw);
      console.info(
        `[layout] ${id}: height ${layout.height.toFixed(3)} width@yaw ${width.toFixed(3)} max-extent ${layout.width.toFixed(3)} (meta ${meta.height} / ${meta.width})`,
      );
      expect(layout.height).toBeGreaterThanOrEqual(1.6);
      expect(layout.height).toBeLessThanOrEqual(2.2);
      expect(width).toBeLessThanOrEqual(1.6);
      // Meta is the measured layout rounded up slightly (the hero frames with it).
      expect(meta.height).toBeGreaterThanOrEqual(layout.height - 0.005);
      expect(meta.height - layout.height).toBeLessThan(0.1);
      expect(meta.width).toBeGreaterThanOrEqual(width - 0.005);
      expect(meta.width - width).toBeLessThan(0.12);
      // The hang point sits above the model, which is centred on x/z.
      expect(layout.max.y).toBeLessThan(0.1);
      expect(Math.abs(layout.min.x + layout.max.x)).toBeLessThan(0.02);
      expect(Math.abs(layout.min.z + layout.max.z)).toBeLessThan(0.02);
    });
  }

  for (const id of ASSEMBLIES) {
    it(`${id}: stays within the triangle budget on low`, () => {
      const def = getVariationRig(id);
      if (!def) return;
      const tris = budget(def, 'low');
      console.info(`[budget] ${id} low: ${tris} triangles`);
      expect(tris).toBeLessThanOrEqual(80_000);
    });
  }

  it('poses every bone with finite matrices and places every marker on its bone', () => {
    for (const def of [JUMP_LANDING_DEF, SYMMETRY_DEF, getVariationRig('squat'), KNEE_SPECIMEN_DEF] as RigDef<unknown>[]) {
      const bones = restBones(def);
      for (const p of def.parts) {
        const m = bones.get(p.bone);
        expect(m, `${def.key}: ${p.bone}`).toBeDefined();
        expect(m!.elements.every(Number.isFinite)).toBe(true);
      }
      for (const m of getMarkers(def)) {
        expect(Number.isFinite(m.point.x + m.point.y + m.point.z)).toBe(true);
        expect(Math.abs(m.normal.length() - 1)).toBeLessThan(1e-3);
      }
      // Idle motion keeps poses finite.
      if (def.idle) {
        const out = def.clonePose(def.rest);
        def.idle(2.3, def.rest, out);
        expect(def.pose(out, new Map()).size).toBe(bones.size);
      }
    }
  });

  it('symmetry load share is even at rest and shifts with the idle sway', () => {
    expect(rightLoadShare(SYMMETRY_REST)).toBeCloseTo(0.5, 6);
    const shifted = SYMMETRY_DEF.clonePose(SYMMETRY_REST);
    SYMMETRY_DEF.idle?.(1.6, SYMMETRY_REST, shifted);
    expect(rightLoadShare(shifted)).toBeGreaterThan(0.5);
    expect(rightLoadShare(shifted)).toBeLessThanOrEqual(0.58);
  });
});

/** Opt-in (slow): MG_BUDGET_HIGH=1 npx vitest run src/models/anatomy/assembly */
describe.runIf(process.env.MG_BUDGET_HIGH === '1')('high-quality budget', () => {
  for (const id of ASSEMBLIES) {
    it(`${id}: stays within the triangle budget on high`, () => {
      const def = getVariationRig(id);
      if (!def) return;
      const tris = budget(def, 'high');
      console.info(`[budget] ${id} high: ${tris} triangles`);
      expect(tris).toBeLessThanOrEqual(300_000);
    }, 120_000);
  }
});
