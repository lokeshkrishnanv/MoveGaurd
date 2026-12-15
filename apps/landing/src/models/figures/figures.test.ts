import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { LANDMARK as L } from '@moveguard/core';
import { MODEL_META } from '../meta';
import { passportHullPoints } from '../passport/layout';
import { PASSPORT_DEFAULT_YAW } from '../passport/PassportObject';
import { centreOfMass, createBodyPoints, createHeadFrame, crownPoint, headFrame, kneeInAngles, sampleBody } from './body';
import { cueStrength } from './CoachingModel';
import { fatigueLabel, getFatigueGhosts } from './FatigueDriftModel';
import { figureTriangles, getFigureGeometry } from './geometry';
import { TRAIL_STEP, sinceStrike, trailLength } from './RunningModel';
import { LIMBS, createSkeletonPose, forEachFigureVertex, poseSkeleton } from './skeleton';
import { COACH_PERIOD, COACH_STATIC_T, FIGURE_SPECS, RUN_PERIOD, getPlacement, pinToCrown, referenceTimes, sampleFigure, type FigureId } from './specs';

const yawX = (v: THREE.Vector3, yaw: number) => v.x * Math.cos(yaw) + v.z * Math.sin(yaw);

/** Height below the hang point and on-screen width at the default yaw over the whole loop. */
function measureFigure(id: FigureId): { height: number; width: number } {
  const spec = FIGURE_SPECS[id];
  const { attach } = getPlacement(id);
  const yaw = MODEL_META[id].defaultYaw;
  const geo = getFigureGeometry('high');
  const pose = createSkeletonPose();
  let minY = Infinity, lo = Infinity, hi = -Infinity;
  const add = (v: THREE.Vector3, pad = 0) => {
    minY = Math.min(minY, v.y);
    const x = yawX(v, yaw);
    lo = Math.min(lo, x - pad);
    hi = Math.max(hi, x + pad);
  };
  const visitPose = (pts: THREE.Vector3[]) => {
    poseSkeleton(pts, spec.scale, pose);
    forEachFigureVertex(geo, pose, (v) => add(v));
  };
  if (id === 'fatigue-drift') {
    const ghosts = getFatigueGhosts('high');
    for (const g of ghosts) visitPose(g.source.points);
    // Label column (billboards: always screen-aligned) beside the left knee.
    let maxX = -Infinity;
    for (const g of ghosts) for (const p of g.source.points) maxX = Math.max(maxX, p.x);
    const label = new THREE.Vector3(maxX + 0.07 * spec.scale, 0, ghosts[0].source.points[L.LEFT_KNEE].z);
    const labelWidth = 0.04 * spec.scale * 4.9 + 0.012 * spec.scale;
    hi = Math.max(hi, yawX(label, yaw) + labelWidth);
  } else {
    const pts = createBodyPoints();
    const period = id === 'running' ? RUN_PERIOD : COACH_PERIOD;
    for (let i = 0; i < 24; i++) {
      sampleFigure(id, (i / 24) * period, pts);
      pinToCrown(pts, attach, spec.scale);
      visitPose(pts);
      if (id === 'running') {
        // Foot-strike rings (r <= 0.16 m) around both feet.
        for (const f of [L.LEFT_FOOT_INDEX, L.RIGHT_FOOT_INDEX]) add(pts[f], 0.16 * spec.scale);
      } else {
        // Chevrons beside the knees, sound-wave arcs at the right ear.
        for (const k of [L.LEFT_KNEE, L.RIGHT_KNEE]) add(pts[k], 0.13 * spec.scale);
        add(pts[L.RIGHT_EAR], 0.11 * spec.scale);
      }
    }
  }
  return { height: -minY, width: hi - lo };
}

describe('figure body sampling', () => {
  it('maps rig landmarks to model space (y up, facing +z, +x = left)', () => {
    const p = sampleBody('standing', 0, {}, 0, { scale: 1 }, createBodyPoints());
    expect(p[L.NOSE].y).toBeGreaterThan(0.6);
    expect(p[L.LEFT_ANKLE].y).toBeLessThan(-0.8);
    expect(p[L.NOSE].z).toBeGreaterThan(p[L.LEFT_EAR].z);
    expect(p[L.LEFT_HIP].x).toBeGreaterThan(0);
    const crown = crownPoint(headFrame(p, createHeadFrame()), 1, new THREE.Vector3());
    // Rig body: 1.72 m tall, hips 0.91 m above the floor.
    expect(crown.y).toBeGreaterThan(0.78);
    expect(crown.y).toBeLessThan(0.83);
    const com = centreOfMass(p, new THREE.Vector3());
    expect(Math.abs(com.x)).toBeLessThan(0.01);
    expect(com.y).toBeGreaterThan(0);
  });

  it('places every long bone from its landmark pair', () => {
    const p = sampleFigure('running', 0.2, createBodyPoints());
    const pose = poseSkeleton(p, 1, createSkeletonPose());
    const o = new THREE.Vector3(0, 0, 0).applyMatrix4(pose.limbs.femur[0]);
    const e = new THREE.Vector3(0, 1, 0).applyMatrix4(pose.limbs.femur[0]);
    expect(o.distanceTo(p[L.LEFT_HIP])).toBeLessThan(1e-9);
    expect(e.distanceTo(p[L.LEFT_KNEE])).toBeLessThan(1e-9);
    const t = new THREE.Vector3(0, 1, 0).applyMatrix4(pose.limbs.tibia[1]);
    expect(t.distanceTo(p[L.RIGHT_ANKLE])).toBeLessThan(1e-9);
    for (const key of LIMBS) for (const m of pose.limbs[key]) expect(Number.isFinite(m.determinant())).toBe(true);
  });

  it('pins the crown to the attachment while the body moves', () => {
    const { attach } = getPlacement('running');
    const p = createBodyPoints();
    const head = createHeadFrame();
    for (const t of referenceTimes('running', 6)) {
      sampleFigure('running', t, p);
      pinToCrown(p, attach, 1);
      expect(crownPoint(headFrame(p, head), 1, new THREE.Vector3()).distanceTo(attach)).toBeLessThan(1e-9);
    }
  });
});

