/**
 * Label projection helpers: 3D anchor -> canvas CSS pixels, and placement of a DOM label with a thin
 * elbow connector. Pure functions (no DOM access) so they can be unit-tested.
 */
import { Matrix4, Vector3, type Camera } from 'three';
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
  /** Offset from the anchor to the attach point, in CSS px. Its sign of dx picks the side. */
  offset: { dx: number; dy: number };
  /** Measured label box size. */
  box: { w: number; h: number };
  bounds: { width: number; height: number };
  margin?: number;
  /** Length of the horizontal run before the label (default 16 px). */
  run?: number;
}

/**
 * Places a label beside its anchor and keeps the whole box inside the canvas. When there is not enough
 * room on the preferred side, the label flips to the other side.
 */
export function placeLabel({ anchor, offset, box, bounds, margin = 8, run = 16 }: PlaceLabelInput): LabelPlacement {
  let side: LabelSide = offset.dx < 0 ? 'left' : 'right';
  let x = anchor.x + offset.dx;
  const roomRight = bounds.width - margin - box.w;
  if (side === 'right' && x > roomRight && anchor.x - Math.abs(offset.dx) - box.w >= margin) {
    side = 'left';
    x = anchor.x - Math.abs(offset.dx);
  } else if (side === 'left' && x - box.w < margin && anchor.x + Math.abs(offset.dx) + box.w <= bounds.width - margin) {
    side = 'right';
    x = anchor.x + Math.abs(offset.dx);
  }
  x = side === 'right' ? clampRange(x, margin, roomRight) : clampRange(x, margin + box.w, bounds.width - margin);
  const y = clampRange(anchor.y + offset.dy, margin + box.h / 2, bounds.height - margin - box.h / 2);
  const elbowX = side === 'right' ? x - run : x + run;
  return { x, y, side, path: [anchor.x, anchor.y, elbowX, y, x, y] };
}

function clampRange(v: number, lo: number, hi: number): number {
  if (hi < lo) return (lo + hi) / 2;
  return v < lo ? lo : v > hi ? hi : v;
}

/** SVG path data for a connector polyline. */
export function connectorPath(path: LabelPlacement['path']): string {
  const r = (n: number) => Math.round(n * 10) / 10;
  return `M${r(path[0])} ${r(path[1])}L${r(path[2])} ${r(path[3])}L${r(path[4])} ${r(path[5])}`;
}
