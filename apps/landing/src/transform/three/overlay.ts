/**
 * Writes the DOM label layer each rendered frame: projects the 3D anchors from sceneAt(), places each
 * label with an elbow connector and draws the stage-4 link hairlines. Only style/attribute writes per
 * frame; label boxes are measured once (and again after a resize).
 */
import type { Camera, Matrix4 } from 'three';
import { LABELS, type LabelId } from '../content';
import {
  cameraViewProjection,
  chooseSide,
  connectorPath,
  placeLabel,
  projectToCanvas,
  resolveLabelCollisions,
  viewProjection,
  type LabelItem,
  type LabelPlacement,
  type LabelSide,
} from '../scene/project';
import { CARD, PHONE, sceneAt, transformPoint, type CardPartId, type LayoutName, type SceneState } from '../scene/sceneAt';
import { smooth, type Vec3 } from '../scene/math';
import { exampleSkeleton } from '../scene/skeleton';

type Offsets = Record<LabelId, { wide: [number, number]; compact: [number, number] }>;

/** Label offsets from their anchors in CSS px (dx sign picks the side). */
const OFFSETS: Offsets = {
  lens: { wide: [-46, -112], compact: [-24, -70] },
  assembly: { wide: [-40, 118], compact: [-22, 74] },
  sensor: { wide: [40, -128], compact: [22, -80] },
  processing: { wide: [-52, 136], compact: [-26, 92] },
  casing: { wide: [54, -86], compact: [26, -58] },
  electronics: { wide: [58, 112], compact: [26, 78] },
  landmarks: { wide: [70, -34], compact: [40, -26] },
  // In the wide layout the skeleton sits near the canvas's left edge, so both knee labels go right,
  // stacked: the right knee (image left) runs below the left knee instead of flipping onto its label.
  kneeL: { wide: [70, -34], compact: [34, 30] },
  kneeR: { wide: [118, 46], compact: [-34, 30] },
  // Stage 4: below the phone, clear of the cards and of the link hairlines.
  measures: { wide: [24, 132], compact: [-26, -64] },
};

const LINKS: { card: CardPartId; wide: { device: Vec3; card: Vec3 }; compact: { device: Vec3; card: Vec3 } }[] = [
  { card: 'flex', wide: { device: [-PHONE.w / 2 - 0.02, 0.32, 0.02], card: [CARD.w / 2, 0, 0] }, compact: { device: [-0.18, -PHONE.h / 2 - 0.02, 0.02], card: [0, CARD.h / 2, 0] } },
  { card: 'back', wide: { device: [-PHONE.w / 2 - 0.02, -0.32, 0.02], card: [CARD.w / 2, 0, 0] }, compact: { device: [-0.12, -PHONE.h / 2 - 0.02, 0.02], card: [0, CARD.h / 2, 0] } },
  { card: 'board', wide: { device: [PHONE.w / 2 + 0.02, 0.32, 0.02], card: [-CARD.w / 2, 0, 0] }, compact: { device: [0.18, -PHONE.h / 2 - 0.02, 0.02], card: [0, CARD.h / 2, 0] } },
  { card: 'battery', wide: { device: [PHONE.w / 2 + 0.02, -0.32, 0.02], card: [-CARD.w / 2, 0, 0] }, compact: { device: [0.12, -PHONE.h / 2 - 0.02, 0.02], card: [0, CARD.h / 2, 0] } },
];

interface LabelEls {
  id: LabelId;
  el: HTMLElement;
  group: SVGGElement | null;
  path: SVGPathElement | null;
  dot: SVGCircleElement | null;
  w: number;
  h: number;
  side: string;
  shown: boolean;
}

interface LinkEls {
  group: SVGGElement;
  path: SVGPathElement | null;
  a: SVGCircleElement | null;
  b: SVGCircleElement | null;
}

const fmt = (n: number) => (Math.round(n * 10) / 10).toString();

/** Illustrative knee flexion readout, measured on the example pose (labelled "Example value" on screen). */
export function kneeValueText(side: 'left' | 'right'): string {
  return `${exampleSkeleton().kneeFlexion[side]}°`;
}

/** Both knee readouts for the stage-4 measurement chip (labelled as an example on screen). */
export function kneeValuesText(): string {
  return `L ${kneeValueText('left')} · R ${kneeValueText('right')}`;
}

