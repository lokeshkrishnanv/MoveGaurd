/**
 * Adult pelvis in the pelvis frame (cm; origin midway between the hip joint centres, +x the
 * person's left, +y up, +z anterior). Hip joint centres at (±8.6, 0, 0); inter-crest width about
 * 27 cm. Built from landmarks: each iliac wing is a fan of thin plates (triangles) from the ilium
 * body to the crest, with a thickened crest rim; rami are capsule chains around the obturator
 * foramen; the sacrum is a curved wedge with foramina. Mirrored with |x|.
 */
import {
  boxDistance,
  makeChain,
  makeTriangle,
  sdCapsule,
  sdEllipsoid,
  sdSphere,
  smax,
  smin,
  ssub,
  type Sdf,
} from '../../mesh/sdf';

export const HIP_HALF_WIDTH = 8.6;
export const ACETABULUM: readonly [number, number, number] = [HIP_HALF_WIDTH, 0, 0];
/** Top of the sacrum (S1 superior endplate centre): where the hanger attaches. */
export const SACRAL_TOP: readonly [number, number, number] = [0, 7.15, -5.3];

// Landmarks of the left hip bone (x > 0).
const A = ACETABULUM;
const AT = [9.0, 3.1, -0.5];
const ASIS = [11.6, 6.3, 4.9];
const AIIS = [10.3, 3.4, 3.8];
const TUB = [13.0, 9.1, 1.9];
const TOP = [12.3, 10.8, -2.6];
const PC = [8.4, 10.1, -6.7];
const PSIS = [5.0, 7.9, -8.2];
const PIIS = [4.8, 5.0, -8.3];
const SN = [6.5, 1.8, -5.5];
const ISP = [5.5, -1.7, -4.4];
const IT = [6.6, -6.5, -2.5];
const IR = [4.4, -7.3, 1.3];
const IPR = [2.3, -6.0, 4.3];
const SYM = [0.6, -4.3, 5.35];
const PT = [2.7, -2.8, 5.55];
const SPR = [5.7, -1.3, 3.5];
const OB = [5.95, -4.4, 2.3];

const wingPlates: Sdf[] = [
  makeTriangle(AT, AIIS, ASIS),
  makeTriangle(AT, ASIS, TUB),
  makeTriangle(AT, TUB, TOP),
  makeTriangle(AT, TOP, PC),
  makeTriangle(AT, PC, PSIS),
  makeTriangle(AT, PSIS, PIIS),
  makeTriangle(AT, PIIS, SN),
];
const crest = makeChain([ASIS, TUB, TOP, PC, PSIS], [0.55, 0.72, 0.62, 0.6, 0.62], 0.5);
const anterior = makeChain([ASIS, AIIS, [9.9, 1.6, 2.6]], [0.5, 0.55, 0.75], 0.5);
const posterior = makeChain([PSIS, PIIS, SN, ISP], [0.6, 0.62, 0.62, 0.55], 0.6);
const ischium = makeChain([A, [7.0, -3.4, -2.2], IT], [1.45, 1.05, 1.15], 0.8);
const ramus = makeChain([IT, IR, IPR, SYM], [0.95, 0.58, 0.6, 0.78], 0.5);
const superior = makeChain([SYM, PT, SPR, A], [0.8, 0.82, 0.78, 1.2], 0.6);
/** Acetabular opening direction (lateral, inferior, anterior). */
const AC_N = (() => {
  const v = [0.66, -0.5, 0.56];
  const l = Math.hypot(v[0], v[1], v[2]);
  return v.map((c) => c / l);
})();

