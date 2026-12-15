/**
 * Writes the DOM label layer each rendered frame: projects the 3D anchors from sceneAt(), places each
 * label with an elbow connector and draws the stage-4 link hairlines. Only style/attribute writes per
 * frame; label boxes are measured once (and again after a resize).
 */
import type { Camera } from 'three';
import type { LabelId } from '../content';
import { connectorPath, placeLabel, projectToCanvas, viewProjection } from '../scene/project';
import { CARD, PHONE, transformPoint, type CardPartId, type LayoutName, type SceneState } from '../scene/sceneAt';
import type { Vec3 } from '../scene/math';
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

export class LabelOverlay {
  private labels: LabelEls[] = [];
  private links: LinkEls[] = [];
  private measuredFor = '';

  constructor(private root: HTMLElement) {
    root.querySelectorAll<HTMLElement>('[data-label]').forEach((el) => {
      const id = el.dataset.label as LabelId;
      const group = root.querySelector<SVGGElement>(`[data-connector="${id}"]`);
      this.labels.push({ id, el, group, path: group?.querySelector('path') ?? null, dot: group?.querySelector('circle') ?? null, w: 0, h: 0, side: '', shown: false });
    });
    root.querySelectorAll<HTMLElement>('[data-knee-value]').forEach((el) => {
      el.textContent = kneeValueText(el.dataset.kneeValue === 'right' ? 'right' : 'left');
    });
    root.querySelectorAll<SVGGElement>('[data-link]').forEach((group) => {
      const circles = group.querySelectorAll('circle');
      this.links.push({ group, path: group.querySelector('path'), a: circles[0] ?? null, b: circles[1] ?? null });
    });
  }

  private measure(key: string): void {
    if (this.measuredFor === key) return;
    this.measuredFor = key;
    for (const l of this.labels) {
      const box = l.el.firstElementChild as HTMLElement | null;
      l.w = box?.offsetWidth ?? 120;
      l.h = box?.offsetHeight ?? 32;
    }
  }

  update(state: SceneState, camera: Camera, width: number, height: number): void {
    if (width <= 0 || height <= 0) return;
    const layout: LayoutName = state.layout;
    this.measure(`${width}x${height}:${layout}`);
    const vp = viewProjection(camera);
    for (const l of this.labels) {
      const ls = state.labels[l.id];
      const o = ls ? ls.opacity : 0;
      const pr = o > 0.002 ? projectToCanvas(ls!.anchor, vp, width, height) : null;
      const show = !!pr && pr.visible;
      if (!show) {
        if (l.shown) {
          l.el.style.opacity = '0';
          if (l.group) l.group.style.opacity = '0';
          l.shown = false;
        }
        continue;
      }
      const [dx, dy] = OFFSETS[l.id][layout];
      const place = placeLabel({ anchor: { x: pr.x, y: pr.y }, offset: { dx, dy }, box: { w: l.w, h: l.h }, bounds: { width, height } });
      l.el.style.transform = `translate3d(${fmt(place.x)}px, ${fmt(place.y)}px, 0)`;
      l.el.style.opacity = fmt(o);
      if (l.side !== place.side) {
        l.el.dataset.side = place.side;
        l.side = place.side;
      }
      if (l.group) l.group.style.opacity = fmt(o);
      l.path?.setAttribute('d', connectorPath(place.path));
      if (l.dot) {
        l.dot.setAttribute('cx', fmt(pr.x));
        l.dot.setAttribute('cy', fmt(pr.y));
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
