import * as THREE from 'three';
import { mergeGeometries, mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import type { ModelQuality } from '../types';

/**
 * Sculpted bone-like segment geometry of the mannequin, built once per quality and shared by every
 * figure instance (both hero renders, every ghost). Sizes are metres for the rig's default body
 * (1.72 m); the poser scales them by the figure scale.
 *
 * Frames:
 * - long segments (lathes) run along +y from 0 (proximal landmark) to 1 (distal landmark); the
 *   poser stretches y to the landmark distance. x is the lateral reference, z = x × y.
 * - skull: origin between the ears, +y up, +z toward the nose, +x toward the left ear.
 * - thorax (ribs, sternum, clavicles, spine): origin between the shoulders, +y toward the shoulders
 *   from the hips, +z forward.
 * - pelvis: origin between the hip joints, +x toward the left hip, +y up the trunk, +z forward.
 */
export type SegmentKey = 'skull' | 'neck' | 'thorax' | 'pelvis' | 'humerus' | 'forearm' | 'hand' | 'femur' | 'tibia' | 'foot' | 'joint';

export type FigureGeometry = Record<SegmentKey, THREE.BufferGeometry>;

type Profile = readonly (readonly [number, number])[];

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Strip uv/normal, weld coincident vertices (lathe seams, poles) and recompute smooth normals. */
function finish(g: THREE.BufferGeometry): THREE.BufferGeometry {
  g.deleteAttribute('uv');
  g.deleteAttribute('normal');
  const m = mergeVertices(g, 1e-6);
  g.dispose();
  m.computeVertexNormals();
  m.computeBoundingSphere();
  m.computeBoundingBox();
  return m;
}

/** Lathe through a Catmull-Rom profile of [t, radius] points, closed at both ends. */
function lathe(profile: Profile, steps: number, radial: number, shape?: (v: THREE.Vector3, t: number) => void): THREE.BufferGeometry {
  const curve = new THREE.SplineCurve(profile.map(([t, r]) => new THREE.Vector2(r, t)));
  const pts = curve.getPoints(steps).map((p) => new THREE.Vector2(Math.max(0, p.x), p.y));
  pts[0].x = 0;
  pts[pts.length - 1].x = 0;
  const g = new THREE.LatheGeometry(pts, radial);
  if (shape) {
    const pos = g.attributes.position as THREE.BufferAttribute;
    const v = new THREE.Vector3();
    for (let i = 0; i < pos.count; i++) {
      v.fromBufferAttribute(pos, i);
      shape(v, v.y);
      pos.setXYZ(i, v.x, v.y, v.z);
    }
  }
  return g;
}

function detail(quality: ModelQuality) {
  return quality === 'high' ? { steps: 40, radial: 20, sphere: [40, 28] as const, tube: 72, tubeRadial: 8, joint: [20, 14] as const } : { steps: 18, radial: 10, sphere: [22, 14] as const, tube: 36, tubeRadial: 5, joint: [12, 8] as const };
}

// ---------------------------------------------------------------------------------------------
// Long bones (unit length along +y)

const HUMERUS: Profile = [[0, 0], [0.008, 0.012], [0.03, 0.019], [0.08, 0.019], [0.16, 0.0135], [0.5, 0.0115], [0.82, 0.0135], [0.93, 0.02], [0.975, 0.017], [0.993, 0.009], [1, 0]];
const ULNA: Profile = [[0, 0], [0.01, 0.011], [0.05, 0.013], [0.15, 0.0095], [0.6, 0.007], [0.92, 0.0065], [0.98, 0.007], [1, 0]];
const RADIUS: Profile = [[0, 0], [0.02, 0.008], [0.15, 0.0075], [0.6, 0.008], [0.88, 0.011], [0.96, 0.013], [0.99, 0.009], [1, 0]];
const HAND: Profile = [[0, 0], [0.04, 0.014], [0.25, 0.02], [0.6, 0.021], [0.85, 0.017], [0.96, 0.01], [1, 0]];
const FEMUR: Profile = [[0, 0], [0.01, 0.016], [0.04, 0.022], [0.09, 0.02], [0.18, 0.016], [0.5, 0.0145], [0.8, 0.0165], [0.9, 0.024], [0.95, 0.029], [0.985, 0.024], [1, 0]];
const TIBIA: Profile = [[0, 0], [0.012, 0.022], [0.035, 0.031], [0.07, 0.029], [0.15, 0.02], [0.4, 0.0155], [0.78, 0.0125], [0.92, 0.0155], [0.975, 0.018], [0.995, 0.01], [1, 0]];
const FOOT: Profile = [[0, 0], [0.02, 0.017], [0.1, 0.024], [0.35, 0.026], [0.65, 0.025], [0.88, 0.02], [0.97, 0.012], [1, 0]];
const NECK: Profile = [[0, 0], [0.04, 0.014], [0.12, 0.017], [0.5, 0.0165], [0.88, 0.017], [0.96, 0.014], [1, 0]];

function forearm(steps: number, radial: number): THREE.BufferGeometry {
  const ulna = lathe(ULNA, steps, radial, (v) => (v.x -= 0.0105));
  const radius = lathe(RADIUS, steps, radial, (v) => (v.x += 0.0105));
  for (const g of [ulna, radius]) {
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
  }
  const merged = mergeGeometries([ulna, radius]);
  ulna.dispose();
  radius.dispose();
  return finish(merged);
}

// ---------------------------------------------------------------------------------------------
// Skull: a deformed sphere (cranium ellipsoid, tapered jaw, eye sockets, nose)

const EYES = [new THREE.Vector3(0.032, 0.03, 0.08), new THREE.Vector3(-0.032, 0.03, 0.08)];
const NOSE = new THREE.Vector3(0, -0.006, 0.088);
const CRANIUM_CENTRE = new THREE.Vector3(0, 0.03, -0.008);

function skull(ws: number, hs: number): THREE.BufferGeometry {
  const g = new THREE.SphereGeometry(1, ws, hs);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const u = new THREE.Vector3();
  const p = new THREE.Vector3();
  const n = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    u.fromBufferAttribute(pos, i);
    p.set(u.x * 0.074 * (0.93 + 0.07 * Math.abs(u.y)), u.y * 0.098, u.z * 0.1).add(CRANIUM_CENTRE);
    // Jaw: the front-lower region drops to the chin and narrows.
    const w = smooth(0.15, -0.75, u.y) * smooth(-0.35, 0.55, u.z);
    p.y -= 0.058 * w;
    p.x *= 1 - 0.38 * w;
    p.z += 0.006 * w;
    // Occiput tuck above the neck.
    p.z += 0.012 * smooth(-0.1, -0.7, u.y) * smooth(0, -0.8, u.z);
    n.copy(p).sub(CRANIUM_CENTRE).normalize();
    for (const e of EYES) {
      const d = p.distanceTo(e) / 0.024;
      if (d < 1) p.addScaledVector(n, -0.009 * (1 - d * d) * (1 - d * d));
    }
    const dn = p.distanceTo(NOSE) / 0.024;
    if (dn < 1) p.addScaledVector(n, 0.016 * (1 - dn * dn) * (1 - dn * dn));
    pos.setXYZ(i, p.x, p.y, p.z);
  }
  return finish(g);
}