describe('figure variations', () => {
  it('coaching cue fires at the bottom of the squat and not standing', () => {
    const p = createBodyPoints();
    sampleFigure('coaching', COACH_STATIC_T, p);
    const bottom = kneeInAngles(p);
    expect(cueStrength(bottom.left)).toBeGreaterThan(0.9);
    expect(cueStrength(bottom.right)).toBeGreaterThan(0.9);
    sampleFigure('coaching', 0, p);
    const standing = kneeInAngles(p);
    expect(cueStrength(standing.left)).toBe(0);
  });

  it('fatigue reps drift: knee-in grows, feet stay on the same floor', () => {
    const ghosts = getFatigueGhosts('high');
    expect(ghosts).toHaveLength(5);
    for (let i = 1; i < ghosts.length; i++) expect(ghosts[i].kneeIn).toBeGreaterThan(ghosts[i - 1].kneeIn);
    const floor = (g: (typeof ghosts)[number]) => Math.min(...g.source.points.map((v) => v.y));
    for (const g of ghosts) expect(Math.abs(floor(g) - floor(ghosts[0]))).toBeLessThan(0.01);
    expect(getFatigueGhosts('low').map((g) => g.rep)).toEqual([0, 2, 4]);
    expect(fatigueLabel(4, ghosts[4].kneeIn)).toMatch(/^REP 5 {2}\d+°$/);
  });

  it('running trail and strike timing behave', () => {
    expect(trailLength('high')).toBe(4);
    expect(trailLength('low')).toBe(2);
    expect(TRAIL_STEP * 4).toBeLessThan(RUN_PERIOD / 2);
    expect(sinceStrike(0.08 * RUN_PERIOD, 0)).toBeCloseTo(0.01 * RUN_PERIOD, 9);
    expect(sinceStrike(0.58 * RUN_PERIOD, 0.5)).toBeCloseTo(0.01 * RUN_PERIOD, 9);
  });

  it('keeps the triangle budget per mannequin modest', () => {
    expect(figureTriangles('high')).toBeLessThan(60000);
    expect(figureTriangles('low')).toBeLessThan(figureTriangles('high') / 2);
  });
});

describe('model meta (measured)', () => {
  const ids: FigureId[] = ['running', 'coaching', 'fatigue-drift'];
  for (const id of ids) {
    it(`${id}: meta covers the measured height and width and meets the contract`, () => {
      const m = measureFigure(id);
      const meta = MODEL_META[id];
      console.info(`[meta] ${id} height ${m.height.toFixed(3)} width ${m.width.toFixed(3)} (meta ${meta.height} / ${meta.width})`);
      expect(meta.height).toBeGreaterThanOrEqual(m.height);
      expect(meta.height - m.height).toBeLessThan(0.08);
      expect(meta.width).toBeGreaterThanOrEqual(m.width);
      expect(meta.width - m.width).toBeLessThan(0.12);
      expect(meta.height).toBeGreaterThanOrEqual(1.6);
      expect(meta.height).toBeLessThanOrEqual(2.2);
      expect(meta.width).toBeLessThanOrEqual(1.6);
    });
  }

  it('passport: meta covers the booklet and the rising tiles', () => {
    const meta = MODEL_META.passport;
    expect(meta.defaultYaw).toBe(PASSPORT_DEFAULT_YAW);
    const pts = passportHullPoints(true);
    const height = -Math.min(...pts.map((p) => p.y));
    const xs = pts.map((p) => yawX(p, meta.defaultYaw));
    const width = Math.max(...xs) - Math.min(...xs);
    console.info(`[meta] passport height ${height.toFixed(3)} width ${width.toFixed(3)} (meta ${meta.height} / ${meta.width})`);
    expect(meta.height).toBeGreaterThanOrEqual(height);
    expect(meta.height - height).toBeLessThan(0.08);
    expect(meta.width).toBeGreaterThanOrEqual(width);
    expect(meta.height).toBeGreaterThanOrEqual(1.6);
    expect(meta.width).toBeLessThanOrEqual(1.6);
  });
});
