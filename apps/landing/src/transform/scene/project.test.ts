import { describe, expect, it } from 'vitest';
import { PerspectiveCamera, Vector3 } from 'three';
import { connectorPath, placeLabel, projectToCanvas, viewProjection } from './project';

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
