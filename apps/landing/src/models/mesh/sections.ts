import type { MeshData } from './surfaceNets';

/** A saw cut through a bone: plane point + unit normal pointing out of the kept bone. */
export interface CutSpec {
  point: readonly [number, number, number];
  normal: readonly [number, number, number];
  /** Open medullary canal centred on `point` along -normal (0 = solid section). */
  canalRadius?: number;
  canalDepth?: number;
}

export interface MeshGroup {
  start: number;
  count: number;
  materialIndex: number;
}

/** Mesh with material groups: 0 = natural surface, 1 = polished cut faces (and canal walls). */
export interface SectionedMesh extends MeshData {
  /** Per-vertex depth (same units as positions) below the cut face; 0 elsewhere. */
  section: Float32Array;
  groups: MeshGroup[];
}

/**
 * Split triangles into natural surface (group 0) and cut-face/canal triangles (group 1), and
 * compute the per-vertex section depth used by the section shader (darker deeper in the canal).
 */
export function splitSections(mesh: MeshData, cuts: readonly CutSpec[], cell: number): SectionedMesh {
  const { positions: P, indices: I } = mesh;
  const triCount = I.length / 3;
  const isSection = new Uint8Array(triCount);
  const section = new Float32Array(P.length / 3);
  let sectionTris = 0;
  for (let t = 0; t < triCount; t++) {
    const a = I[t * 3] * 3, b = I[t * 3 + 1] * 3, c = I[t * 3 + 2] * 3;
    const mx = (P[a] + P[b] + P[c]) / 3, my = (P[a + 1] + P[b + 1] + P[c + 1]) / 3, mz = (P[a + 2] + P[b + 2] + P[c + 2]) / 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    let fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const fl = Math.hypot(fx, fy, fz) || 1;
    fx /= fl; fy /= fl; fz /= fl;
    for (const cut of cuts) {
      const [px, py, pz] = cut.point;
      const [nx, ny, nz] = cut.normal;
      const d = (mx - px) * nx + (my - py) * ny + (mz - pz) * nz; // <= 0 inside the kept bone
      const facing = fx * nx + fy * ny + fz * nz;
      let hit = d > -0.8 * cell && facing > 0.82;
      const canalR = cut.canalRadius ?? 0;
      if (!hit && canalR > 0) {
        const depth = -d;
        const rx = mx - px - nx * d, ry = my - py - ny * d, rz = mz - pz - nz * d;
        const radial = Math.hypot(rx, ry, rz);
        hit = depth > -cell && depth < (cut.canalDepth ?? 0) + 1.5 * cell && radial < canalR + 1.4 * cell;
      }
      if (hit) {
        isSection[t] = 1;
        sectionTris++;
        for (const vi of [I[t * 3], I[t * 3 + 1], I[t * 3 + 2]]) {
          const o = vi * 3;
          const vd = (P[o] - px) * nx + (P[o + 1] - py) * ny + (P[o + 2] - pz) * nz;
          section[vi] = Math.max(section[vi], Math.max(0, -vd));
        }
        break;
      }
    }
  }
  const out = new Uint32Array(I.length);
  let natural = 0;
  let sec = (triCount - sectionTris) * 3;
  for (let t = 0; t < triCount; t++) {
    const dst = isSection[t] ? sec : natural;
    out[dst] = I[t * 3];
    out[dst + 1] = I[t * 3 + 1];
    out[dst + 2] = I[t * 3 + 2];
    if (isSection[t]) sec += 3;
    else natural += 3;
  }
  const groups: MeshGroup[] = [{ start: 0, count: natural, materialIndex: 0 }];
  if (sectionTris > 0) groups.push({ start: natural, count: sectionTris * 3, materialIndex: 1 });
  return { positions: mesh.positions, normals: mesh.normals, indices: out, section, groups };
}
