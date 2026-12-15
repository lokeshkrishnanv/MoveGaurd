/**
 * Ligament and tendon bands: a smooth path through bone-attached control points, pushed out of the
 * bone surfaces it wraps (SDF projection at the rest pose), skinned with an elliptical cross-section
 * whose flat side lies on the bone. UV v runs along the fibres (the striation normal map's grain).
 * Idle motion re-poses the band by blending its two bones' motion on the CPU (linear blend skinning).
 */
import * as THREE from 'three';
import { smoothstep } from '../../mesh/sdf';
import type { BoneMatrices, LigamentSpec } from './types';

export interface LigamentBuild {
  key: string;
  material: 'ligament' | 'tendon';
  geometry: THREE.BufferGeometry;
  restPos: Float32Array;
  restNor: Float32Array;
  /** Per-vertex weight of boneB (0 = follows boneA). */
  weight: Float32Array;
  boneA: string;
  boneB: string;
  restInvA: THREE.Matrix4;
  restInvB: THREE.Matrix4;
  /** Token of the last pose applied (skip duplicate skinning when two renders share the build). */
  lastToken: number;
}

export interface LigamentDetail {
  segments: number;
  radial: number;
}

const _p = new THREE.Vector3();
const _l = new THREE.Vector3();
const _g = new THREE.Vector3();
const _inv = new THREE.Matrix4();
const _nm = new THREE.Matrix3();

/** Signed distance + outward normal (rig frame) of the nearest wrap surface at a rig-frame point. */
function nearest(
  spec: LigamentSpec,
  rest: BoneMatrices,
  invs: THREE.Matrix4[],
  p: THREE.Vector3,
  outN: THREE.Vector3,
): number {
  let best = Infinity;
  const wraps = spec.wrap ?? [];
  for (let k = 0; k < wraps.length; k++) {
    const w = wraps[k];
    _l.copy(p).applyMatrix4(invs[k]);
    const d = w.sdf(_l.x, _l.y, _l.z) - (w.margin ?? 0);
    if (d < best) {
      best = d;
      const e = 0.04;
      _g.set(
        w.sdf(_l.x + e, _l.y, _l.z) - w.sdf(_l.x - e, _l.y, _l.z),
        w.sdf(_l.x, _l.y + e, _l.z) - w.sdf(_l.x, _l.y - e, _l.z),
        w.sdf(_l.x, _l.y, _l.z + e) - w.sdf(_l.x, _l.y, _l.z - e),
      );
      // Gradient back to the rig frame: normal matrix of the bone matrix.
      const m = rest.get(w.bone);
      if (m) _g.applyMatrix3(_nm.getNormalMatrix(m));
      outN.copy(_g).normalize();
    }
  }
  return best;
}

function widthAt(spec: LigamentSpec, s: number): number {
  const [w0, w1, w2] = spec.width;
  // Quadratic through (0, w0), (0.5, w1), (1, w2).
  return w0 * (1 - s) * (1 - 2 * s) + 4 * w1 * s * (1 - s) + w2 * s * (2 * s - 1);
}

function thicknessAt(spec: LigamentSpec, s: number): number {
  return spec.thickness * (0.7 + 0.3 * Math.sin(Math.PI * s));
}

