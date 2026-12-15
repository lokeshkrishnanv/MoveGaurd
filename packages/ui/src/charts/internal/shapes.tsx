/** SVG marker shapes. Sizes are optically balanced so a triangle reads as large as a circle of radius r. */
import type { SVGProps } from 'react';
import type { GlyphShape } from './risk';

type ShapeAttrs = Omit<SVGProps<SVGElement>, 'ref' | 'points' | 'cx' | 'cy' | 'r'>;

export interface SvgShapeProps extends ShapeAttrs {
  shape: GlyphShape;
  cx: number;
  cy: number;
  /** nominal radius in user units */
  r: number;
}

/** Polygon points for the non-circular shapes, centred on (cx, cy). */
export function shapePoints(shape: 'triangle' | 'diamond' | 'square', cx: number, cy: number, r: number): string {
  if (shape === 'triangle') {
    const R = r * 1.28;
    const y = cy + r * 0.14;
    return pts([
      [cx, y - R],
      [cx + R * 0.866, y + R * 0.5],
      [cx - R * 0.866, y + R * 0.5],
    ]);
  }
  if (shape === 'diamond') {
    const d = r * 1.24;
    return pts([
      [cx, cy - d],
      [cx + d, cy],
      [cx, cy + d],
      [cx - d, cy],
    ]);
  }
  const a = r * 0.9;
  return pts([
    [cx - a, cy - a],
    [cx + a, cy - a],
    [cx + a, cy + a],
    [cx - a, cy + a],
  ]);
}

function pts(list: [number, number][]): string {
  return list.map(([x, y]) => `${round(x)},${round(y)}`).join(' ');
}

function round(v: number): number {
  return Math.round(v * 100) / 100;
}

/** One marker shape. Carries `data-shape` so tests and print styles can identify it. */
export function SvgShape({ shape, cx, cy, r, ...rest }: SvgShapeProps) {
  const attrs = rest as SVGProps<SVGCircleElement & SVGPolygonElement>;
  if (shape === 'circle' || shape === 'ring') {
    return <circle cx={round(cx)} cy={round(cy)} r={round(r)} data-shape={shape} {...attrs} />;
  }
  return <polygon points={shapePoints(shape, cx, cy, r)} data-shape={shape} {...attrs} />;
}
