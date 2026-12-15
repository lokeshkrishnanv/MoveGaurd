/**
 * Signed distance definitions of the knee region of a RIGHT leg, in centimetres.
 * Frame: +x medial, +y up, +z anterior; the joint line (gap between the cartilage surfaces) is y = 0.
 * Proportions follow typical adult values: epicondylar width ~8.5 cm, condyle AP depth ~6 cm,
 * tibial plateau 7.6 x 4.8 cm, patella ~4.5 cm tall and 2.2 cm thick, femoral shaft ~2.8 cm.
 * Pure functions (no allocations) shared by the mesher worker, the main thread and tests.
 */
import {
  boxDistance,
  clamp01,
  sdCapsule,
  sdEllipse2,
  sdEllipsoid,
  sdEllipticPrism,
  sdRoundBox,
  sdSphere,
  sdTaperedCapsule,
  sdTriangle2,
  smax,
  smin,
  smoothstep,
  ssub,
} from '../../mesh/sdf';

// ---- Femur ------------------------------------------------------------------------------------

/** Anatomical axis of the femoral shaft: 6 degrees of valgus (top goes lateral, -x) and a mild anterior bow. */
const FEMUR_TILT = Math.tan((6 * Math.PI) / 180);
export function femurAxisX(y: number): number {
  return 0.15 - (y - 4.5) * FEMUR_TILT;
}
export function femurAxisZ(y: number): number {
  const t = clamp01((y - 4.5) / 34);
  return 0.45 + 0.75 * Math.sin(Math.PI * t);
}

// Shaft segment end points (precomputed).
const FS0y = 4.5, FS1y = 13, FS2y = 24, FS3y = 37.5;
const FS0x = femurAxisX(FS0y), FS0z = femurAxisZ(FS0y);
const FS1x = femurAxisX(FS1y), FS1z = femurAxisZ(FS1y);
const FS2x = femurAxisX(FS2y), FS2z = femurAxisZ(FS2y);
const FS3x = femurAxisX(FS3y), FS3z = femurAxisZ(FS3y);

/** Intercondylar notch carve (shared with the cartilage region and the ligament attachments). */
function femurNotch(x: number, y: number, z: number): number {
  const arch = sdCapsule(x, y, z, 0.05, 1.15, -3.9, 0.05, 1.55, 0.25, 0.98);
  const below = sdRoundBox(x, y, z, 0.05, -0.4, -1.6, 0.92, 1.5, 2.4, 0.3);
  return smin(arch, below, 0.4);
}

/** Distal femur and shaft, not truncated (the knee specimen and the full femur both use it). */
export function femurDistal(x: number, y: number, z: number): number {
  // Shaft: bowed, slightly tapering.
  let d = sdTaperedCapsule(x, y, z, FS0x, FS0y, FS0z, FS1x, FS1y, FS1z, 1.75, 1.42);
  d = smin(d, sdTaperedCapsule(x, y, z, FS1x, FS1y, FS1z, FS2x, FS2y, FS2z, 1.42, 1.36), 0.5);
  d = smin(d, sdTaperedCapsule(x, y, z, FS2x, FS2y, FS2z, FS3x, FS3y, FS3z, 1.36, 1.5), 0.5);
  if (y > 11) return d; // above the metaphyseal blend only the shaft matters
  // Metaphyseal flare: an elliptic cone (wider medio-laterally) blended into the shaft, so the outline
  // is a concave trumpet rather than a bulb.
  d = smin(d, sdTaperedCapsule(x / 1.16, y, (z + 0.2) / 0.86, 0.04, 8.0, 0.25, 0.04, 4.3, -0.15, 1.15, 2.75) * 0.86, 1.6);
  // Condyles: medial is longer and reaches lower (the joint line stays horizontal with the shaft valgus).
  const condM = sdEllipsoid(x, y, z, 2.15, 2.35, -0.55, 1.45, 2.05, 2.55);
  const condL = sdEllipsoid(x, y, z, -2.05, 2.45, -0.45, 1.5, 2.05, 2.5);
  let cond = smin(condM, condL, 0.6);
  // Trochlea (anterior patellar surface) with a more prominent lateral facet.
  cond = smin(cond, sdEllipsoid(x, y, z, 0.0, 3.55, 0.85, 2.85, 2.0, 1.6), 1.0);
  cond = smin(cond, sdEllipsoid(x, y, z, -1.45, 3.75, 1.3, 1.15, 1.65, 1.2), 0.6);
  d = smin(d, cond, 1.1);
  // Epicondyles and adductor tubercle.
  d = smin(d, sdEllipsoid(x, y, z, 3.55, 3.15, -0.4, 0.78, 0.95, 0.88), 0.85);
  d = smin(d, sdEllipsoid(x, y, z, -3.45, 3.2, -0.35, 0.72, 0.9, 0.82), 0.85);
  d = smin(d, sdEllipsoid(x, y, z, 3.15, 5.2, -0.75, 0.55, 0.8, 0.55), 0.7);
  // Trochlear groove: shallow vertical channel between the facets.
  d = ssub(d, sdCapsule(x, y, z, 0.25, 1.4, 3.15, 0.05, 5.6, 2.95, 1.12), 0.75);
  // Intercondylar notch.
  d = ssub(d, femurNotch(x, y, z), 0.35);
  return d;
}

