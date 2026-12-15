/**
 * Scalar signed distance primitives (negative inside). Pure TypeScript, no allocations, no three
 * import, so the same code runs in the mesher worker, in the main thread fallback and in Node tests.
 * Anatomy SDFs are authored in centimetres.
 */
export type Sdf = (x: number, y: number, z: number) => number;

export function sdSphere(x: number, y: number, z: number, cx: number, cy: number, cz: number, r: number): number {
  return Math.hypot(x - cx, y - cy, z - cz) - r;
}

/** Capsule from a to b with radius r. */
export function sdCapsule(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  r: number,
): number {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - r;
}

/** Capsule whose radius varies linearly from ra (at a) to rb (at b). Not exact, fine for blending. */
export function sdTaperedCapsule(
  x: number, y: number, z: number,
  ax: number, ay: number, az: number,
  bx: number, by: number, bz: number,
  ra: number, rb: number,
): number {
  const pax = x - ax, pay = y - ay, paz = z - az;
  const bax = bx - ax, bay = by - ay, baz = bz - az;
  const h = Math.min(1, Math.max(0, (pax * bax + pay * bay + paz * baz) / (bax * bax + bay * bay + baz * baz)));
  return Math.hypot(pax - bax * h, pay - bay * h, paz - baz * h) - (ra + (rb - ra) * h);
}

/** Ellipsoid centred at c with radii r (Inigo Quilez's bound approximation, good near the surface). */
export function sdEllipsoid(
  x: number, y: number, z: number,
  cx: number, cy: number, cz: number,
  rx: number, ry: number, rz: number,
): number {
  const px = x - cx, py = y - cy, pz = z - cz;
  const k0 = Math.hypot(px / rx, py / ry, pz / rz);
  const k1 = Math.hypot(px / (rx * rx), py / (ry * ry), pz / (rz * rz));
  return k1 === 0 ? -Math.min(rx, ry, rz) : (k0 * (k0 - 1)) / k1;
}

/** Axis-aligned box centred at c with half extents h and corner radius r. */
export function sdRoundBox(
  x: number, y: number, z: number,
  cx: number, cy: number, cz: number,
  hx: number, hy: number, hz: number,
  r: number,
): number {
  const qx = Math.abs(x - cx) - hx + r, qy = Math.abs(y - cy) - hy + r, qz = Math.abs(z - cz) - hz + r;
  return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
}

/** Signed distance to the plane through p with unit normal n (positive on the normal side). */
export function sdPlane(x: number, y: number, z: number, px: number, py: number, pz: number, nx: number, ny: number, nz: number): number {
  return (x - px) * nx + (y - py) * ny + (z - pz) * nz;
}

/** Lower bound of the distance to an axis-aligned box (0 inside): cheap far-field early-out. */
export function boxDistance(x: number, y: number, z: number, minX: number, minY: number, minZ: number, maxX: number, maxY: number, maxZ: number): number {
  const dx = Math.max(minX - x, 0, x - maxX);
  const dy = Math.max(minY - y, 0, y - maxY);
  const dz = Math.max(minZ - z, 0, z - maxZ);
  return Math.hypot(dx, dy, dz);
}

/** Polynomial smooth union; k = blend radius. */
export function smin(a: number, b: number, k: number): number {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}

/** Polynomial smooth intersection. */
export function smax(a: number, b: number, k: number): number {
  return -smin(-a, -b, k);
}

/** Smooth subtraction: carve b out of a. */
export function ssub(a: number, b: number, k: number): number {
  return -smin(-a, b, k);
}

/** Linear interpolation clamp helper. */
export function clamp01(t: number): number {
  return t < 0 ? 0 : t > 1 ? 1 : t;
}

/** First-order distance estimate to an ellipse in a plane (f / |grad f|), good near the curve. */
export function sdEllipse2(u: number, v: number, cu: number, cv: number, ru: number, rv: number): number {
  const pu = (u - cu) / ru, pv = (v - cv) / rv;
  const k = Math.hypot(pu, pv);
  if (k === 0) return -Math.min(ru, rv);
  const g = Math.hypot(pu / ru, pv / rv) / k;
  return (k - 1) / g;
}

/** Elliptic prism along y (from y0 to y1) with rounded edges of radius r. */
export function sdEllipticPrism(
  x: number, y: number, z: number,
  cx: number, cz: number, rx: number, rz: number,
  y0: number, y1: number, r: number,
): number {
  const d2 = sdEllipse2(x, z, cx, cz, rx - r, rz - r);
  const dy = Math.abs(y - (y0 + y1) * 0.5) - ((y1 - y0) * 0.5 - r);
  return Math.min(Math.max(d2, dy), 0) + Math.hypot(Math.max(d2, 0), Math.max(dy, 0)) - r;
}