function hipBone(x: number, y: number, z: number): number {
  let wing = Infinity;
  for (const p of wingPlates) wing = Math.min(wing, p(x, y, z));
  let d = wing - 0.32;
  d = smin(d, crest(x, y, z), 0.9);
  d = smin(d, anterior(x, y, z), 0.6);
  d = smin(d, posterior(x, y, z), 0.7);
  // Ilium body above the acetabulum, ischium and pubic rami around the obturator foramen.
  d = smin(d, sdEllipsoid(x, y, z, 8.8, 1.9, -0.6, 2.05, 2.7, 2.35), 1.0);
  d = smin(d, ischium(x, y, z), 0.9);
  d = smin(d, sdEllipsoid(x, y, z, IT[0], IT[1] - 0.3, IT[2], 1.05, 1.5, 1.0), 0.6);
  d = smin(d, ramus(x, y, z), 0.6);
  d = smin(d, superior(x, y, z), 0.7);
  d = smin(d, sdEllipsoid(x, y, z, 1.35, -4.3, 5.25, 1.25, 1.65, 0.85), 0.6);
  // Acetabular rim (a thick ring open toward AC_N) and the socket itself.
  const rx = x - A[0], ry = y - A[1], rz = z - A[2];
  const r = Math.hypot(rx, ry, rz);
  const rim = smax(Math.abs(r - 2.95) - 0.5, rx * AC_N[0] + ry * AC_N[1] + rz * AC_N[2] - 0.75, 0.4);
  d = smin(d, rim, 0.6);
  d = ssub(d, sdSphere(x, y, z, A[0], A[1], A[2], 2.55), 0.25);
  // Obturator foramen.
  d = ssub(d, sdEllipsoid(x, y, z, OB[0], OB[1], OB[2], 1.25, 1.45, 1.6), 0.45);
  return d;
}

const sacrumUpper = makeTriangle([-5.2, 7.0, -6.5], [5.2, 7.0, -6.5], [0, 2.4, -8.5]);
const sacrumLower = makeTriangle([-2.9, 3.6, -8.1], [2.9, 3.6, -8.1], [0, -1.9, -9.7]);
const coccyx = makeChain(
  [
    [0, -2.3, -9.65],
    [0, -3.6, -9.45],
    [0, -4.7, -8.95],
    [0, -5.5, -8.35],
  ],
  [0.62, 0.5, 0.4, 0.3],
  0.25,
);

function sacrum(x: number, y: number, z: number): number {
  let d = smin(sacrumUpper(x, y, z) - 1.15, sacrumLower(x, y, z) - 0.75, 1.2);
  // S1 body with its flat superior endplate, and the alae.
  d = smin(d, smax(sdEllipsoid(x, y, z, 0, 6.25, -5.4, 2.55, 1.35, 1.8), y - SACRAL_TOP[1], 0.3), 0.8);
  d = smin(d, sdEllipsoid(x, y, z, 3.6, 6.35, -6.4, 2.0, 1.25, 1.55), 0.9);
  d = smin(d, sdEllipsoid(x, y, z, -3.6, 6.35, -6.4, 2.0, 1.25, 1.55), 0.9);
  // Anterior sacral foramina (four pairs).
  const ax = Math.abs(x);
  for (const [fy, fz] of [
    [5.0, -7.1],
    [3.45, -7.75],
    [2.0, -8.35],
    [0.7, -8.85],
  ] as const) {
    d = ssub(d, sdCapsule(ax, y, z, 1.75, fy, fz + 1.6, 1.75, fy, fz - 2.2, 0.36), 0.15);
  }
  return Math.min(d, coccyx(x, y, z));
}

/** Whole pelvis: both hip bones (with a narrow pubic symphysis gap) and the sacrum with coccyx. */
export function pelvisBones(x: number, y: number, z: number): number {
  const far = boxDistance(x, y, z, -14.2, -9.0, -11.0, 14.2, 11.9, 7.0);
  if (far > 0.8) return far;
  const ax = Math.abs(x);
  let d = hipBone(ax, y, z);
  // Pubic symphysis: a thin fibrocartilage gap at the midline in front.
  if (z > 3 && y < -1.5) d = smax(d, 0.16 - ax, 0.08);
  // Sacroiliac joints stay a hard seam (min), so the sacrum reads as its own bone.
  return Math.min(d, sacrum(x, y, z));
}
