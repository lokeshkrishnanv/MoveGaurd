import * as THREE from 'three';

/**
 * Procedural textures generated at runtime (no network assets). Data textures need no 2D canvas, so
 * they also work in tests. Cached at module level: shared by every material, never disposed.
 */

function hash1(n: number): number {
  const s = Math.sin(n * 127.1 + 311.7) * 43758.5453123;
  return s - Math.floor(s);
}

/** Periodic 1D value noise with integer period `period` (tiles seamlessly). */
function periodicNoise(x: number, period: number, seed: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const a = hash1(((i % period) + period) % period + seed * 101);
  const b = hash1((((i + 1) % period) + period) % period + seed * 101);
  const u = f * f * (3 - 2 * f);
  return a + (b - a) * u;
}

let striationNormal: THREE.DataTexture | null = null;

/**
 * Tangent-space normal map of collagen fibres running along v (texture y), with a fine crimp
 * (the wavy banding visible on real tendons and ligaments). 256 x 256, repeat-wrapped.
 */
export function getStriationNormalMap(): THREE.DataTexture {
  if (striationNormal) return striationNormal;
  const W = 256;
  const H = 256;
  const height = new Float32Array(W * H);
  for (let y = 0; y < H; y++) {
    const v = y / H;
    for (let x = 0; x < W; x++) {
      const u = x / W;
      // Gentle lateral waviness (crimp), periodic in v.
      const crimp = 0.006 * Math.sin(2 * Math.PI * (v * 9 + periodicNoise(u * 16, 16, 3) * 2));
      const uu = (u + crimp) * W;
      // Fibre bundles: two octaves of periodic noise across u, tiny variation along v.
      const fib = 0.62 * periodicNoise(uu / 4, W / 4, 1) + 0.38 * periodicNoise(uu / 1.7, Math.round(W / 1.7), 2);
      const along = 0.08 * periodicNoise(v * 24 + u * 7, 24, 5);
      height[x + y * W] = fib + along;
    }
  }
  const data = new Uint8Array(W * H * 4);
  const strength = 2.2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const hl = height[((x - 1 + W) % W) + y * W];
      const hr = height[((x + 1) % W) + y * W];
      const hd = height[x + ((y - 1 + H) % H) * W];
      const hu = height[x + ((y + 1) % H) * W];
      let nx = (hl - hr) * strength;
      let ny = (hd - hu) * strength;
      let nz = 1;
      const len = Math.hypot(nx, ny, nz);
      nx /= len;
      ny /= len;
      nz /= len;
      const o = (x + y * W) * 4;
      data[o] = Math.round((nx * 0.5 + 0.5) * 255);
      data[o + 1] = Math.round((ny * 0.5 + 0.5) * 255);
      data[o + 2] = Math.round((nz * 0.5 + 0.5) * 255);
      data[o + 3] = 255;
    }
  }
  const tex = new THREE.DataTexture(data, W, H, THREE.RGBAFormat, THREE.UnsignedByteType);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.colorSpace = THREE.NoColorSpace;
  tex.needsUpdate = true;
  striationNormal = tex;
  return tex;
}
