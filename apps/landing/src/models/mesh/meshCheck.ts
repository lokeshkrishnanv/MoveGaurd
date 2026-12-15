import type { MeshData } from './surfaceNets';

export interface MeshReport {
  vertices: number;
  triangles: number;
  nonFinite: number;
  /** Directed edges used by more than one triangle (non-manifold or inconsistent winding). */
  duplicateEdges: number;
  /** Directed edges whose reverse edge is missing (holes). */
  openEdges: number;
  /** Share of triangles whose winding agrees with the vertex normals (outward), in percent. */
  outwardPct: number;
  min: [number, number, number];
  max: [number, number, number];
}

/** Topology and sanity report used by tests and the lab. */
export function checkMesh(mesh: MeshData): MeshReport {
  const { positions: P, normals: N, indices: I } = mesh;
  let nonFinite = 0;
  for (let i = 0; i < P.length; i++) if (!Number.isFinite(P[i])) nonFinite++;
  for (let i = 0; i < N.length; i++) if (!Number.isFinite(N[i])) nonFinite++;
  const vcount = P.length / 3;
  const directed = new Map<number, number>();
  for (let t = 0; t < I.length; t += 3) {
    for (let e = 0; e < 3; e++) {
      const a = I[t + e], b = I[t + ((e + 1) % 3)];
      const key = a * vcount + b;
      directed.set(key, (directed.get(key) ?? 0) + 1);
    }
  }
  let duplicateEdges = 0, openEdges = 0;
  for (const [key, count] of directed) {
    if (count > 1) duplicateEdges++;
    const a = Math.floor(key / vcount), b = key % vcount;
    if (!directed.has(b * vcount + a)) openEdges++;
  }
  let agree = 0, counted = 0;
  for (let t = 0; t < I.length; t += 3) {
    const a = I[t] * 3, b = I[t + 1] * 3, c = I[t + 2] * 3;
    const ux = P[b] - P[a], uy = P[b + 1] - P[a + 1], uz = P[b + 2] - P[a + 2];
    const vx = P[c] - P[a], vy = P[c + 1] - P[a + 1], vz = P[c + 2] - P[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (Math.hypot(fx, fy, fz) < 1e-12) continue;
    counted++;
    const nx = N[a] + N[b] + N[c], ny = N[a + 1] + N[b + 1] + N[c + 1], nz = N[a + 2] + N[b + 2] + N[c + 2];
    if (fx * nx + fy * ny + fz * nz > 0) agree++;
  }
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < P.length; i += 3) {
    for (let k = 0; k < 3; k++) {
      if (P[i + k] < min[k]) min[k] = P[i + k];
      if (P[i + k] > max[k]) max[k] = P[i + k];
    }
  }
  return {
    vertices: vcount,
    triangles: I.length / 3,
    nonFinite,
    duplicateEdges,
    openEdges,
    outwardPct: counted ? (100 * agree) / counted : 0,
    min,
    max,
  };
}