// ---------------------------------------------------------------------------------------------
// Thorax: rib rings, sternum, clavicles and the spine column (thorax frame)

function capsuleBetween(a: THREE.Vector3, b: THREE.Vector3, r: number, flatten = 1, radial = 10): THREE.BufferGeometry {
  const len = a.distanceTo(b);
  const g = new THREE.CapsuleGeometry(r, Math.max(1e-4, len), 4, radial);
  g.scale(1, 1, flatten);
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), new THREE.Vector3().subVectors(b, a).normalize());
  g.applyQuaternion(q);
  const mid = new THREE.Vector3().addVectors(a, b).multiplyScalar(0.5);
  g.translate(mid.x, mid.y, mid.z);
  return g;
}

function thorax(tube: number, tubeRadial: number, radial: number): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  const zc = -0.006;
  for (let i = 0; i < 7; i++) {
    const y = -0.045 - i * 0.038;
    const rx = 0.084 + 0.052 * Math.sin((Math.PI * (i + 1.5)) / 10);
    const rz = 0.68 * rx + 0.005;
    const pts: THREE.Vector3[] = [];
    const n = 28;
    for (let k = 0; k < n; k++) {
      const th = (k / n) * Math.PI * 2;
      const s = Math.sin(th);
      pts.push(new THREE.Vector3(rx * Math.cos(th), y - 0.046 * (s + 1) * 0.5, zc + rz * s));
    }
    const curve = new THREE.CatmullRomCurve3(pts, true, 'centripetal');
    parts.push(new THREE.TubeGeometry(curve, tube, 0.0062 - i * 0.0002, tubeRadial, true));
  }
  // Sternum (flattened) and clavicles.
  parts.push(capsuleBetween(new THREE.Vector3(0, -0.05, 0.092), new THREE.Vector3(0, -0.205, 0.1), 0.011, 0.5, radial));
  for (const sx of [1, -1]) {
    parts.push(capsuleBetween(new THREE.Vector3(0.022 * sx, -0.03, 0.078), new THREE.Vector3(0.15 * sx, -0.004, 0.004), 0.0072, 1, radial));
  }
  // Spine: 17 rounded vertebral bodies with spinous processes, C7 to L5, gentle S curve.
  const body = new THREE.CylinderGeometry(1, 1, 1, Math.max(8, radial), 1);
  const spinous = new THREE.ConeGeometry(0.42, 1, 6);
  for (let i = 0; i < 17; i++) {
    const u = i / 16;
    const y = 0.015 - 0.465 * u;
    const z = -0.06 - 0.025 * Math.sin(Math.PI * u * 0.9) + 0.045 * smooth(0.6, 1, u);
    const r = 0.0105 + 0.0085 * u;
    const h = 0.017 + 0.009 * u;
    const v = body.clone();
    v.scale(r, h, r * 0.85);
    v.translate(0, y, z);
    parts.push(v);
    const sp = spinous.clone();
    sp.scale(r, r * 1.5, r);
    sp.rotateX(-Math.PI / 2 - 0.5);
    sp.translate(0, y - r * 0.25, z - r * 1.35);
    parts.push(sp);
  }
  body.dispose();
  spinous.dispose();
  for (const g of parts) {
    g.deleteAttribute('uv');
    g.deleteAttribute('normal');
    if (!g.index) g.setIndex([...Array(g.attributes.position.count).keys()]);
  }
  const merged = mergeGeometries(parts);
  for (const g of parts) g.dispose();
  return finish(merged);
}

