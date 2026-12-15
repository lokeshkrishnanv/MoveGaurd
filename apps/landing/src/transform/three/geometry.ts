/**
 * Procedural geometry for the smartphone and its components. Built once per quality level and cached at
 * module level (shared by every canvas, never disposed by components: the GPU copies are released with
 * the WebGL context when a canvas unmounts).
 */
import { BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, IcosahedronGeometry, LatheGeometry, Path, Shape, ShapeGeometry, TorusGeometry, Vector2 } from 'three';

export type Quality = 'high' | 'low';

function roundedRectPath<T extends Path>(target: T, w: number, h: number, r: number): T {
  const x = -w / 2;
  const y = -h / 2;
  const rr = Math.max(0.0001, Math.min(r, w / 2, h / 2));
  target.moveTo(x + rr, y);
  target.lineTo(x + w - rr, y);
  target.quadraticCurveTo(x + w, y, x + w, y + rr);
  target.lineTo(x + w, y + h - rr);
  target.quadraticCurveTo(x + w, y + h, x + w - rr, y + h);
  target.lineTo(x + rr, y + h);
  target.quadraticCurveTo(x, y + h, x, y + h - rr);
  target.lineTo(x, y + rr);
  target.quadraticCurveTo(x, y, x + rr, y);
  return target;
}

const cache = new Map<string, BufferGeometry>();
function cached<T extends BufferGeometry>(key: string, make: () => T): T {
  const hit = cache.get(key);
  if (hit) return hit as T;
  const g = make();
  cache.set(key, g);
  return g;
}

/** Rounded slab centred on the origin (total size w x h x depth), with chamfered edges. */
export function slab(w: number, h: number, r: number, depth: number, bevel: number, q: Quality): ExtrudeGeometry {
  return cached(`slab:${w}:${h}:${r}:${depth}:${bevel}:${q}`, () => {
    const b = Math.min(bevel, depth / 3);
    const shape = roundedRectPath(new Shape(), w - 2 * b, h - 2 * b, Math.max(0.001, r - b));
    const g = new ExtrudeGeometry(shape, {
      depth: depth - 2 * b,
      bevelEnabled: b > 0,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: q === 'high' ? 2 : 1,
      curveSegments: q === 'high' ? 10 : 5,
    });
    g.translate(0, 0, -(depth - 2 * b) / 2);
    g.computeVertexNormals();
    return g;
  });
}

/** Rounded-rectangle ring (the phone's outer frame), centred on the origin. */
export function ring(w: number, h: number, r: number, wall: number, depth: number, bevel: number, q: Quality): ExtrudeGeometry {
  return cached(`ring:${w}:${h}:${r}:${wall}:${depth}:${bevel}:${q}`, () => {
    const b = bevel;
    const shape = roundedRectPath(new Shape(), w - 2 * b, h - 2 * b, r - b);
    shape.holes.push(roundedRectPath(new Path(), w - 2 * wall, h - 2 * wall, Math.max(0.005, r - wall)));
    const g = new ExtrudeGeometry(shape, {
      depth: depth - 2 * b,
      bevelEnabled: true,
      bevelThickness: b,
      bevelSize: b,
      bevelSegments: q === 'high' ? 2 : 1,
      curveSegments: q === 'high' ? 14 : 6,
    });
    g.translate(0, 0, -(depth - 2 * b) / 2);
    g.computeVertexNormals();
    return g;
  });
}

/** Flat rounded rectangle in the XY plane with UVs normalised to 0..1 (for textured faces). */
export function roundedPlane(w: number, h: number, r: number, q: Quality): ShapeGeometry {
  return cached(`plane:${w}:${h}:${r}:${q}`, () => {
    const g = new ShapeGeometry(roundedRectPath(new Shape(), w, h, r), q === 'high' ? 10 : 5);
    const pos = g.attributes.position!;
    const uv = g.attributes.uv!;
    for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / w + 0.5, pos.getY(i) / h + 0.5);
    uv.needsUpdate = true;
    return g;
  });
}

/** Biconvex lens element with its optical axis along z. */
export function lensElement(radius: number, centre: number, edge: number, q: Quality): LatheGeometry {
  return cached(`lens:${radius}:${centre}:${edge}:${q}`, () => {
    const steps = q === 'high' ? 10 : 6;
    const pts: Vector2[] = [];
    for (let i = 0; i <= steps; i++) {
      const t = i / steps;
      pts.push(new Vector2(radius * t, edge / 2 + (centre - edge) / 2 * (1 - t * t)));
    }
    for (let i = steps; i >= 0; i--) {
      const t = i / steps;
      pts.push(new Vector2(radius * t, -(edge / 2 + (centre - edge) / 2 * (1 - t * t))));
    }
    const g = new LatheGeometry(pts, q === 'high' ? 40 : 20);
    g.rotateX(Math.PI / 2);
    return g;
  });
}

/** Cylinder along z (open or closed). */
export function zCylinder(rTop: number, rBottom: number, length: number, open: boolean, q: Quality): CylinderGeometry {
  return cached(`cyl:${rTop}:${rBottom}:${length}:${open}:${q}`, () => {
    const g = new CylinderGeometry(rTop, rBottom, length, q === 'high' ? 40 : 18, 1, open);
    g.rotateX(Math.PI / 2);
    return g;
  });
}

/** Thin torus in the XY plane (lens rims). */
export function rim(radius: number, tube: number, q: Quality): TorusGeometry {
  return cached(`rim:${radius}:${tube}:${q}`, () => new TorusGeometry(radius, tube, q === 'high' ? 8 : 5, q === 'high' ? 40 : 20));
}

/** Low-poly sphere for the pose points. */
export function pointSphere(q: Quality): IcosahedronGeometry {
  return cached(`sphere:${q}`, () => new IcosahedronGeometry(1, q === 'high' ? 2 : 1));
}

/** Plain box (buttons, connectors, small components). */
export function box(w: number, h: number, d: number): BoxGeometry {
  return cached(`box:${w}:${h}:${d}`, () => new BoxGeometry(w, h, d));
}
