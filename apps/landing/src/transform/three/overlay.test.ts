import { describe, expect, it } from 'vitest';
import type { LabelId } from '../content';
import { LINK_COUNT_STATIC } from '../linkCount';
import { cameraViewProjection } from '../scene/project';
import { sceneAt } from '../scene/sceneAt';
import { exampleSkeleton } from '../scene/skeleton';
import { LABEL_IDS, LINK_COUNT, kneeValueText, kneeValuesText, placeLabels, planLabels, type LabelBoxes, type PlacedLabel } from './overlay';

describe('label overlay', () => {
  it('renders one SVG slot per stage-4 link', () => {
    expect(LINK_COUNT_STATIC).toBe(LINK_COUNT);
  });

  it('formats the illustrative knee readouts from the example pose', () => {
    const k = exampleSkeleton().kneeFlexion;
    expect(kneeValueText('left')).toBe(`${k.left}°`);
    expect(kneeValueText('right')).toBe(`${k.right}°`);
    expect(kneeValuesText()).toBe(`L ${k.left}° · R ${k.right}°`);
    expect(Number.isFinite(k.left) && Number.isFinite(k.right)).toBe(true);
  });
});

/** Canvas and label box sizes measured in the built site (pinned layout, web fonts loaded). */
const WIDE_BOXES: Record<string, [number, number]> = {
  lens: [136, 52],
  assembly: [179, 52],
  sensor: [121, 52],
  processing: [162, 52],
  casing: [129, 52],
  electronics: [204, 52],
  landmarks: [121, 52],
  kneeL: [114, 52],
  kneeR: [179, 52],
  measures: [236, 52],
};
const COMPACT_BOXES: Record<string, [number, number]> = {
  lens: [45, 25],
  assembly: [86, 25],
  sensor: [59, 25],
  processing: [79, 25],
  casing: [59, 25],
  electronics: [93, 25],
  landmarks: [100, 25],
  kneeL: [102, 43],
  kneeR: [160, 43],
  measures: [104, 62],
};
const VIEWPORTS = [
  { name: '1440x900', canvas: [859, 760], boxes: WIDE_BOXES },
  { name: '1280x720', canvas: [752, 562], boxes: WIDE_BOXES },
  { name: '1024x768', canvas: [601, 610], boxes: WIDE_BOXES },
  { name: '390x844', canvas: [351, 501], boxes: COMPACT_BOXES },
] as const;

function boxesOf(sizes: Record<string, [number, number]>): LabelBoxes {
  const out = {} as LabelBoxes;
  for (const id of LABEL_IDS) {
    const [w, h] = sizes[id] ?? [120, 40];
    out[id] = { w, h };
  }
  return out;
}

function rect(l: PlacedLabel, box: { w: number; h: number }) {
  const x0 = l.place.side === 'right' ? l.place.x : l.place.x - box.w;
  return { x0, x1: x0 + box.w, y0: l.place.y - box.h / 2, y1: l.place.y + box.h / 2 };
}

describe('label layout across the whole scroll (0.005 steps)', () => {
  for (const vpDef of VIEWPORTS) {
    it(`${vpDef.name}: labels keep their side, never jump, and visible labels never overlap`, () => {
      const [width, height] = vpDef.canvas;
      const aspect = width / height;
      const boxes = boxesOf(vpDef.boxes);
      const plan = planLabels(width, height, boxes);
      let prev: Partial<Record<LabelId, PlacedLabel>> = {};
      const problems: string[] = [];
      for (let i = 0; i <= 200; i++) {
        const p = i / 200;
        const state = sceneAt(p, { aspect });
        const placed = placeLabels(state, cameraViewProjection(state.camera, aspect), width, height, boxes, plan);
        const ids = Object.keys(placed) as LabelId[];
        for (const id of ids) {
          const now = placed[id]!;
          expect(now.place.side).toBe(plan.side[id]);
          const before = prev[id];
          if (before && before.opacity > 0.25 && now.opacity > 0.25) {
            // A label follows its part as the camera moves; a jump is a sudden change of its offset from it.
            const jump = Math.hypot(now.place.x - now.anchor.x - (before.place.x - before.anchor.x), now.place.y - now.anchor.y - (before.place.y - before.anchor.y));
            if (jump > 40) problems.push(`p=${p.toFixed(3)} ${id} jumped ${jump.toFixed(0)}px from its anchor`);
          }
        }
        const shown = ids.filter((id) => placed[id]!.opacity > 0.5);
        for (let a = 0; a < shown.length; a++)
          for (let b = a + 1; b < shown.length; b++) {
            const ra = rect(placed[shown[a]!]!, boxes[shown[a]!]);
            const rb = rect(placed[shown[b]!]!, boxes[shown[b]!]);
            const ox = Math.min(ra.x1, rb.x1) - Math.max(ra.x0, rb.x0);
            const oy = Math.min(ra.y1, rb.y1) - Math.max(ra.y0, rb.y0);
            if (ox > 0.5 && oy > 0.5) problems.push(`p=${p.toFixed(3)} ${shown[a]}/${shown[b]} overlap ${ox.toFixed(0)}x${oy.toFixed(0)}`);
          }
        prev = placed;
      }
      expect(problems).toEqual([]);
      // The final composition keeps its measurement readable, inside the canvas.
      const end = sceneAt(1, { aspect });
      const last = placeLabels(end, cameraViewProjection(end.camera, aspect), width, height, boxes, plan);
      expect(Object.keys(last)).toEqual(['measures']);
      expect(last.measures!.opacity).toBeGreaterThan(0.9);
    });
  }
});
