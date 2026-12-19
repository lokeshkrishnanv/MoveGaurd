import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { chooseSide, connectorPath, placeLabel, projectToCanvas, resolveLabelCollisions, viewProjection, type LabelItem, type LabelPlacement, type LabelSide } from './project';

function camera(aspect = 1.5) {
  const cam = new PerspectiveCamera(30, aspect, 0.1, 50);
  cam.position.set(0, 0, 6);
  cam.lookAt(0, 0, 0);
  cam.updateMatrixWorld();
  cam.updateProjectionMatrix();
  return cam;
}

describe('projectToCanvas', () => {
  const W = 900;
  const H = 600;
  const cam = camera(W / H);
  const vp = viewProjection(cam);

  it('projects the look-at point to the canvas centre', () => {
    const r = projectToCanvas([0, 0, 0], vp, W, H);
    expect(r.visible).toBe(true);
    expect(r.x).toBeCloseTo(W / 2, 6);
    expect(r.y).toBeCloseTo(H / 2, 6);
  });

  it('uses screen axes: +x right, +y up becomes smaller CSS y', () => {
    expect(projectToCanvas([1, 0, 0], vp, W, H).x).toBeGreaterThan(W / 2);
    expect(projectToCanvas([0, 1, 0], vp, W, H).y).toBeLessThan(H / 2);
  });

  it('matches three.js Vector3.project', () => {
    for (const p of [[0.4, -0.7, 0.3], [-1.2, 0.5, -1], [2, 1.1, 0.8]] as const) {
      const ndc = new Vector3(...p).project(cam);
      const r = projectToCanvas(p, vp, W, H);
      expect(r.x).toBeCloseTo(((ndc.x + 1) / 2) * W, 4);
      expect(r.y).toBeCloseTo(((1 - ndc.y) / 2) * H, 4);
    }
  });

  it('flags points behind the camera as not visible', () => {
    expect(projectToCanvas([0, 0, 9], vp, W, H).visible).toBe(false);
    expect(projectToCanvas([0, 0, 6], vp, W, H).visible).toBe(false);
  });
});

describe('placeLabel', () => {
  const bounds = { width: 800, height: 600 };
  const box = { w: 140, h: 40 };

  it('places the label at the offset and ends the connector at the attach point', () => {
    const r = placeLabel({ anchor: { x: 300, y: 300 }, offset: { dx: 80, dy: -60 }, box, bounds });
    expect(r.side).toBe('right');
    expect(r.x).toBe(380);
    expect(r.y).toBe(240);
    expect(r.path.slice(0, 2)).toEqual([300, 300]);
    expect(r.path.slice(4)).toEqual([380, 240]);
    expect(r.path[2]).toBe(380 - 16);
    expect(connectorPath(r.path)).toBe('M300 300L364 240L380 240');
  });

  it('flips to the other side when the box would leave the canvas', () => {
    const r = placeLabel({ anchor: { x: 760, y: 300 }, offset: { dx: 60, dy: 0 }, box, bounds });
    expect(r.side).toBe('left');
    expect(r.x - box.w).toBeGreaterThanOrEqual(8);
    const l = placeLabel({ anchor: { x: 40, y: 300 }, offset: { dx: -60, dy: 0 }, box, bounds });
    expect(l.side).toBe('right');
    expect(l.x + box.w).toBeLessThanOrEqual(bounds.width - 8);
  });

  it('keeps the whole box inside the canvas vertically', () => {
    const top = placeLabel({ anchor: { x: 300, y: 10 }, offset: { dx: 40, dy: -100 }, box, bounds });
    expect(top.y - box.h / 2).toBeGreaterThanOrEqual(8);
    const bottom = placeLabel({ anchor: { x: 300, y: 590 }, offset: { dx: 40, dy: 100 }, box, bounds });
    expect(bottom.y + box.h / 2).toBeLessThanOrEqual(bounds.height - 8);
  });
});

