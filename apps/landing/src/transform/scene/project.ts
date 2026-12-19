/**
 * Label projection helpers: 3D anchor -> canvas CSS pixels, and placement of a DOM label with a thin
 * elbow connector. Pure functions (no DOM access) so they can be unit-tested.
 */
import { Matrix4, PerspectiveCamera, Vector3, type Camera } from 'three';
import type { Vec3 } from './math';

export interface Projected {
  x: number;
  y: number;
  /** NDC depth (-1 near .. 1 far). */
  depth: number;
  /** In front of the camera and inside the depth range. */
  visible: boolean;
}

const _v = new Vector3();
const _vp = new Matrix4();

/** View-projection matrix of a camera (call camera.updateMatrixWorld() first if it moved this frame). */
export function viewProjection(camera: Camera, out: Matrix4 = _vp): Matrix4 {
  return out.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
}

const _cam = new PerspectiveCamera();

/** View-projection of a scene camera state (position, target, fov) for a canvas aspect, as the canvas sets it. */
export function cameraViewProjection(camera: { pos: Vec3; target: Vec3; fov: number }, aspect: number, out: Matrix4 = new Matrix4()): Matrix4 {
  _cam.fov = camera.fov;
  _cam.aspect = aspect;
  _cam.near = 0.1;
  _cam.far = 60;
  _cam.updateProjectionMatrix();
  _cam.position.set(camera.pos[0], camera.pos[1], camera.pos[2]);
  _cam.lookAt(camera.target[0], camera.target[1], camera.target[2]);
  _cam.updateMatrixWorld();
  return viewProjection(_cam, out);
}

/** Projects a world point with a view-projection matrix into CSS pixels of a width x height canvas. */
export function projectToCanvas(world: Vec3, viewProj: Matrix4, width: number, height: number): Projected {
  _v.set(world[0], world[1], world[2]);
  const e = viewProj.elements;
  const x = _v.x;
  const y = _v.y;
  const z = _v.z;
  const w = e[3]! * x + e[7]! * y + e[11]! * z + e[15]!;
  if (!(w > 1e-6)) return { x: 0, y: 0, depth: 1, visible: false };
  const nx = (e[0]! * x + e[4]! * y + e[8]! * z + e[12]!) / w;
  const ny = (e[1]! * x + e[5]! * y + e[9]! * z + e[13]!) / w;
  const nz = (e[2]! * x + e[6]! * y + e[10]! * z + e[14]!) / w;
  return { x: ((nx + 1) / 2) * width, y: ((1 - ny) / 2) * height, depth: nz, visible: nz >= -1 && nz <= 1 };
}

export type LabelSide = 'left' | 'right';

export interface LabelPlacement {
  /** Attach point of the label box (its vertical centre, on the side facing the connector). */
  x: number;
  y: number;
  side: LabelSide;
  /** Connector polyline: anchor -> elbow -> attach point. */
  path: readonly [number, number, number, number, number, number];
}

export interface PlaceLabelInput {
  anchor: { x: number; y: number };
  /** Offset from the anchor to the attach point, in CSS px. Its sign of dx picks the preferred side. */
  offset: { dx: number; dy: number };
  /** Measured label box size. */
  box: { w: number; h: number };
  bounds: { width: number; height: number };
  margin?: number;
  /** Length of the horizontal run before the label (default 16 px). */
  run?: number;
  /**
   * Fixed side (see chooseSide): the label never flips, it slides along the canvas edge instead, so it
   * cannot jump between neighbouring scroll positions. Without it the side is chosen for this frame.
   */
  side?: LabelSide;
}

/**
 * The offset's side unless the box does not fit there and does fit on the other side. Decide it once per
 * canvas size where the label matters most (placeLabel's `side`), not every frame.
 */
export function chooseSide(anchor: { x: number }, offset: { dx: number }, box: { w: number }, bounds: { width: number }, margin = 8): LabelSide {
  const dx = Math.abs(offset.dx);
  const fitsRight = anchor.x + dx + box.w <= bounds.width - margin;
  const fitsLeft = anchor.x - dx - box.w >= margin;
  if (offset.dx < 0) return !fitsLeft && fitsRight ? 'right' : 'left';
  return !fitsRight && fitsLeft ? 'left' : 'right';
}