export const LABEL_IDS = Object.keys(LABELS) as LabelId[];

/** Progress at which each label is fully shown: its side and stacking order are decided there. */
const REFERENCE_P: Record<LabelId, number> = {
  lens: 0.42,
  assembly: 0.42,
  sensor: 0.42,
  processing: 0.42,
  casing: 0.42,
  electronics: 0.42,
  landmarks: 0.71,
  kneeL: 0.71,
  kneeR: 0.71,
  measures: 1,
};

export type LabelBoxes = Record<LabelId, { w: number; h: number }>;

/** Per canvas size: each label's side and the top-to-bottom order used to keep labels apart. */
export interface LabelPlan {
  side: Record<LabelId, LabelSide>;
  order: readonly LabelId[];
}

/**
 * Decides every label's side and stacking order for a canvas size from where the label is fully shown.
 * Fixed for that size, so scrolling never flips a label from one side to the other. Pure.
 */
export function planLabels(width: number, height: number, boxes: LabelBoxes): LabelPlan {
  const aspect = width / Math.max(1, height);
  const bounds = { width, height };
  const views = new Map<number, { state: SceneState; vp: Matrix4 }>();
  const at = (p: number) => {
    let v = views.get(p);
    if (!v) {
      const state = sceneAt(p, { aspect });
      v = { state, vp: cameraViewProjection(state.camera, aspect) };
      views.set(p, v);
    }
    return v;
  };
  const side = {} as Record<LabelId, LabelSide>;
  const ys: [LabelId, number][] = [];
  for (const id of LABEL_IDS) {
    const { state, vp } = at(REFERENCE_P[id]);
    const pr = projectToCanvas(state.labels[id].anchor, vp, width, height);
    const [dx, dy] = OFFSETS[id][state.layout];
    side[id] = chooseSide(pr, { dx }, boxes[id], bounds);
    ys.push([id, placeLabel({ anchor: pr, offset: { dx, dy }, box: boxes[id], bounds, side: side[id] }).y]);
  }
  ys.sort((a, b) => a[1] - b[1]);
  return { side, order: ys.map(([id]) => id) };
}

/** A label fades out over this distance (px) as its anchor leaves the canvas. */
const EDGE_FADE_PX = 48;
/** ...and as the canvas edge pushes it back from its place beside the anchor (px, start and end). */
const PUSH_FADE_PX = [24, 72] as const;

export interface PlacedLabel {
  place: LabelPlacement;
  /** Projected anchor (canvas px). */
  anchor: { x: number; y: number };
  opacity: number;
}

/** Places every visible label for a scene state (fixed sides, then kept apart). Pure. */
export function placeLabels(state: SceneState, vp: Matrix4, width: number, height: number, boxes: LabelBoxes, plan: LabelPlan): Partial<Record<LabelId, PlacedLabel>> {
  const bounds = { width, height };
  const ids: LabelId[] = [];
  const items: LabelItem[] = [];
  const opacity: number[] = [];
  for (const id of plan.order) {
    const ls = state.labels[id];
    if (!ls || ls.opacity <= 0.002) continue;
    const pr = projectToCanvas(ls.anchor, vp, width, height);
    if (!pr.visible) continue;
    const [dx, dy] = OFFSETS[id][state.layout];
    const anchor = { x: pr.x, y: pr.y };
    const side = plan.side[id];
    const place = placeLabel({ anchor, offset: { dx, dy }, box: boxes[id], bounds, side });
    // A part leaving the view takes its label with it, and a label the canvas edge pushes far back over
    // its own connector fades, instead of sticking to the edge.
    const outside = Math.max(0, -pr.x, pr.x - width, -pr.y, pr.y - height);
    const pushedBack = Math.abs(anchor.x + (side === 'right' ? 1 : -1) * Math.abs(dx) - place.x);
    const o = ls.opacity * (1 - smooth(outside, 0, EDGE_FADE_PX)) * (1 - smooth(pushedBack, PUSH_FADE_PX[0], PUSH_FADE_PX[1]));
    if (o <= 0.002) continue;
    ids.push(id);
    opacity.push(o);
    items.push({ anchor, box: boxes[id], weight: smooth(o, 0.05, 0.5), place });
  }
  const resolved = resolveLabelCollisions(items, bounds);
  const out: Partial<Record<LabelId, PlacedLabel>> = {};
  ids.forEach((id, i) => {
    out[id] = { place: resolved[i]!, anchor: items[i]!.anchor, opacity: opacity[i]! };
  });
  return out;
}