// ---------------------------------------------------------------------------------------------
// Pelvis basin: a closed lathe shell with low front rim (pubis) and flaring iliac wings

const PELVIS_OUTER: Profile = [[0.05, -0.09], [0.075, -0.07], [0.092, -0.035], [0.098, 0], [0.112, 0.04], [0.135, 0.08], [0.138, 0.1], [0.128, 0.108]];
const PELVIS_INNER: Profile = [[0.118, 0.1], [0.1, 0.06], [0.084, 0.02], [0.08, -0.02], [0.064, -0.055], [0.042, -0.08]];

function pelvis(radial: number): THREE.BufferGeometry {
  const loop = [...PELVIS_OUTER, ...PELVIS_INNER].map(([r, y]) => new THREE.Vector2(r, y));
  const curve = new THREE.SplineCurve([...loop, loop[0].clone()]);
  const pts = curve.getPoints(radial * 3);
  const g = new THREE.LatheGeometry(pts, radial * 2);
  const pos = g.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const front = Math.max(0, v.z / Math.max(1e-6, Math.hypot(v.x, v.z)));
    if (v.y > -0.02) v.y = -0.02 + (v.y + 0.02) * (1 - 0.75 * front * front);
    v.z = v.z * 0.72 - 0.018;
    pos.setXYZ(i, v.x, v.y, v.z);
  }
  return finish(g);
}

// ---------------------------------------------------------------------------------------------

const cache = new Map<ModelQuality, FigureGeometry>();

/** Shared segment geometry for a quality (built on first use, then cached for the page lifetime). */
export function getFigureGeometry(quality: ModelQuality): FigureGeometry {
  let set = cache.get(quality);
  if (set) return set;
  const d = detail(quality);
  set = {
    skull: skull(d.sphere[0], d.sphere[1]),
    neck: finish(lathe(NECK, d.steps / 2, d.radial, (v, t) => {
      const ripple = 1 + 0.12 * Math.cos(t * Math.PI * 12);
      v.x *= ripple;
      v.z *= ripple;
    })),
    thorax: thorax(d.tube, d.tubeRadial, d.radial),
    pelvis: pelvis(d.radial),
    humerus: finish(lathe(HUMERUS, d.steps, d.radial)),
    forearm: forearm(d.steps, Math.max(8, d.radial - 4)),
    hand: finish(lathe(HAND, d.steps / 2, d.radial, (v) => (v.z *= 0.42))),
    femur: finish(lathe(FEMUR, d.steps, d.radial, (v, t) => (v.x *= 1 + 0.25 * smooth(0.85, 0.95, t)))),
    tibia: finish(lathe(TIBIA, d.steps, d.radial, (v, t) => (v.x *= 1 + 0.2 * (1 - smooth(0.05, 0.16, t))))),
    foot: finish(lathe(FOOT, d.steps / 2, d.radial, (v, t) => {
      v.x *= 1.25;
      v.z *= v.z > 0 ? 0.33 : 0.6;
      v.z -= 0.022 * Math.pow(1 - t, 1.5);
    })),
    joint: new THREE.SphereGeometry(1, d.joint[0], d.joint[1]),
  };
  cache.set(quality, set);
  return set;
}

/** Triangle count of one mannequin's body geometry (for budgets and the lab). */
export function figureTriangles(quality: ModelQuality): number {
  const g = getFigureGeometry(quality);
  const tris = (x: THREE.BufferGeometry) => (x.index ? x.index.count : x.attributes.position.count) / 3;
  return tris(g.skull) + tris(g.neck) + tris(g.thorax) + tris(g.pelvis) + 2 * (tris(g.humerus) + tris(g.forearm) + tris(g.hand) + tris(g.femur) + tris(g.tibia) + tris(g.foot)) + 12 * tris(g.joint);
}