/** Build the band at the rest pose. Pure three math (runs in tests). */
export function buildLigament(spec: LigamentSpec, rest: BoneMatrices, detail: LigamentDetail): LigamentBuild {
  const N = Math.max(4, detail.segments);
  const R = Math.max(4, detail.radial);
  const wraps = spec.wrap ?? [];
  const invs = wraps.map((w) => new THREE.Matrix4().copy(rest.get(w.bone) ?? _inv.identity()).invert());

  // 1. Control points in the rig frame, then an evenly spaced smooth path.
  const ctrl = spec.points.map((bp) => new THREE.Vector3(...bp.p).applyMatrix4(rest.get(bp.bone) ?? _inv.identity()));
  const curve = new THREE.CatmullRomCurve3(ctrl, false, 'centripetal');
  const pts = curve.getSpacedPoints(N);
  const s = pts.map((_, i) => i / N);

  // 2. Push interior samples out of the wrapped surfaces, smoothing between passes. Near the
  // attachments the clearance ramps to zero so the fibres sink into the bone.
  const n = new THREE.Vector3();
  if (wraps.length) {
    for (let iter = 0; iter < 6; iter++) {
      for (let i = 1; i < N; i++) {
        const ramp = smoothstep(0, 0.16, s[i]) * smoothstep(1, 0.84, s[i]);
        const clearance = (thicknessAt(spec, s[i]) * 0.5 + 0.03) * ramp;
        const d = nearest(spec, rest, invs, pts[i], n);
        if (d < clearance) pts[i].addScaledVector(n, clearance - d);
      }
      if (iter < 5) {
        const prev = pts.map((p) => p.clone());
        for (let i = 1; i < N; i++) pts[i].copy(prev[i]).multiplyScalar(0.5).addScaledVector(prev[i - 1], 0.25).addScaledVector(prev[i + 1], 0.25);
      }
    }
  }

  // 3. Frames: tangent, outward normal (surface normal near bone, `up` elsewhere), binormal.
  const T: THREE.Vector3[] = [];
  const Nn: THREE.Vector3[] = [];
  const up = new THREE.Vector3(...(spec.up ?? [0, 0, 1]));
  for (let i = 0; i <= N; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(N, i + 1)];
    const t = new THREE.Vector3().subVectors(b, a).normalize();
    T.push(t);
    let o = up.clone();
    if (wraps.length) {
      const d = nearest(spec, rest, invs, pts[i], n);
      const k = 1 - smoothstep(0.2, 1.2, d);
      o = up.clone().lerp(n, k);
    }
    o.addScaledVector(t, -o.dot(t));
    if (o.lengthSq() < 1e-8) o.set(1, 0, 0).addScaledVector(t, -t.x);
    Nn.push(o.normalize());
  }
  // Smooth the normals along the band so it never flips.
  for (let pass = 0; pass < 4; pass++) {
    const prev = Nn.map((v) => v.clone());
    for (let i = 1; i < N; i++) {
      Nn[i].copy(prev[i]).multiplyScalar(2).add(prev[i - 1]).add(prev[i + 1]);
      Nn[i].addScaledVector(T[i], -Nn[i].dot(T[i])).normalize();
    }
  }

  // 4. Vertices: (N + 1) rings of (R + 1) vertices (seam duplicated for UVs) + optional caps.
  const capCount = (spec.capStart ? 1 : 0) + (spec.capEnd ? 1 : 0);
  const ringVerts = (N + 1) * (R + 1);
  const vcount = ringVerts + capCount * (R + 2);
  const pos = new Float32Array(vcount * 3);
  const nor = new Float32Array(vcount * 3);
  const uv = new Float32Array(vcount * 2);
  const weight = new Float32Array(vcount);
  const idx: number[] = [];
  const B = new THREE.Vector3();
  const nn = new THREE.Vector3();
  const tb = new THREE.Vector3();
  let length = 0;
  const [b0, b1] = [0.3, 0.7];
  for (let i = 0; i <= N; i++) {
    if (i > 0) length += pts[i].distanceTo(pts[i - 1]);
    const w = widthAt(spec, s[i]) * 0.5;
    const th = thicknessAt(spec, s[i]) * 0.5;
    const tw = (spec.twist ?? 0) * s[i];
    B.crossVectors(T[i], Nn[i]).normalize();
    nn.copy(Nn[i]);
    if (tw) {
      nn.applyAxisAngle(T[i], tw);
      B.applyAxisAngle(T[i], tw);
    }
    const wt = smoothstep(b0, b1, s[i]);
    for (let j = 0; j <= R; j++) {
      const phi = (j / R) * Math.PI * 2;
      const c = Math.cos(phi), sn = Math.sin(phi);
      const o = (i * (R + 1) + j) * 3;
      pos[o] = pts[i].x + B.x * w * c + nn.x * th * sn;
      pos[o + 1] = pts[i].y + B.y * w * c + nn.y * th * sn;
      pos[o + 2] = pts[i].z + B.z * w * c + nn.z * th * sn;
      tb.copy(B).multiplyScalar(c / w).addScaledVector(nn, sn / th).normalize();
      nor[o] = tb.x;
      nor[o + 1] = tb.y;
      nor[o + 2] = tb.z;
      uv[(i * (R + 1) + j) * 2] = (j / R) * Math.max(1, (Math.PI * (w + th)) / 1.2);
      uv[(i * (R + 1) + j) * 2 + 1] = length / 2.4;
      weight[i * (R + 1) + j] = wt;
    }
  }
  for (let i = 0; i < N; i++) {
    for (let j = 0; j < R; j++) {
      const a = i * (R + 1) + j, b = a + R + 1;
      idx.push(a, b, b + 1, a, b + 1, a + 1);
    }
  }
  // Orientation check: flip the side triangles if they face inward.
  {
    const a = idx[0] * 3, b = idx[1] * 3, c = idx[2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    if (fx * nor[a] + fy * nor[a + 1] + fz * nor[a + 2] < 0) {
      for (let k = 0; k < idx.length; k += 3) {
        const tmp = idx[k + 1];
        idx[k + 1] = idx[k + 2];
        idx[k + 2] = tmp;
      }
    }
  }
  // Caps (flat, facing out along the tangent).
  let cap = ringVerts;
  const addCap = (ring: number, sign: number) => {
    const t = T[ring];
    const centre = cap;
    const ctr = pts[ring];
    pos.set([ctr.x, ctr.y, ctr.z], centre * 3);
    nor.set([t.x * sign, t.y * sign, t.z * sign], centre * 3);
    weight[centre] = smoothstep(b0, b1, s[ring]);
    for (let j = 0; j <= R; j++) {
      const src = (ring * (R + 1) + j) * 3;
      const dst = (centre + 1 + j) * 3;
      pos[dst] = pos[src];
      pos[dst + 1] = pos[src + 1];
      pos[dst + 2] = pos[src + 2];
      nor.set([t.x * sign, t.y * sign, t.z * sign], dst);
      uv.set([0.5 + 0.5 * Math.cos((j / R) * Math.PI * 2), 0.5 + 0.5 * Math.sin((j / R) * Math.PI * 2)], (centre + 1 + j) * 2);
      weight[centre + 1 + j] = weight[centre];
    }
    // Wind so the face normal matches the cap normal.
    const tri: number[] = [];
    for (let j = 0; j < R; j++) tri.push(centre, centre + 1 + j, centre + 2 + j);
    const a = tri[0] * 3, b = tri[1] * 3, c = tri[2] * 3;
    const ux = pos[b] - pos[a], uy = pos[b + 1] - pos[a + 1], uz = pos[b + 2] - pos[a + 2];
    const vx = pos[c] - pos[a], vy = pos[c + 1] - pos[a + 1], vz = pos[c + 2] - pos[a + 2];
    const fx = uy * vz - uz * vy, fy = uz * vx - ux * vz, fz = ux * vy - uy * vx;
    const flip = fx * t.x * sign + fy * t.y * sign + fz * t.z * sign < 0;
    for (let k = 0; k < tri.length; k += 3) idx.push(tri[k], flip ? tri[k + 2] : tri[k + 1], flip ? tri[k + 1] : tri[k + 2]);
    cap += R + 2;
  };
  if (spec.capStart) addCap(0, -1);
  if (spec.capEnd) addCap(N, 1);

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(pos.slice(), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(nor.slice(), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeBoundingSphere();
  geometry.name = `mg:ligament:${spec.key}`;
  return {
    key: spec.key,
    material: spec.material,
    geometry,
    restPos: pos,
    restNor: nor,
    weight,
    boneA: spec.boneA,
    boneB: spec.boneB,
    restInvA: new THREE.Matrix4().copy(rest.get(spec.boneA) ?? _inv.identity()).invert(),
    restInvB: new THREE.Matrix4().copy(rest.get(spec.boneB) ?? _inv.identity()).invert(),
    lastToken: Number.NaN,
  };
}

const _dA = new THREE.Matrix4();
const _dB = new THREE.Matrix4();
const _nA = new THREE.Matrix3();
const _nB = new THREE.Matrix3();
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();

/** Re-pose a band for the current bone matrices (in place). `token` dedupes identical poses. */
export function skinLigament(build: LigamentBuild, bones: BoneMatrices, token: number): void {
  if (build.lastToken === token) return;
  build.lastToken = token;
  const mA = bones.get(build.boneA), mB = bones.get(build.boneB);
  if (!mA || !mB) return;
  _dA.multiplyMatrices(mA, build.restInvA);
  _dB.multiplyMatrices(mB, build.restInvB);
  _nA.getNormalMatrix(_dA);
  _nB.getNormalMatrix(_dB);
  const P = build.geometry.attributes.position as THREE.BufferAttribute;
  const Nr = build.geometry.attributes.normal as THREE.BufferAttribute;
  const pa = P.array as Float32Array, na = Nr.array as Float32Array;
  const rp = build.restPos, rn = build.restNor, w = build.weight;
  for (let v = 0; v < w.length; v++) {
    const o = v * 3, t = w[v];
    _va.set(rp[o], rp[o + 1], rp[o + 2]).applyMatrix4(_dA);
    _vb.set(rp[o], rp[o + 1], rp[o + 2]).applyMatrix4(_dB);
    pa[o] = _va.x + (_vb.x - _va.x) * t;
    pa[o + 1] = _va.y + (_vb.y - _va.y) * t;
    pa[o + 2] = _va.z + (_vb.z - _va.z) * t;
    _va.set(rn[o], rn[o + 1], rn[o + 2]).applyMatrix3(_nA);
    _vb.set(rn[o], rn[o + 1], rn[o + 2]).applyMatrix3(_nB);
    _p.copy(_va).lerp(_vb, t).normalize();
    na[o] = _p.x;
    na[o + 1] = _p.y;
    na[o + 2] = _p.z;
  }
  P.needsUpdate = true;
  Nr.needsUpdate = true;
}
