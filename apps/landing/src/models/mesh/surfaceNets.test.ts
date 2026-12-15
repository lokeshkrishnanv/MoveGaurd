import { describe, expect, it } from 'vitest';
import { checkMesh } from './meshCheck';
import { sdCapsule, sdEllipsoid, sdSphere, smin, ssub } from './sdf';
import { splitSections } from './sections';
import { surfaceNets, type SurfaceNetsStats } from './surfaceNets';

const sphere = (x: number, y: number, z: number) => sdSphere(x, y, z, 0, 0, 0, 0.5);

const boneLike = (x: number, y: number, z: number) => {
  const shaft = sdCapsule(x, y, z, 0, 0.1, 0, 0, 0.9, 0, 0.11);
  const condM = sdEllipsoid(x, y, z, 0.1, 0, 0, 0.12, 0.1, 0.15);
  const condL = sdEllipsoid(x, y, z, -0.1, 0, 0, 0.12, 0.1, 0.15);
  let d = smin(shaft, smin(condM, condL, 0.05), 0.12);
  d = ssub(d, sdCapsule(x, y, z, 0, -0.08, -0.2, 0, -0.08, 0.2, 0.035), 0.02);
  return Math.max(d, y - 0.8); // flat cut at y = 0.8
};

describe('surfaceNets', () => {
  it('meshes a sphere into a closed, outward, finite mesh within its bounds', () => {
    const m = surfaceNets(sphere, [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], 0.04);
    const r = checkMesh(m);
    expect(r.triangles).toBeGreaterThan(500);
    expect(r.nonFinite).toBe(0);
    expect(r.openEdges).toBe(0);
    expect(r.duplicateEdges).toBe(0);
    expect(r.outwardPct).toBeGreaterThan(99.5);
    for (let k = 0; k < 3; k++) {
      expect(r.min[k]).toBeGreaterThan(-0.52);
      expect(r.max[k]).toBeLessThan(0.52);
      expect(r.max[k] - r.min[k]).toBeGreaterThan(0.9);
    }
    // Vertices lie on the surface (within a cell).
    for (let i = 0; i < m.positions.length; i += 3) {
      expect(Math.abs(Math.hypot(m.positions[i], m.positions[i + 1], m.positions[i + 2]) - 0.5)).toBeLessThan(0.04);
    }
  });

  it('narrow band gives the same topology as full evaluation with far fewer SDF calls', () => {
    const full: SurfaceNetsStats = { nodes: 0, evaluated: 0 };
    const band: SurfaceNetsStats = { nodes: 0, evaluated: 0 };
    const a = surfaceNets(boneLike, [-0.25, -0.12, -0.17], [0.25, 0.82, 0.17], 0.012, { block: 1 }, full);
    const b = surfaceNets(boneLike, [-0.25, -0.12, -0.17], [0.25, 0.82, 0.17], 0.012, { block: 4 }, band);
    expect(b.indices.length).toBe(a.indices.length);
    expect(b.positions.length).toBe(a.positions.length);
    expect(Array.from(b.positions)).toEqual(Array.from(a.positions));
    expect(band.evaluated).toBeLessThan(full.evaluated);
    // A small object in a large volume: most blocks are skipped.
    const sparse: SurfaceNetsStats = { nodes: 0, evaluated: 0 };
    surfaceNets((x, y, z) => sdSphere(x, y, z, 0, 0, 0, 0.2), [-1, -1, -1], [1, 1, 1], 0.02, {}, sparse);
    expect(sparse.evaluated).toBeLessThan(sparse.nodes * 0.15);
    const r = checkMesh(b);
    expect(r.openEdges).toBe(0);
    expect(r.nonFinite).toBe(0);
    expect(r.outwardPct).toBeGreaterThan(99);
  });

  it('returns an empty mesh when the surface is outside the bounds', () => {
    const m = surfaceNets((x, y, z) => sdSphere(x, y, z, 5, 5, 5, 0.2), [-0.5, -0.5, -0.5], [0.5, 0.5, 0.5], 0.05);
    expect(m.indices.length).toBe(0);
    expect(m.positions.length).toBe(0);
  });
});

describe('splitSections', () => {
  it('moves the flat cut face into material group 1 and keeps every triangle', () => {
    const m = surfaceNets(boneLike, [-0.25, -0.12, -0.17], [0.25, 0.82, 0.17], 0.012);
    const s = splitSections(m, [{ point: [0, 0.8, 0], normal: [0, 1, 0] }], 0.012);
    expect(s.groups).toHaveLength(2);
    expect(s.groups[0].count + s.groups[1].count).toBe(m.indices.length);
    expect(s.groups[1].count).toBeGreaterThan(0);
    // Every cut-face vertex sits on the cut plane (depth ~0) and normals point up.
    for (let i = s.groups[1].start; i < s.groups[1].start + s.groups[1].count; i++) {
      const v = s.indices[i];
      expect(Math.abs(s.positions[v * 3 + 1] - 0.8)).toBeLessThan(0.02);
    }
    expect(s.section.length).toBe(m.positions.length / 3);
  });
});
