import type { Sdf } from './sdf';

/** Sample heights along the normal (in units of `scale`) and their weights. */
const H = [0.12, 0.32, 0.62, 1.0, 1.5, 2.15];
const W = [1, 0.88, 0.74, 0.6, 0.46, 0.34];
const WSUM = W.reduce((a, b) => a + b, 0);

/**
 * Per-vertex ambient occlusion from signed distance fields (0 = open, 1 = fully occluded): samples
 * the distance at increasing heights along the normal; where it is shorter than the height, nearby
 * geometry (the mesh itself or the `occluder`, e.g. the opposite joint surface) blocks ambient light.
 * Pure TypeScript: runs in the mesher worker.
 */
export function bakeOcclusion(
  positions: Float32Array,
  normals: Float32Array,
  sdf: Sdf,
  occluder: Sdf | undefined,
  scale = 1,
): Float32Array {
  const out = new Float32Array(positions.length / 3);
  for (let v = 0, o = 0; o < positions.length; v++, o += 3) {
    const px = positions[o], py = positions[o + 1], pz = positions[o + 2];
    const nx = normals[o], ny = normals[o + 1], nz = normals[o + 2];
    let occ = 0;
    for (let k = 0; k < H.length; k++) {
      const h = H[k] * scale;
      const x = px + nx * h, y = py + ny * h, z = pz + nz * h;
      let d = sdf(x, y, z);
      if (occluder) d = Math.min(d, occluder(x, y, z));
      const t = (h - d) / h;
      occ += W[k] * (t < 0 ? 0 : t > 1 ? 1 : t);
    }
    const a = (occ / WSUM) * 1.35;
    out[v] = a > 1 ? 1 : a;
  }
  return out;
}