/** Places a label beside its anchor and keeps the whole box inside the canvas. */
export function placeLabel({ anchor, offset, box, bounds, margin = 8, run = 16, side: fixed }: PlaceLabelInput): LabelPlacement {
  const side = fixed ?? chooseSide(anchor, offset, box, bounds, margin);
  const dx = Math.abs(offset.dx);
  const x =
    side === 'right'
      ? clampRange(anchor.x + dx, margin, bounds.width - margin - box.w)
      : clampRange(anchor.x - dx, margin + box.w, bounds.width - margin);
  const y = clampRange(anchor.y + offset.dy, margin + box.h / 2, bounds.height - margin - box.h / 2);
  return withConnector(anchor, x, y, side, run);
}

function withConnector(anchor: { x: number; y: number }, x: number, y: number, side: LabelSide, run: number): LabelPlacement {
  const elbowX = side === 'right' ? x - run : x + run;
  return { x, y, side, path: [anchor.x, anchor.y, elbowX, y, x, y] };
}

function clampRange(v: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2;
  return v < lo ? lo : v > hi ? hi : v;
}

export interface LabelItem {
  place: LabelPlacement;
  anchor: { x: number; y: number };
  box: { w: number; h: number };
  /** 0..1, how firmly the label claims its space (its visibility): fading labels give way smoothly. */
  weight: number;
}

/** Horizontal distance (px) over which two boxes start to keep apart before they would touch. */
const NEAR_PX = 12;

/**
 * Pushes labels apart vertically so no two visible boxes overlap, keeps them inside the canvas and
 * rebuilds each connector (anchor, elbow at the new height, attach point). `items` must come in a fixed
 * top-to-bottom order (decided once per canvas size, not per frame). Every step is a max or min of
 * continuous terms, and each pair's spacing grows smoothly with its weight and horizontal proximity, so
 * the labels glide as the scene moves instead of jumping. Pure and deterministic.
 */
export function resolveLabelCollisions(
  items: readonly LabelItem[],
  bounds: { width: number; height: number },
  { gap = 6, margin = 8, run = 16 }: { gap?: number; margin?: number; run?: number } = {},
): LabelPlacement[] {
  const n = items.length;
  const span = items.map(({ place, box }): readonly [number, number] => (place.side === 'right' ? [place.x, place.x + box.w] : [place.x - box.w, place.x]));
  const sep = (i: number, j: number) => {
    const a = items[i]!;
    const b = items[j]!;
    const overlapX = Math.min(span[i]![1], span[j]![1]) - Math.max(span[i]![0], span[j]![0]);
    const near = clampRange((overlapX + NEAR_PX) / NEAR_PX, 0, 1);
    const w = Math.min(a.weight, b.weight) * near;
    return w > 0 ? ((a.box.h + b.box.h) / 2 + gap) * w : 0;
  };
  const y = items.map((it) => it.place.y);
  // Downward: each label sits below every earlier one it would touch.
  for (let i = 1; i < n; i++) for (let j = 0; j < i; j++) y[i] = Math.max(y[i]!, y[j]! + sep(j, i));
  // Upward from the bottom edge: keep the stack inside the canvas.
  for (let i = n - 1; i >= 0; i--) {
    y[i] = Math.min(y[i]!, bounds.height - margin - items[i]!.box.h / 2);
    for (let j = i + 1; j < n; j++) y[i] = Math.min(y[i]!, y[j]! - sep(i, j));
  }
  // Top edge last (only an over-full column can still touch then).
  return items.map((it, i) => withConnector(it.anchor, it.place.x, Math.max(y[i]!, margin + it.box.h / 2), it.place.side, run));
}

/** SVG path data for a connector polyline. */
export function connectorPath(path: LabelPlacement['path']): string {
  const r = (n: number) => Math.round(n * 10) / 10;
  return `M${r(path[0])} ${r(path[1])}L${r(path[2])} ${r(path[3])}L${r(path[4])} ${r(path[5])}`;
}