export class LabelOverlay {
  private labels: LabelEls[] = [];
  private links: LinkEls[] = [];
  private measuredFor = '';
  private boxes = {} as LabelBoxes;
  private plan: LabelPlan | null = null;

  constructor(private root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-label]').forEach((el) => {
      const id = el.dataset.label as LabelId;
      const group = root.querySelector<SVGGElement>(`[data-connector="${id}"]`);
      this.labels.push({ id, el, group, path: group?.querySelector('path') ?? null, dot: group?.querySelector('circle') ?? null, w: 0, h: 0, side: '', shown: false });
    });
    root.querySelectorAll<HTMLElement>('[data-knee-value]').forEach((el) => {
      el.textContent = kneeValueText(el.dataset.kneeValue === 'right' ? 'right' : 'left');
    });
    root.querySelectorAll<HTMLElement>('[data-knee-values]').forEach((el) => {
      el.textContent = kneeValuesText();
    });
    root.querySelectorAll<SVGGElement>('[data-link]').forEach((group) => {
      const circles = group.querySelectorAll('circle');
      this.links.push({ group, path: group.querySelector('path'), a: circles[0] ?? null, b: circles[1] ?? null });
    });
  }

  private measure(key: string, width: number, height: number): void {
    if (this.measuredFor === key) return;
    this.measuredFor = key;
    for (const l of this.labels) {
      const box = l.el.firstElementChild as HTMLElement | null;
      l.w = box?.offsetWidth ?? 120;
      l.h = box?.offsetHeight ?? 32;
      this.boxes[l.id] = { w: l.w, h: l.h };
    }
    for (const id of LABEL_IDS) this.boxes[id] ??= { w: 120, h: 32 };
    this.plan = planLabels(width, height, this.boxes);
  }

  update(state: SceneState, camera: Camera, width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    const layout: LayoutName = state.layout;
    // Fonts change the box sizes: measure (and plan) again once they have loaded.
    const fonts = typeof document !== 'undefined' && document.fonts ? document.fonts.status : '';
    this.measure(`${width}x${height}:${layout}:${fonts}`, width, height);
    const vp = viewProjection(camera);
    const placed = placeLabels(state, vp, width, height, this.boxes, this.plan!);
    for (const l of this.labels) {
      const pl = placed[l.id];
      if (!pl) {
        if (l.shown) {
          l.el.style.opacity = '0';
          if (l.group) l.group.style.opacity = '0';
          l.shown = false;
        }
        continue;
      }
      const { place, anchor } = pl;
      l.el.style.transform = `translate3d(${fmt(place.x)}px, ${fmt(place.y)}px, 0)`;
      l.el.style.opacity = fmt(pl.opacity);
      if (l.side !== place.side) {
        l.el.dataset.side = place.side;
        l.side = place.side;
      }
      if (l.group) l.group.style.opacity = fmt(pl.opacity);
      l.path?.setAttribute('d', connectorPath(place.path));
      if (l.dot) {
        l.dot.setAttribute('cx', fmt(anchor.x));
        l.dot.setAttribute('cy', fmt(anchor.y));
      }
      l.shown = true;
    }
    // Stage 4 link hairlines between the phone and the cards.
    const c = state.connectors;
    this.links.forEach((link, i) => {
      const def = LINKS[i];
      if (!def || c <= 0.002) {
        link.group.style.opacity = '0';
        return;
      }
      const spec = def[layout];
      const a = projectToCanvas(transformPoint(state.device, spec.device), vp, width, height);
      const b = projectToCanvas(transformPoint(state.parts[def.card], spec.card), vp, width, height);
      if (!a.visible || !b.visible) {
        link.group.style.opacity = '0';
        return;
      }
      link.group.style.opacity = fmt(c);
      link.path?.setAttribute('d', `M${fmt(a.x)} ${fmt(a.y)}L${fmt(b.x)} ${fmt(b.y)}`);
      link.a?.setAttribute('cx', fmt(a.x));
      link.a?.setAttribute('cy', fmt(a.y));
      link.b?.setAttribute('cx', fmt(b.x));
      link.b?.setAttribute('cy', fmt(b.y));
    });
  }
}

export const LINK_COUNT = LINKS.length;
