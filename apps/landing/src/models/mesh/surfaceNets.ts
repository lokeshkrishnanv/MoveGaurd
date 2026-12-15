import type { Sdf } from './sdf';

/** Indexed triangle mesh produced by the mesher (CCW = outward front face). */
export interface MeshData {
  positions: Float32Array;
  normals: Float32Array;
  indices: Uint32Array;
}

export interface SurfaceNetsOptions {
  /**
   * Narrow band: the field is first sampled on a coarse grid (one node every `block` cells); blocks
   * whose corners are all farther from the surface than the block half-diagonal (times `lipschitz`)
   * are filled by interpolation instead of exact evaluation. Default block 4, lipschitz 1.5.
   */
  block?: number;
  lipschitz?: number;
}

export interface SurfaceNetsStats {
  nodes: number;
  evaluated: number;
}

/**
 * Naive Surface Nets over a signed distance function (negative inside): indexed, watertight,
 * consistently wound, one vertex per surface cell, smooth normals from the SDF gradient.
 * `min`/`max` bound the surface (a 2-cell pad is added so it never touches the grid boundary).
 */
export function surfaceNets(
  sdf: Sdf,
  min: readonly [number, number, number],
  max: readonly [number, number, number],
  cell: number,
  options: SurfaceNetsOptions = {},
  stats?: SurfaceNetsStats,
): MeshData {
  const B = Math.max(1, Math.floor(options.block ?? 4));
  const L = options.lipschitz ?? 1.5;
  const ox = min[0] - 2 * cell, oy = min[1] - 2 * cell, oz = min[2] - 2 * cell;
  const nx = Math.ceil((max[0] - min[0]) / cell) + 5;
  const ny = Math.ceil((max[1] - min[1]) / cell) + 5;
  const nz = Math.ceil((max[2] - min[2]) / cell) + 5;
  const sxy = nx * ny;
  const total = nx * ny * nz;
  const field = new Float32Array(total);
  let evaluated = 0;

  if (B === 1) {
    for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) field[i + j * nx + k * sxy] = sdf(ox + i * cell, oy + j * cell, oz + k * cell);
    evaluated = total;
  } else {
    // Coarse samples at fine indices 0, B, 2B, ..., clamped to the last node.
    const cnx = Math.ceil((nx - 1) / B) + 1, cny = Math.ceil((ny - 1) / B) + 1, cnz = Math.ceil((nz - 1) / B) + 1;
    const fi = (c: number, n: number) => Math.min(c * B, n - 1);
    const coarse = new Float32Array(cnx * cny * cnz);
    for (let k = 0; k < cnz; k++) for (let j = 0; j < cny; j++) for (let i = 0; i < cnx; i++) {
      coarse[i + j * cnx + k * cnx * cny] = sdf(ox + fi(i, nx) * cell, oy + fi(j, ny) * cell, oz + fi(k, nz) * cell);
    }
    evaluated += coarse.length;
    const near: number[] = [];
    for (let k = 0; k < cnz - 1; k++) for (let j = 0; j < cny - 1; j++) for (let i = 0; i < cnx - 1; i++) {
      const i0 = fi(i, nx), i1 = fi(i + 1, nx), j0 = fi(j, ny), j1 = fi(j + 1, ny), k0 = fi(k, nz), k1 = fi(k + 1, nz);
      const c000 = coarse[i + j * cnx + k * cnx * cny];
      const c100 = coarse[i + 1 + j * cnx + k * cnx * cny];
      const c010 = coarse[i + (j + 1) * cnx + k * cnx * cny];
      const c110 = coarse[i + 1 + (j + 1) * cnx + k * cnx * cny];
      const c001 = coarse[i + j * cnx + (k + 1) * cnx * cny];
      const c101 = coarse[i + 1 + j * cnx + (k + 1) * cnx * cny];
      const c011 = coarse[i + (j + 1) * cnx + (k + 1) * cnx * cny];
      const c111 = coarse[i + 1 + (j + 1) * cnx + (k + 1) * cnx * cny];
      const half = 0.5 * cell * Math.hypot(i1 - i0, j1 - j0, k1 - k0) * L;
      const neg = c000 < 0;
      const free =
        (c100 < 0) === neg && (c010 < 0) === neg && (c110 < 0) === neg && (c001 < 0) === neg && (c101 < 0) === neg && (c011 < 0) === neg && (c111 < 0) === neg &&
        Math.min(Math.abs(c000), Math.abs(c100), Math.abs(c010), Math.abs(c110), Math.abs(c001), Math.abs(c101), Math.abs(c011), Math.abs(c111)) > half;
      if (!free) {
        near.push(i0, i1, j0, j1, k0, k1);
        continue;
      }
      // Surface-free block: trilinear fill (keeps the sign of the corners).
      for (let kk = k0; kk <= k1; kk++) {
        const tz = k1 === k0 ? 0 : (kk - k0) / (k1 - k0);
        for (let jj = j0; jj <= j1; jj++) {
          const ty = j1 === j0 ? 0 : (jj - j0) / (j1 - j0);
          const a0 = c000 + (c010 - c000) * ty, a1 = c100 + (c110 - c100) * ty;
          const b0 = c001 + (c011 - c001) * ty, b1 = c101 + (c111 - c101) * ty;
          for (let ii = i0; ii <= i1; ii++) {
            const tx = i1 === i0 ? 0 : (ii - i0) / (i1 - i0);
            const lo = a0 + (a1 - a0) * tx, hi = b0 + (b1 - b0) * tx;
            field[ii + jj * nx + kk * sxy] = lo + (hi - lo) * tz;
          }
        }
      }
    }
    // Exact evaluation of every node of near-surface blocks (overwrites shared boundary nodes once).
    const done = new Uint8Array(total);
    for (let n = 0; n < near.length; n += 6) {
      const i0 = near[n], i1 = near[n + 1], j0 = near[n + 2], j1 = near[n + 3], k0 = near[n + 4], k1 = near[n + 5];
      for (let kk = k0; kk <= k1; kk++) for (let jj = j0; jj <= j1; jj++) for (let ii = i0; ii <= i1; ii++) {
        const id = ii + jj * nx + kk * sxy;
        if (done[id]) continue;
        done[id] = 1;
        field[id] = sdf(ox + ii * cell, oy + jj * cell, oz + kk * cell);
        evaluated++;
      }
    }
  }
  if (stats) {
    stats.nodes = total;
    stats.evaluated = evaluated;
  }

  const cellVert = new Int32Array(total).fill(-1);
  let pos = new Float32Array(1 << 15);
  let vcount = 0;
  const CORNERS = [0, 1, nx, nx + 1, sxy, sxy + 1, sxy + nx, sxy + nx + 1];
  const EA = [0, 2, 4, 6, 0, 1, 4, 5, 0, 1, 2, 3];
  const EB = [1, 3, 5, 7, 2, 3, 6, 7, 4, 5, 6, 7];
  const cx = [0, 1, 0, 1, 0, 1, 0, 1], cy = [0, 0, 1, 1, 0, 0, 1, 1], cz = [0, 0, 0, 0, 1, 1, 1, 1];
  const v = new Float32Array(8);
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const base = i + j * nx + k * sxy;
    let mask = 0;
    for (let c = 0; c < 8; c++) {
      const val = field[base + CORNERS[c]];
      v[c] = val;
      if (val < 0) mask |= 1 << c;
    }
    if (mask === 0 || mask === 255) continue;
    let sx = 0, sy = 0, sz = 0, n = 0;
    for (let e = 0; e < 12; e++) {
      const a = EA[e], b = EB[e];
      const va = v[a], vb = v[b];
      if ((va < 0) === (vb < 0)) continue;
      const t = va / (va - vb);
      sx += cx[a] + (cx[b] - cx[a]) * t;
      sy += cy[a] + (cy[b] - cy[a]) * t;
      sz += cz[a] + (cz[b] - cz[a]) * t;
      n++;
    }
    if (vcount * 3 + 3 > pos.length) {
      const grown = new Float32Array(pos.length * 2);
      grown.set(pos);
      pos = grown;
    }
    cellVert[base] = vcount;
    pos[vcount * 3] = ox + (i + sx / n) * cell;
    pos[vcount * 3 + 1] = oy + (j + sy / n) * cell;
    pos[vcount * 3 + 2] = oz + (k + sz / n) * cell;
    vcount++;
  }

  let idx = new Uint32Array(1 << 16);
  let icount = 0;
  const push6 = (a: number, b: number, c: number, d: number, e: number, f: number) => {
    if (icount + 6 > idx.length) {
      const grown = new Uint32Array(idx.length * 2);
      grown.set(idx);
      idx = grown;
    }
    idx[icount++] = a; idx[icount++] = b; idx[icount++] = c;
    idx[icount++] = d; idx[icount++] = e; idx[icount++] = f;
  };
  const quad = (a: number, b: number, c: number, d: number, flip: boolean) => {
    const va = cellVert[a], vb = cellVert[b], vc = cellVert[c], vd = cellVert[d];
    if (va < 0 || vb < 0 || vc < 0 || vd < 0) return;
    if (flip) push6(va, vc, vb, va, vd, vc);
    else push6(va, vb, vc, va, vc, vd);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const p = i + j * nx + k * sxy;
    const inside = field[p] < 0;
    if (inside !== field[p + 1] < 0) quad(p - nx - sxy, p - sxy, p, p - nx, !inside);
    if (inside !== field[p + nx] < 0) quad(p - 1 - sxy, p - 1, p, p - sxy, !inside);
    if (inside !== field[p + sxy] < 0) quad(p - 1 - nx, p - nx, p, p - 1, !inside);
  }

  const positions = pos.slice(0, vcount * 3);
  const normals = new Float32Array(vcount * 3);
  const e = cell * 0.5;
  for (let q = 0; q < positions.length; q += 3) {
    const x = positions[q], y = positions[q + 1], z = positions[q + 2];
    const gx = sdf(x + e, y, z) - sdf(x - e, y, z);
    const gy = sdf(x, y + e, z) - sdf(x, y - e, z);
    const gz = sdf(x, y, z + e) - sdf(x, y, z - e);
    const len = Math.hypot(gx, gy, gz) || 1;
    normals[q] = gx / len;
    normals[q + 1] = gy / len;
    normals[q + 2] = gz / len;
  }
  return { positions, normals, indices: idx.slice(0, icount) };
}

/** Axis-aligned bounds of a mesh's positions. */
export function meshBounds(positions: Float32Array): { min: [number, number, number]; max: [number, number, number] } {
  const min: [number, number, number] = [Infinity, Infinity, Infinity];
  const max: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < positions.length; i += 3) {
    for (let a = 0; a < 3; a++) {
      const val = positions[i + a];
      if (val < min[a]) min[a] = val;
      if (val > max[a]) max[a] = val;
    }
  }
  return { min, max };
}