/** Exact signed distance to a 2D triangle (a, b, c) (Inigo Quilez). */
export function sdTriangle2(
  px: number, py: number,
  ax: number, ay: number, bx: number, by: number, cx: number, cy: number,
): number {
  const e0x = bx - ax, e0y = by - ay, e1x = cx - bx, e1y = cy - by, e2x = ax - cx, e2y = ay - cy;
  const v0x = px - ax, v0y = py - ay, v1x = px - bx, v1y = py - by, v2x = px - cx, v2y = py - cy;
  const h0 = clamp01((v0x * e0x + v0y * e0y) / (e0x * e0x + e0y * e0y));
  const h1 = clamp01((v1x * e1x + v1y * e1y) / (e1x * e1x + e1y * e1y));
  const h2 = clamp01((v2x * e2x + v2y * e2y) / (e2x * e2x + e2y * e2y));
  const q0x = v0x - e0x * h0, q0y = v0y - e0y * h0;
  const q1x = v1x - e1x * h1, q1y = v1y - e1y * h1;
  const q2x = v2x - e2x * h2, q2y = v2y - e2y * h2;
  const s = Math.sign(e0x * e2y - e0y * e2x);
  const d = Math.min(q0x * q0x + q0y * q0y, q1x * q1x + q1y * q1y, q2x * q2x + q2y * q2y);
  const sg = Math.min(s * (v0x * e0y - v0y * e0x), s * (v1x * e1y - v1y * e1x), s * (v2x * e2y - v2y * e2x));
  return -Math.sqrt(d) * Math.sign(sg);
}

/** Smooth step helper for SDF modulation. */
export function smoothstep(e0: number, e1: number, x: number): number {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

/**
 * Unsigned distance to a 3D triangle (Inigo Quilez), with the edge/normal vectors precomputed.
 * Subtract half a thickness to get a thin plate through three landmarks.
 */
export function makeTriangle(a: readonly number[], b: readonly number[], c: readonly number[]): Sdf {
  const [ax, ay, az] = a;
  const bax = b[0] - ax, bay = b[1] - ay, baz = b[2] - az;
  const cbx = c[0] - b[0], cby = c[1] - b[1], cbz = c[2] - b[2];
  const acx = ax - c[0], acy = ay - c[1], acz = az - c[2];
  // nor = ba x ac
  const nx = bay * acz - baz * acy, ny = baz * acx - bax * acz, nz = bax * acy - bay * acx;
  const nn = nx * nx + ny * ny + nz * nz;
  // Edge-plane normals: cross(edge, nor).
  const e0x = bay * nz - baz * ny, e0y = baz * nx - bax * nz, e0z = bax * ny - bay * nx;
  const e1x = cby * nz - cbz * ny, e1y = cbz * nx - cbx * nz, e1z = cbx * ny - cby * nx;
  const e2x = acy * nz - acz * ny, e2y = acz * nx - acx * nz, e2z = acx * ny - acy * nx;
  const ba2 = bax * bax + bay * bay + baz * baz, cb2 = cbx * cbx + cby * cby + cbz * cbz, ac2 = acx * acx + acy * acy + acz * acz;
  const [bx, by, bz] = b;
  const [cx, cy, cz] = c;
  return (px, py, pz) => {
    const pax = px - ax, pay = py - ay, paz = pz - az;
    const pbx = px - bx, pby = py - by, pbz = pz - bz;
    const pcx = px - cx, pcy = py - cy, pcz = pz - cz;
    const s0 = Math.sign(e0x * pax + e0y * pay + e0z * paz);
    const s1 = Math.sign(e1x * pbx + e1y * pby + e1z * pbz);
    const s2 = Math.sign(e2x * pcx + e2y * pcy + e2z * pcz);
    if (s0 + s1 + s2 < 2) {
      const t0 = clamp01((bax * pax + bay * pay + baz * paz) / ba2);
      const t1 = clamp01((cbx * pbx + cby * pby + cbz * pbz) / cb2);
      const t2 = clamp01((acx * pcx + acy * pcy + acz * pcz) / ac2);
      const d0 = (bax * t0 - pax) ** 2 + (bay * t0 - pay) ** 2 + (baz * t0 - paz) ** 2;
      const d1 = (cbx * t1 - pbx) ** 2 + (cby * t1 - pby) ** 2 + (cbz * t1 - pbz) ** 2;
      const d2 = (acx * t2 - pcx) ** 2 + (acy * t2 - pcy) ** 2 + (acz * t2 - pcz) ** 2;
      return Math.sqrt(Math.min(d0, d1, d2));
    }
    const dn = nx * pax + ny * pay + nz * paz;
    return Math.sqrt((dn * dn) / nn);
  };
}

/** Capsule chain through points with per-point radii (tapered segments), smoothly unioned. */
export function makeChain(points: readonly (readonly number[])[], radii: readonly number[], k: number): Sdf {
  const n = points.length - 1;
  return (x, y, z) => {
    let d = Infinity;
    for (let i = 0; i < n; i++) {
      const a = points[i], b = points[i + 1];
      const s = sdTaperedCapsule(x, y, z, a[0], a[1], a[2], b[0], b[1], b[2], radii[i], radii[i + 1]);
      d = i === 0 ? s : smin(d, s, k);
    }
    return d;
  };
}