export const KNEE_FEMUR_TOP = 12.6;
export const KNEE_TIBIA_BOTTOM = -11.2;
export const KNEE_FIBULA_BOTTOM = -11.2;
export const FEMUR_CANAL_RADIUS = 0.72;
export const TIBIA_CANAL_RADIUS = 0.62;
export const CANAL_DEPTH = 1.35;

/** Knee specimen femur: truncated with a clean saw cut and an open medullary canal. */
export function femurKnee(x: number, y: number, z: number): number {
  const top = KNEE_FEMUR_TOP;
  let d = femurDistal(x, y, z);
  const cx = femurAxisX(top), cz = femurAxisZ(top);
  d = ssub(d, sdCapsule(x, y, z, cx, top + 1, cz, cx, top - CANAL_DEPTH, cz, FEMUR_CANAL_RADIUS), 0.14);
  return smax(d, y - top, 0.16);
}

/** Uncut distal femur below the cut level (used to classify the section depth). */
export function femurCanalAxis(top: number): [number, number, number] {
  return [femurAxisX(top), top, femurAxisZ(top)];
}

// ---- Tibia ------------------------------------------------------------------------------------

/** Tibial shaft axis (nearly vertical, slightly anterior distally). */
export function tibiaAxisX(y: number): number {
  return 0.25 + (y + 3.5) * -0.006;
}
export function tibiaAxisZ(y: number): number {
  return -0.2 + (y + 3.5) * -0.008;
}

const TS0y = -3.5, TS1y = -20, TS2y = -35.5;
const TS0x = tibiaAxisX(TS0y), TS0z = tibiaAxisZ(TS0y);
const TS1x = tibiaAxisX(TS1y), TS1z = tibiaAxisZ(TS1y);
const TS2x = tibiaAxisX(TS2y), TS2z = tibiaAxisZ(TS2y);

/** Fibular head centre (the tibia carves a facet around it so the two never intersect). */
export const FIBULA_HEAD: readonly [number, number, number] = [-3.6, -3.05, -2.05];

/** Proximal tibia and shaft, not truncated. */
export function tibiaProximal(x: number, y: number, z: number): number {
  // Shaft with an anterior crest (subtly triangular section).
  let d = sdTaperedCapsule(x, y, z, TS0x, TS0y, TS0z, TS1x, TS1y, TS1z, 1.5, 1.18);
  d = smin(d, sdTaperedCapsule(x, y, z, TS1x, TS1y, TS1z, TS2x, TS2y, TS2z, 1.18, 1.32), 0.6);
  d = smin(d, sdCapsule(x, y, z, TS0x + 0.25, -5.0, TS0z + 0.95, TS1x + 0.15, TS1y, TS1z + 0.75, 0.42), 0.75);
  if (y < -10) return d;
  // Plateau: medial and lateral condyles as elliptic prisms (bean-shaped outline), flat top at y = -0.35,
  // with a generously rounded rim that rolls into the metaphysis.
  const pm = sdEllipticPrism(x, y, z, 1.95, -0.35, 1.95, 2.4, -2.4, -0.35, 0.62);
  const pl = sdEllipticPrism(x, y, z, -1.85, -0.15, 1.85, 2.12, -2.4, -0.35, 0.62);
  let plateau = smin(pm, pl, 0.9);
  // Metaphysis tapering into the shaft (elliptic cone, concave flare).
  const cone = sdTaperedCapsule(x / 1.18, y, (z + 0.35) / 0.84, 0.13, -1.9, 0, 0.21, -6.8, 0.1, 2.45, 1.25) * 0.84;
  plateau = smin(plateau, smax(cone, y + 0.75, 0.6), 1.4);
  d = smin(d, plateau, 1.6);
  // Shallow concavity of the medial plateau.
  d = ssub(d, sdEllipsoid(x, y, z, 1.95, 1.62, -0.35, 1.45, 2.1, 1.85), 0.35);
  // Intercondylar eminence (medial and lateral tubercles).
  d = smin(d, sdEllipsoid(x, y, z, 0.42, -0.35, -0.3, 0.34, 0.6, 0.55), 0.22);
  d = smin(d, sdEllipsoid(x, y, z, -0.36, -0.42, -0.4, 0.32, 0.54, 0.5), 0.22);
  // Tibial tuberosity and Gerdy's tubercle.
  d = smin(d, sdEllipsoid(x, y, z, 0.55, -3.7, 1.5, 0.95, 1.5, 0.66), 0.9);
  d = smin(d, sdEllipsoid(x, y, z, -2.25, -1.75, 1.15, 0.72, 0.7, 0.6), 0.6);
  // Fibular facet: keep clear of the fibular head.
  d = smax(d, -(sdSphere(x, y, z, FIBULA_HEAD[0], FIBULA_HEAD[1], FIBULA_HEAD[2], 1.22)), 0.3);
  return d;
}

