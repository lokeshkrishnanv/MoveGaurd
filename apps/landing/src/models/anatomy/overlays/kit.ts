import * as THREE from 'three';
import type { ModelMaterialSet } from '../../materials/ModelMaterialSet';
import { ArcTubeGeometry, SectorGeometry, UNIT_CONE, UNIT_CYLINDER, UNIT_SPHERE, placeSegment } from './primitives';

export type OverlayColor = 'accent' | 'secondary' | 'faint';
export type OverlayFill = 'accentFill' | 'secondaryFill';

/**
 * Imperative builder for analysis overlays: meshes are created once (shared unit geometry, the
 * material set's overlay materials) and positioned every frame by the overlay component.
 */
export class OverlayKit {
  readonly group = new THREE.Group();
  private readonly owned: THREE.BufferGeometry[] = [];
  private readonly set: ModelMaterialSet;

  constructor(set: ModelMaterialSet) {
    this.set = set;
  }

  private add(geometry: THREE.BufferGeometry, material: THREE.Material, order: number): THREE.Mesh {
    const m = new THREE.Mesh(geometry, material);
    m.renderOrder = order;
    m.frustumCulled = false;
    this.group.add(m);
    return m;
  }

  segment(color: OverlayColor): THREE.Mesh {
    return this.add(UNIT_CYLINDER, this.set.overlays[color], 4);
  }

  dashes(color: OverlayColor, count: number): THREE.Mesh[] {
    return Array.from({ length: count }, () => this.segment(color));
  }

  dot(color: OverlayColor): THREE.Mesh {
    return this.add(UNIT_SPHERE, this.set.overlays[color], 4);
  }

  cone(color: OverlayColor): THREE.Mesh {
    return this.add(UNIT_CONE, this.set.overlays[color], 4);
  }

  arc(color: OverlayColor, segments = 48): { mesh: THREE.Mesh; geo: ArcTubeGeometry } {
    const geo = new ArcTubeGeometry(segments, 6);
    this.owned.push(geo);
    return { mesh: this.add(geo, this.set.overlays[color], 4), geo };
  }

  sector(fill: OverlayFill, segments = 40): { mesh: THREE.Mesh; geo: SectorGeometry } {
    const geo = new SectorGeometry(segments);
    this.owned.push(geo);
    return { mesh: this.add(geo, this.set.overlays[fill], 3), geo };
  }

  /** A mesh with its own geometry (disposed with the kit) and an overlay material. */
  custom(geometry: THREE.BufferGeometry, material: THREE.Material, order = 3): THREE.Mesh {
    this.owned.push(geometry);
    return this.add(geometry, material, order);
  }

  dispose(): void {
    for (const g of this.owned) g.dispose();
    this.owned.length = 0;
  }
}

const _a = new THREE.Vector3();
const _b = new THREE.Vector3();

/** Dashed line from a to b over `meshes` (duty = drawn share of each period). */
export function placeDashes(meshes: THREE.Mesh[], a: THREE.Vector3, b: THREE.Vector3, radius: number, duty = 0.55): void {
  const n = meshes.length;
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + duty) / n;
    _a.lerpVectors(a, b, t0);
    _b.lerpVectors(a, b, t1);
    placeSegment(meshes[i], _a, _b, radius);
  }
}

/** Place a sphere dot. */
export function placeDot(mesh: THREE.Mesh, p: THREE.Vector3, radius: number): void {
  mesh.position.copy(p);
  mesh.scale.setScalar(radius);
}

const _dir = new THREE.Vector3();
const _side = new THREE.Vector3();
const _tip = new THREE.Vector3();

/** Chevron (two short strokes) at `tip`, pointing along `dir`, opening in the plane with `side`. */
export function placeChevron(
  left: THREE.Mesh,
  right: THREE.Mesh,
  tip: THREE.Vector3,
  dir: THREE.Vector3,
  side: THREE.Vector3,
  size: number,
  radius: number,
): void {
  _dir.copy(dir).normalize();
  _side.copy(side).addScaledVector(_dir, -side.dot(_dir)).normalize();
  _tip.copy(tip);
  _a.copy(tip).addScaledVector(_dir, -size * 0.8).addScaledVector(_side, size * 0.6);
  placeSegment(left, _a, _tip, radius);
  _b.copy(tip).addScaledVector(_dir, -size * 0.8).addScaledVector(_side, -size * 0.6);
  placeSegment(right, _b, _tip, radius);
}
