/**
 * Canvas renderer for 33 normalised MediaPipe landmarks (docs/DESIGN_SYSTEM.md §6).
 * Bones are batched into one path per colour/style group, landmarks are projected into preallocated buffers and
 * nothing is allocated per frame for the skeleton itself, so a frame costs well under 1 ms.
 */
import { LANDMARK_COUNT, POSE_CONNECTIONS, landmarkSide, type Landmark } from '@moveguard/core';
import { computeFit, type FitTransform } from './geometry';
import type {
  AngleAnnotation,
  AnnotationTone,
  DrawPoseOptions,
  GuideAnnotation,
  LabelAnnotation,
  LandmarkInput,
  LineAnnotation,
  PoseRect,
  PoseThemeColors,
} from './types';

const N = LANDMARK_COUNT;
const TAU = Math.PI * 2;
const FACE_LAST = 10;
const HAND = new Set([17, 18, 19, 20, 21, 22]);
const TORSO = new Set(['11-12', '11-23', '12-24', '23-24']);

/** 0 = midline/trunk (bone colour), 1 = left, 2 = right */
type SideGroup = 0 | 1 | 2;

interface Bone {
  a: number;
  b: number;
  side: SideGroup;
  detail: boolean;
}

function sideGroup(index: number): SideGroup {
  const side = landmarkSide(index);
  return side === 'left' ? 1 : side === 'right' ? 2 : 0;
}

const BONES: readonly Bone[] = POSE_CONNECTIONS.map(([a, b]) => {
  const face = a <= FACE_LAST && b <= FACE_LAST;
  const key = a < b ? `${a}-${b}` : `${b}-${a}`;
  const detail = face || HAND.has(a) || HAND.has(b);
  let side: SideGroup = 0;
  if (!face && !TORSO.has(key)) {
    const sa = sideGroup(a);
    side = sa !== 0 && sa === sideGroup(b) ? sa : 0;
  }
  return { a, b, side, detail };
});

const JOINT_INDICES = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 29, 30, 31, 32] as const;
const JOINTS: readonly { index: number; side: SideGroup; small: boolean }[] = JOINT_INDICES.map((index) => ({
  index,
  side: sideGroup(index),
  small: index >= 29,
}));

// Preallocated projection buffers (drawPose is synchronous, so sharing them is safe).
const PX = new Float64Array(N);
const PY = new Float64Array(N);
const VIS = new Float64Array(N);
const OK = new Uint8Array(N);

const NO_DASH: number[] = [];

function isFlat(input: LandmarkInput): input is ArrayLike<number> {
  return input.length > 0 && typeof (input as ArrayLike<unknown>)[0] === 'number';
}

/** Projects landmarks into the shared buffers. Returns false when there are fewer than 33 landmarks. */
function project(input: LandmarkInput, fit: FitTransform, mirrored: boolean): boolean {
  const flat = isFlat(input);
  const count = flat ? Math.floor(input.length / 4) : input.length;
  if (count < N) return false;
  for (let i = 0; i < N; i++) {
    let x: number;
    let y: number;
    let v: number;
    if (flat) {
      const a = input as ArrayLike<number>;
      x = a[i * 4];
      y = a[i * 4 + 1];
      v = a[i * 4 + 3];
    } else {
      const l = (input as readonly Landmark[])[i];
      if (!l) {
        OK[i] = 0;
        continue;
      }
      x = l.x;
      y = l.y;
      v = l.visibility;
    }
    if (!Number.isFinite(x) || !Number.isFinite(y)) {
      OK[i] = 0;
      VIS[i] = 0;
      continue;
    }
    OK[i] = 1;
    PX[i] = fit.offsetX + (mirrored ? 1 - x : x) * fit.width;
    PY[i] = fit.offsetY + y * fit.height;
    VIS[i] = Number.isFinite(v) ? v : 1;
  }
  return true;
}

function sideColor(side: SideGroup, colors: PoseThemeColors, sideColoring: boolean): string {
  if (!sideColoring || side === 0) return colors.bone;
  return side === 1 ? colors.left : colors.right;
}