/** Knee specimen tibia: truncated with an open medullary canal. */
export function tibiaKnee(x: number, y: number, z: number): number {
  const b = KNEE_TIBIA_BOTTOM;
  let d = tibiaProximal(x, y, z);
  const cx = tibiaAxisX(b), cz = tibiaAxisZ(b);
  d = ssub(d, sdCapsule(x, y, z, cx, b - 1, cz, cx, b + CANAL_DEPTH, cz, TIBIA_CANAL_RADIUS), 0.14);
  return smax(d, b - y, 0.16);
}

// ---- Fibula -----------------------------------------------------------------------------------

/** Proximal fibula (head, styloid, shaft), not truncated. Shaft continues to y = -36. */
export function fibulaProximal(x: number, y: number, z: number): number {
  const [hx, hy, hz] = FIBULA_HEAD;
  let d = sdEllipsoid(x, y, z, hx, hy, hz, 1.12, 1.15, 1.02);
  d = smin(d, sdEllipsoid(x, y, z, hx - 0.3, hy + 1.0, hz - 0.35, 0.4, 0.6, 0.4), 0.45);
  d = smin(d, sdTaperedCapsule(x, y, z, hx + 0.1, hy - 0.9, hz + 0.1, -3.05, -20, -1.4, 0.6, 0.6), 1.1);
  d = smin(d, sdTaperedCapsule(x, y, z, -3.05, -20, -1.4, -2.75, -36, -1.0, 0.62, 0.7), 0.5);
  return d;
}

export function fibulaKnee(x: number, y: number, z: number): number {
  return smax(fibulaProximal(x, y, z), KNEE_FIBULA_BOTTOM - y, 0.12);
}

// ---- Patella ----------------------------------------------------------------------------------

/** Patella centre in extension (knee frame). */
export const PATELLA_CENTER: readonly [number, number, number] = [0.15, 3.95, 4.25];

/** Patella in its own frame (centre at the origin, +z anterior): rounded triangle, apex down. */
export function patellaLocal(x: number, y: number, z: number): number {
  // Shield outline (base up, apex down) with a lens-shaped thickness profile.
  const d2 = sdTriangle2(x, y, -1.38, 1.12, 1.45, 1.12, 0.06, -1.62) - 0.86;
  const half = Math.max(0.25, 1.04 - 0.055 * x * x - 0.05 * (y - 0.35) * (y - 0.35));
  let d = smax(d2, Math.abs(z - 0.04) - half, 0.62);
  // Flatten the posterior surface slightly and add the median ridge.
  d = smax(d, -z - 0.82 + 0.18 * Math.exp(-(x - 0.1) * (x - 0.1) * 1.6), 0.35);
  // Fine longitudinal striations on the anterior surface.
  if (z > 0.3) d += 0.022 * Math.sin(x * 7.5 + Math.sin(y * 1.3)) * smoothstep(0.3, 0.9, z);
  return d;
}

export function patellaKnee(x: number, y: number, z: number): number {
  return patellaLocal(x - PATELLA_CENTER[0], y - PATELLA_CENTER[1], z - PATELLA_CENTER[2]);
}

// ---- Articular cartilage -----------------------------------------------------------------------

/**
 * A cartilage shell around `bone`, restricted to `region` (negative inside). The outer surface feathers
 * from `outer` down to 0.02 above the bone over `feather` cm inside the region boundary, so the
 * cartilage blends into the bone instead of ending in a thick rim.
 */
function shell(bone: number, outer: number, inner: number, region: number, k: number, feather = 0.9): number {
  const f = smoothstep(0, -feather, region);
  return smax(smax(bone - (0.02 + (outer - 0.02) * f), -(bone + inner), 0.04), region, k);
}