describe('placeLabel with a fixed side', () => {
  const bounds = { width: 800, height: 600 };
  const box = { w: 140, h: 40 };

  it('chooses the offset side unless only the other side fits', () => {
    expect(chooseSide({ x: 300 }, { dx: 60 }, box, bounds)).toBe('right');
    expect(chooseSide({ x: 760 }, { dx: 60 }, box, bounds)).toBe('left');
    expect(chooseSide({ x: 40 }, { dx: -60 }, box, bounds)).toBe('right');
    expect(chooseSide({ x: 300 }, { dx: -60 }, box, bounds)).toBe('left');
  });

  it('never flips: near the edge it slides along it, continuously', () => {
    let last: LabelPlacement | null = null;
    for (let x = 500; x <= 800; x += 2) {
      const r = placeLabel({ anchor: { x, y: 300 }, offset: { dx: 60, dy: 0 }, box, bounds, side: 'right' });
      expect(r.side).toBe('right');
      expect(r.x + box.w).toBeLessThanOrEqual(bounds.width - 8);
      if (last) expect(Math.abs(r.x - last.x)).toBeLessThanOrEqual(2);
      last = r;
    }
  });
});

describe('resolveLabelCollisions', () => {
  const bounds = { width: 800, height: 600 };
  const item = (ax: number, ay: number, side: LabelSide, weight = 1, w = 140, h = 40): LabelItem => {
    const anchor = { x: ax, y: ay };
    const box = { w, h };
    return { anchor, box, weight, place: placeLabel({ anchor, offset: { dx: side === 'right' ? 40 : -40, dy: 0 }, box, bounds, side }) };
  };
  const rect = (p: LabelPlacement, it: LabelItem) => {
    const x0 = p.side === 'right' ? p.x : p.x - it.box.w;
    return { x0, x1: x0 + it.box.w, y0: p.y - it.box.h / 2, y1: p.y + it.box.h / 2 };
  };
  const overlaps = (out: LabelPlacement[], items: LabelItem[]) => {
    const found: string[] = [];
    for (let i = 0; i < out.length; i++)
      for (let j = i + 1; j < out.length; j++) {
        const a = rect(out[i]!, items[i]!);
        const b = rect(out[j]!, items[j]!);
        if (Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) > 0.01 && Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) > 0.01) found.push(`${i}/${j}`);
      }
    return found;
  };

  it('leaves no two visible boxes overlapping and keeps every box inside the canvas', () => {
    // Ordered top to bottom: a crowded column on the right, and a pair squeezed against the bottom edge.
    const items = [item(300, 200, 'right'), item(310, 212, 'right'), item(320, 224, 'right'), item(500, 570, 'left'), item(480, 590, 'left')];
    const out = resolveLabelCollisions(items, bounds);
    expect(overlaps(out, items)).toEqual([]);
    out.forEach((p, i) => {
      const r = rect(p, items[i]!);
      expect(r.y0).toBeGreaterThanOrEqual(8 - 1e-9);
      expect(r.y1).toBeLessThanOrEqual(bounds.height - 8 + 1e-9);
    });
    // The connector keeps its anchor and bends at the label's new height.
    out.forEach((p, i) => {
      expect(p.path.slice(0, 2)).toEqual([items[i]!.anchor.x, items[i]!.anchor.y]);
      expect(p.path[3]).toBe(p.y);
      expect(p.path.slice(4)).toEqual([p.x, p.y]);
    });
  });

  it('leaves labels that do not touch where they are, and is deterministic', () => {
    const items = [item(100, 100, 'right'), item(600, 110, 'left'), item(100, 400, 'right')];
    const out = resolveLabelCollisions(items, bounds);
    out.forEach((p, i) => expect(p).toEqual(items[i]!.place));
    expect(resolveLabelCollisions(items, bounds)).toEqual(out);
  });

  it('moves labels continuously as a label fades in or slides past another', () => {
    let prev: LabelPlacement[] | null = null;
    for (let k = 0; k <= 100; k++) {
      // The second label fades in while its anchor slides across the first label's column.
      const items = [item(300, 300, 'right'), item(200 + k * 2, 305, 'right', k / 100)];
      const out = resolveLabelCollisions(items, bounds);
      if (prev) out.forEach((p, i) => expect(Math.abs(p.y - prev![i]!.y)).toBeLessThan(6));
      prev = out;
    }
    expect(overlaps(prev!, [item(300, 300, 'right'), item(400, 305, 'right')])).toEqual([]);
  });
});