function toneColor(tone: AnnotationTone, colors: PoseThemeColors): string {
  switch (tone) {
    case 'left':
      return colors.left;
    case 'right':
      return colors.right;
    case 'bone':
      return colors.bone;
    case 'muted':
      return colors.muted;
    default:
      return colors.highlight;
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

/**
 * Draws a pose into `ctx` within `options.rect`. Does not clear the canvas. Draws nothing for null input or
 * fewer than 33 landmarks.
 */
export function drawPose(
  ctx: CanvasRenderingContext2D,
  landmarks: LandmarkInput | null | undefined,
  options: DrawPoseOptions,
): void {
  if (!landmarks) return;
  const fitMode = options.fit ?? 'contain';
  const fit = computeFit(options.source, options.rect, fitMode);
  const mirrored = options.mirrored === true;
  if (!project(landmarks, fit, mirrored)) return;

  const { colors, rect } = options;
  const threshold = options.visibilityThreshold ?? 0.5;
  const sideColoring = options.sideColoring !== false;
  const detail = options.detail !== false;
  const s = options.scale ?? 1;
  const lw = options.lineWidth ?? clamp(Math.min(fit.width, fit.height) / 150, 1.5, 4);
  const jr = options.jointRadius ?? lw * 1.3 + 1;
  const annotations = options.annotations ?? [];

  ctx.save();
  if (options.clip ?? fitMode === 'cover') {
    ctx.beginPath();
    ctx.rect(rect.x, rect.y, rect.width, rect.height);
    ctx.clip();
  }
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';

  for (const a of annotations) if (a.kind === 'guide') drawGuide(ctx, a, fit, rect, colors, s);

  // ── Bones: faded pass first so solid bones sit on top; detail (face, hands) thinner ──
  for (let pass = 0; pass < 2; pass++) {
    const faded = pass === 0;
    for (let d = 0; d < 2; d++) {
      const isDetail = d === 0;
      if (isDetail && !detail) continue;
      for (let side = 0 as SideGroup; side <= 2; side = (side + 1) as SideGroup) {
        let any = false;
        ctx.beginPath();
        for (const bone of BONES) {
          if (bone.detail !== isDetail || bone.side !== side) continue;
          const { a, b } = bone;
          if (!OK[a] || !OK[b]) continue;
          if ((VIS[a] < threshold || VIS[b] < threshold) !== faded) continue;
          ctx.moveTo(PX[a], PY[a]);
          ctx.lineTo(PX[b], PY[b]);
          any = true;
        }
        if (!any) continue;
        const width = isDetail ? Math.max(1, lw * 0.5) : lw;
        ctx.strokeStyle = sideColor(side, colors, sideColoring);
        ctx.lineWidth = width;
        ctx.globalAlpha = faded ? 0.35 : 1;
        ctx.setLineDash(faded ? [width * 1.6, width * 1.8] : NO_DASH);
        ctx.stroke();
      }
    }
  }

  // ── Joints: rings; low-visibility joints hollow and faded ──
  ctx.setLineDash(NO_DASH);
  for (let pass = 0; pass < 2; pass++) {
    const faded = pass === 0;
    for (let side = 0 as SideGroup; side <= 2; side = (side + 1) as SideGroup) {
      let any = false;
      ctx.beginPath();
      for (const j of JOINTS) {
        if (j.side !== side || !OK[j.index]) continue;
        if ((VIS[j.index] < threshold) !== faded) continue;
        const r = j.small ? jr * 0.8 : jr;
        ctx.moveTo(PX[j.index] + r, PY[j.index]);
        ctx.arc(PX[j.index], PY[j.index], r, 0, TAU);
        any = true;
      }
      if (!any) continue;
      ctx.globalAlpha = faded ? 0.45 : 1;
      ctx.lineWidth = Math.max(1.25, lw * 0.6);
      if (!faded) {
        ctx.fillStyle = colors.jointFill;
        ctx.fill();
      }
      ctx.strokeStyle = sideColoring && side !== 0 ? sideColor(side, colors, true) : colors.joint;
      ctx.stroke();
    }
  }

  // ── Highlighted joints: orange ring ──
  const hr = jr + lw * 1.4 + 2.5;
  let anyHighlight = false;
  ctx.beginPath();
  const ring = (i: number) => {
    if (i < 0 || i >= N || !OK[i]) return;
    ctx.moveTo(PX[i] + hr, PY[i]);
    ctx.arc(PX[i], PY[i], hr, 0, TAU);
    anyHighlight = true;
  };
  if (options.highlight) for (const i of options.highlight) ring(i);
  for (const a of annotations) if (a.kind === 'highlight') for (const i of a.landmarks) ring(i);
  if (anyHighlight) {
    ctx.globalAlpha = 1;
    ctx.lineWidth = Math.max(2, lw * 0.85);
    ctx.strokeStyle = colors.highlight;
    ctx.stroke();
  }

  // ── Annotations: lines, angles, labels ──
  for (const a of annotations) if (a.kind === 'line') drawLine(ctx, a, colors, lw, s);
  for (const a of annotations) if (a.kind === 'angle') drawAngle(ctx, a, colors, lw, s, threshold);
  if (annotations.some((a) => a.kind === 'label')) {
    const centreX = bodyCentreX(rect);
    for (const a of annotations) if (a.kind === 'label') drawLabel(ctx, a, colors, s, centreX);
  }

  ctx.restore();
}

function drawGuide(
  ctx: CanvasRenderingContext2D,
  a: GuideAnnotation,
  fit: FitTransform,
  rect: PoseRect,
  colors: PoseThemeColors,
  s: number,
): void {
  if (!Number.isFinite(a.y)) return;
  const y = fit.offsetY + a.y * fit.height;
  const x0 = Math.max(rect.x, fit.offsetX);
  const x1 = Math.min(rect.x + rect.width, fit.offsetX + fit.width);
  const color = toneColor(a.tone ?? 'muted', colors);
  ctx.globalAlpha = 0.85;
  ctx.beginPath();
  ctx.moveTo(x0, y);
  ctx.lineTo(x1, y);
  ctx.setLineDash([3 * s, 4 * s]);
  ctx.lineWidth = 1;
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  if (a.label) {
    ctx.font = `500 ${Math.round(10 * s)}px ${colors.font}`;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = color;
    ctx.fillText(a.label, x0 + 8 * s, y - 6 * s);
  }
  ctx.globalAlpha = 1;
}

function drawLine(ctx: CanvasRenderingContext2D, a: LineAnnotation, colors: PoseThemeColors, lw: number, s: number): void {
  let first = -1;
  let last = -1;
  let count = 0;
  for (const i of a.points) {
    if (i < 0 || i >= N || !OK[i]) continue;
    if (first < 0) first = i;
    last = i;
    count++;
  }
  if (count < 2) return;
  let sx = PX[first];
  let sy = PY[first];
  let ex = PX[last];
  let ey = PY[last];
  if (a.extend && a.extend > 0) {
    const dx = ex - sx;
    const dy = ey - sy;
    const len = Math.hypot(dx, dy) || 1;
    const e = a.extend * s;
    sx -= (dx / len) * e;
    sy -= (dy / len) * e;
    ex += (dx / len) * e;
    ey += (dy / len) * e;
  }
  const color = toneColor(a.tone ?? 'highlight', colors);
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  for (const i of a.points) {
    if (i === first || i === last || i < 0 || i >= N || !OK[i]) continue;
    ctx.lineTo(PX[i], PY[i]);
  }
  ctx.lineTo(ex, ey);
  ctx.globalAlpha = 0.95;
  ctx.setLineDash(a.dashed === false ? NO_DASH : [6 * s, 4 * s]);
  ctx.lineWidth = Math.max(1.25, lw * 0.5);
  ctx.strokeStyle = color;
  ctx.stroke();
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = 1;
  if (a.label) plate(ctx, a.label, ex + 8 * s, ey, 'left', colors, s, color);
}

function drawAngle(
  ctx: CanvasRenderingContext2D,
  a: AngleAnnotation,
  colors: PoseThemeColors,
  lw: number,
  s: number,
  threshold: number,
): void {
  const { vertex: v, from: p, to: q } = a;
  if (!inRange(v) || !inRange(p) || !inRange(q) || !OK[v] || !OK[p] || !OK[q]) return;
  const vx = PX[v];
  const vy = PY[v];
  const ax = PX[p] - vx;
  const ay = PY[p] - vy;
  const bx = PX[q] - vx;
  const by = PY[q] - vy;
  const la = Math.hypot(ax, ay);
  const lb = Math.hypot(bx, by);
  if (la < 1 || lb < 1) return;
  const start = Math.atan2(ay, ax);
  let sweep = Math.atan2(by, bx) - start;
  while (sweep > Math.PI) sweep -= TAU;
  while (sweep <= -Math.PI) sweep += TAU;
  const r = clamp(Math.min(la, lb) * 0.38, 10 * s, 34 * s);
  const color = toneColor(a.tone ?? 'highlight', colors);
  const alpha = VIS[v] < threshold || VIS[p] < threshold || VIS[q] < threshold ? 0.5 : 1;
  const ccw = sweep < 0;

  ctx.setLineDash(NO_DASH);
  ctx.beginPath();
  ctx.moveTo(vx, vy);
  ctx.arc(vx, vy, r, start, start + sweep, ccw);
  ctx.closePath();
  ctx.globalAlpha = alpha * 0.16;
  ctx.fillStyle = color;
  ctx.fill();

  ctx.beginPath();
  ctx.arc(vx, vy, r, start, start + sweep, ccw);
  ctx.globalAlpha = alpha;
  ctx.lineWidth = Math.max(1.5, lw * 0.6);
  ctx.strokeStyle = color;
  ctx.stroke();

  const degrees = (Math.abs(sweep) * 180) / Math.PI;
  const text = a.label ?? `${Math.round(degrees)}°`;
  // Inside the angle when it is wide enough, otherwise on the opposite side so the label never sits on a bone.
  const inside = Math.abs(sweep) >= (50 * Math.PI) / 180;
  const mid = start + sweep / 2 + (inside ? 0 : Math.PI);
  const dist = inside ? r + 15 * s : r * 0.6 + 18 * s;
  plate(ctx, text, vx + Math.cos(mid) * dist, vy + Math.sin(mid) * dist, 'center', colors, s, color, alpha);
}

function drawLabel(ctx: CanvasRenderingContext2D, a: LabelAnnotation, colors: PoseThemeColors, s: number, centreX: number): void {
  const i = a.landmark;
  if (!inRange(i) || !OK[i]) return;
  let placement = a.placement ?? 'auto';
  if (placement === 'auto') placement = PX[i] < centreX ? 'left' : 'right';
  const gap = 12 * s;
  const color = a.tone ? toneColor(a.tone, colors) : colors.muted;
  switch (placement) {
    case 'left':
      plate(ctx, a.text, PX[i] - gap, PY[i], 'right', colors, s, color);
      break;
    case 'right':
      plate(ctx, a.text, PX[i] + gap, PY[i], 'left', colors, s, color);
      break;
    case 'above':
      plate(ctx, a.text, PX[i], PY[i] - gap - 4 * s, 'center', colors, s, color);
      break;
    default:
      plate(ctx, a.text, PX[i], PY[i] + gap + 4 * s, 'center', colors, s, color);
  }
}

/** Mono text on a small plate with a hairline border in the annotation colour. */
function plate(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: 'left' | 'right' | 'center',
  colors: PoseThemeColors,
  s: number,
  border: string,
  alpha = 1,
): void {
  ctx.font = `600 ${Math.round(11.5 * s)}px ${colors.font}`;
  const w = ctx.measureText(text).width;
  const padX = 5 * s;
  const h = 18 * s;
  const boxW = w + padX * 2;
  const left = align === 'left' ? x : align === 'right' ? x - boxW : x - boxW / 2;
  const top = y - h / 2;
  ctx.setLineDash(NO_DASH);
  ctx.globalAlpha = 0.92 * alpha;
  ctx.fillStyle = colors.labelBg;
  ctx.fillRect(left, top, boxW, h);
  ctx.globalAlpha = 0.7 * alpha;
  ctx.lineWidth = 1;
  ctx.strokeStyle = border;
  ctx.strokeRect(left + 0.5, top + 0.5, boxW - 1, h - 1);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = colors.label;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, left + padX, y + 0.5 * s);
  ctx.globalAlpha = 1;
}

function inRange(i: number): boolean {
  return Number.isInteger(i) && i >= 0 && i < N;
}

/** Screen x of the body midline (mean of usable shoulders and hips), or the rect centre. */
function bodyCentreX(rect: PoseRect): number {
  let sum = 0;
  let n = 0;
  for (const i of [11, 12, 23, 24]) {
    if (OK[i]) {
      sum += PX[i];
      n++;
    }
  }
  return n ? sum / n : rect.x + rect.width / 2;
}

/**
 * Projected screen positions (same mapping as drawPose), for hit testing or custom overlays.
 * Returns null for fewer than 33 landmarks; unusable landmarks have NaN coordinates.
 */
export function projectLandmarks(
  landmarks: LandmarkInput | null | undefined,
  options: Pick<DrawPoseOptions, 'rect' | 'source' | 'fit' | 'mirrored'>,
): { x: number; y: number; visibility: number }[] | null {
  if (!landmarks) return null;
  const fit = computeFit(options.source, options.rect, options.fit ?? 'contain');
  if (!project(landmarks, fit, options.mirrored === true)) return null;
  const out: { x: number; y: number; visibility: number }[] = [];
  for (let i = 0; i < N; i++) {
    out.push(OK[i] ? { x: PX[i], y: PY[i], visibility: VIS[i] } : { x: Number.NaN, y: Number.NaN, visibility: 0 });
  }
  return out;
}

/** The skeleton topology used by drawPose, grouped by side (exposed for legends and tests). */
export const POSE_BONES: readonly Readonly<Bone>[] = BONES;
