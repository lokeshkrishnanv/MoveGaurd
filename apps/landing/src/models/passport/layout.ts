import * as THREE from 'three';
import { EYELET, HANGER_DROP } from '../anatomy/rig/rig';

/**
 * Risk Passport booklet dimensions and placement (world units, pure). Portrait booklet with the spine
 * on the left (-x); the front cover is hinged at the spine and stands slightly open toward the viewer.
 * A steel clip on the top edge of the back half carries the hanger rod.
 */
export const PASSPORT = {
  width: 1.0,
  height: 1.44,
  coverThickness: 0.018,
  blockThickness: 0.075,
  /** Page block inset from the cover edges. */
  inset: 0.014,
  /** Front cover opening (radians about the spine). */
  open: 0.6,
  clip: { width: 0.13, height: 0.075, overlap: 0.042 },
} as const;

/** y of the rod end (top of the clip). */
export const PASSPORT_ATTACH_Y = -(2 * EYELET.radius + HANGER_DROP);
/** y of the booklet's top edge. */
export const PASSPORT_TOP_Y = PASSPORT_ATTACH_Y - (PASSPORT.clip.height - PASSPORT.clip.overlap);
export const PASSPORT_CENTRE_Y = PASSPORT_TOP_Y - PASSPORT.height / 2;

/** Hinge line of the front cover (x, z) and the cover's z at rest (closed). */
export const HINGE = { x: -PASSPORT.width / 2, z: PASSPORT.blockThickness / 2 + PASSPORT.coverThickness / 2 };

/** Assessment tiles of the analysis look (rising timeline): centre offsets from the booklet centre. */
export function tileCentres(): THREE.Vector3[] {
  // Kept right of the open cover's shadow line at the default yaw (so the cover never hides a tile).
  return [0, 1, 2, 3].map((i) => new THREE.Vector3(0.3 + 0.04 * i, -0.42 + 0.2 * i, PASSPORT.blockThickness / 2 + 0.05 + 0.03 * i));
}
export const TILE = { width: 0.26, height: 0.13, depth: 0.014 } as const;

/** Corner points of the booklet (closed block + open cover) and tiles, for measurements. */
export function passportHullPoints(withTiles: boolean): THREE.Vector3[] {
  const { width: W, height: H, coverThickness: CT, blockThickness: BT } = PASSPORT;
  const pts: THREE.Vector3[] = [];
  const ys = [PASSPORT_CENTRE_Y - H / 2, PASSPORT_CENTRE_Y + H / 2];
  for (const y of ys) {
    for (const x of [-W / 2, W / 2]) for (const z of [-BT / 2 - CT, BT / 2]) pts.push(new THREE.Vector3(x, y, z));
    // Open cover: from the hinge, rotated by `open` toward +z.
    const c = Math.cos(PASSPORT.open), s = Math.sin(PASSPORT.open);
    for (const u of [0, W]) for (const t of [-CT / 2, CT / 2]) pts.push(new THREE.Vector3(HINGE.x + u * c - t * s, y, HINGE.z + u * s + t * c));
  }
  if (withTiles) {
    for (const c of tileCentres()) {
      for (const dx of [-TILE.width / 2, TILE.width / 2]) for (const dy of [-TILE.height / 2, TILE.height / 2]) pts.push(new THREE.Vector3(c.x + dx, PASSPORT_CENTRE_Y + c.y + dy, c.z));
    }
  }
  return pts;
}
