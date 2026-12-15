import { describe, expect, it } from 'vitest';
import { checkMesh } from './meshCheck';
import { MESH_JOBS, runMeshJob } from './jobs';

/**
 * Every registered anatomy mesh at 'low' quality must be non-empty, finite, closed (watertight) and
 * outward wound, and must stay inside its declared bounds (otherwise the surface was clipped).
 */
describe('mesh job registry', () => {
  for (const id of Object.keys(MESH_JOBS)) {
    it(`${id} produces a closed, finite mesh inside its bounds`, () => {
      const res = runMeshJob(id, 'low');
      const r = checkMesh(res);
      expect(r.triangles).toBeGreaterThan(100);
      expect(r.nonFinite).toBe(0);
      expect(r.openEdges).toBe(0);
      expect(r.outwardPct).toBeGreaterThan(98);
      const spec = MESH_JOBS[id];
      const cell = spec.cell.low;
      for (let k = 0; k < 3; k++) {
        // The mesher pads by 2 cells; a surface touching the padded edge would show the bounds are too tight.
        expect(r.min[k]).toBeGreaterThan(spec.min[k] - 1.5 * cell);
        expect(r.max[k]).toBeLessThan(spec.max[k] + 1.5 * cell);
      }
      const groupTotal = res.groups.reduce((n, g) => n + g.count, 0);
      expect(groupTotal).toBe(res.indices.length);
      if (spec.cuts?.length) expect(res.groups.length).toBe(2);
    });
  }
});