/** Femoral cartilage: trochlea and the inferior/posterior surfaces of both condyles. */
export function femoralCartilage(x: number, y: number, z: number, outer = 0.26): number {
  if (boxDistance(x, y, z, -3.8, -0.4, -3.8, 3.8, 5.8, 3.4) > 0.6) return boxDistance(x, y, z, -3.8, -0.4, -3.8, 3.8, 5.8, 3.4);
  const bone = femurDistal(x, y, z);
  const troch = sdRoundBox(x, y, z, -0.1, 2.6, 2.3, 2.55, 2.55, 1.75, 0.6);
  const med = sdRoundBox(x, y, z, 2.05, 1.4, -1.25, 1.28, 2.15, 2.75, 0.6);
  const lat = sdRoundBox(x, y, z, -2.0, 1.45, -1.25, 1.28, 2.2, 2.75, 0.6);
  let region = smin(troch, smin(med, lat, 0.5), 0.8);
  region = smax(region, -(femurNotch(x, y, z) - 0.12), 0.2);
  return shell(bone, outer, 0.12, region, 0.22);
}

/** Tibial cartilage on both plateaus (not on the eminence). */
export function tibialCartilage(x: number, y: number, z: number, outer = 0.24): number {
  if (boxDistance(x, y, z, -3.8, -1.2, -2.8, 4.0, 0.3, 2.3) > 0.5) return boxDistance(x, y, z, -3.8, -1.2, -2.8, 4.0, 0.3, 2.3);
  const bone = tibiaProximal(x, y, z);
  // Plateau compartments, clear of the intercondylar eminence and short of the meniscal rim.
  const rm = sdEllipse2(x, z, 2.12, -0.35, 1.3, 1.95);
  const rl = sdEllipse2(x, z, -1.98, -0.15, 1.2, 1.7);
  const region = smax(smin(rm, rl, 0.2), -(y + 0.9), 0.1);
  return shell(bone, outer, 0.1, region, 0.18);
}

/** Retropatellar cartilage (the thickest in the body), patella frame. */
export function patellarCartilageLocal(x: number, y: number, z: number, outer = 0.38): number {
  const bone = patellaLocal(x, y, z);
  const region = smax(sdEllipse2(x, y, 0.0, 0.45, 1.85, 1.75), z + 0.3, 0.2);
  return shell(bone, outer, 0.12, region, 0.18);
}

export function patellarCartilageKnee(x: number, y: number, z: number): number {
  return patellarCartilageLocal(x - PATELLA_CENTER[0], y - PATELLA_CENTER[1], z - PATELLA_CENTER[2]);
}

// ---- Menisci ----------------------------------------------------------------------------------

/**
 * Wedge-shaped fibrocartilage ring on a plateau. (cx, cz) centre, (ax, az) outer radii, `width`
 * radial width (scaled by `posteriorWiden` toward the back), gap centred at angle `gapAngle`
 * (radians, atan2(dz, dx)) with half-angle `gapHalf`.
 */
function meniscus(
  x: number, y: number, z: number,
  cx: number, cz: number, ax: number, az: number,
  width: number, posteriorWiden: number,
  gapAngle: number, gapHalf: number,
): number {
  const dx = x - cx, dz = z - cz;
  const s = Math.hypot(dx / ax, dz / az);
  const R = (ax + az) * 0.5;
  const u = (1 - s) * R; // cm inward from the outer rim
  const ang = Math.atan2(dz, dx);
  const back = clamp01(-Math.sin(ang)); // 1 at the posterior horn
  const w = width * (1 + posteriorWiden * back);
  const yb = -0.33, yt = 0.36, yi = -0.12;
  let d = sdTriangle2(u, y, 0.1, yb + 0.1, 0.1, yt - 0.12, w - 0.08, yi) - 0.13;
  // Horn gap.
  let da = Math.abs(ang - gapAngle);
  if (da > Math.PI) da = 2 * Math.PI - da;
  const r = Math.max(R - u, 0.3);
  d = smax(d, (gapHalf - da) * r, 0.25);
  return d;
}

/** Medial (C-shaped) meniscus. */
export function meniscusMedial(x: number, y: number, z: number): number {
  if (boxDistance(x, y, z, -0.2, -0.3, -3.0, 4.1, 0.6, 2.3) > 0.4) return boxDistance(x, y, z, -0.2, -0.3, -3.0, 4.1, 0.6, 2.3);
  return meniscus(x, y, z, 1.95, -0.35, 1.93, 2.36, 0.85, 0.55, Math.PI, 0.5);
}

/** Lateral (more circular, nearly closed) meniscus. */
export function meniscusLateral(x: number, y: number, z: number): number {
  if (boxDistance(x, y, z, -3.9, -0.3, -2.5, 0.2, 0.6, 2.1) > 0.4) return boxDistance(x, y, z, -3.9, -0.3, -2.5, 0.2, 0.6, 2.1);
  return meniscus(x, y, z, -1.85, -0.15, 1.78, 2.0, 0.95, 0.15, 0, 0.26);
}
