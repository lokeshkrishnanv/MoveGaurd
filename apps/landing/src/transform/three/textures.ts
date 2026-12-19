/**
 * Procedural canvas textures for the transformation scene: the phone's capture screen, the sensor's
 * Bayer pixel grid, the logic board traces and the five interface cards. Drawn once per theme (cards are
 * redrawn when the theme or the web fonts change). Every number on a card is marked as an example.
 */
import { CanvasTexture, SRGBColorSpace, type Texture } from 'three';
import { CARD_COPY } from '../content';

export type ThemeName = 'light' | 'dark';

export interface Palette {
  card: string;
  cardEdge: string;
  line: string;
  text: string;
  muted: string;
  sunken: string;
  viz: string;
  vizSoft: string;
  low: string;
  moderate: string;
  elevated: string;
  lowFill: string;
  moderateFill: string;
  elevatedFill: string;
  left: string;
  right: string;
}

export const PALETTES: Record<ThemeName, Palette> = {
  light: {
    card: '#fffdf8',
    cardEdge: '#e9e2d4',
    line: '#d9d1c3',
    text: '#1d1b19',
    muted: '#6b6458',
    sunken: '#f1ebdf',
    viz: '#40349d',
    vizSoft: '#858de4',
    low: '#1b7363',
    moderate: '#8a5b00',
    elevated: '#b04a00',
    lowFill: '#42bfa9',
    moderateFill: '#f2b936',
    elevatedFill: '#ff8129',
    left: '#1d6f8a',
    right: '#743dc1',
  },
  dark: {
    card: '#2a2723',
    cardEdge: '#34302b',
    line: '#4a453e',
    text: '#f3eee4',
    muted: '#a79f92',
    sunken: '#1f1d1a',
    viz: '#858de4',
    vizSoft: '#5f66b8',
    low: '#6fd6c2',
    moderate: '#f2b936',
    elevated: '#ff9a52',
    lowFill: '#42bfa9',
    moderateFill: '#f2b936',
    elevatedFill: '#ff8129',
    left: '#55c5e2',
    right: '#b88ce7',
  },
};

const SANS = "'Atkinson Hyperlegible Next Variable', 'Atkinson Hyperlegible Next', system-ui, sans-serif";
const MONO = "'Atkinson Hyperlegible Mono Variable', 'Atkinson Hyperlegible Mono', ui-monospace, monospace";

/** Resolves once the fonts used on the canvases are available (or after a short timeout). */
export function loadCanvasFonts(): Promise<void> {
  if (typeof document === 'undefined' || !document.fonts?.load) return Promise.resolve();
  const loads = [
    document.fonts.load(`650 40px ${SANS}`),
    document.fonts.load(`400 32px ${SANS}`),
    document.fonts.load(`500 24px ${MONO}`),
  ];
  const timeout = new Promise<void>((resolve) => setTimeout(resolve, 2500));
  return Promise.race([Promise.all(loads).then(() => undefined), timeout]).catch(() => undefined);
}

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function texture(c: HTMLCanvasElement, srgb = true): CanvasTexture {
  const t = new CanvasTexture(c);
  if (srgb) t.colorSpace = SRGBColorSpace;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number): void {
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, r);
}

// ───────────────────────── device textures ─────────────────────────

/** The phone's capture screen: framing guides and the real capture prompt, no fake readings. */
export function displayTexture(): CanvasTexture {
  const W = 512;
  const H = 1052;
  const [c, ctx] = canvas(W, H);
  ctx.fillStyle = '#0f0e1c';
  ctx.fillRect(0, 0, W, H);
  // Faint measurement grid.
  ctx.strokeStyle = 'rgba(133, 141, 228, 0.10)';
  ctx.lineWidth = 1;
  for (let x = 32; x < W; x += 48) {
    ctx.beginPath();
    ctx.moveTo(x + 0.5, 120);
    ctx.lineTo(x + 0.5, H - 150);
    ctx.stroke();
  }
  for (let y = 120; y < H - 150; y += 48) {
    ctx.beginPath();
    ctx.moveTo(24, y + 0.5);
    ctx.lineTo(W - 24, y + 0.5);
    ctx.stroke();
  }
  // Status row.
  ctx.fillStyle = '#f3eee4';
  ctx.font = `650 30px ${SANS}`;
  ctx.textBaseline = 'middle';
  ctx.fillText('MoveGuard', 40, 70);
  ctx.fillStyle = '#42bfa9';
  ctx.beginPath();
  ctx.arc(W - 150, 70, 7, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#b9b3c9';
  ctx.font = `500 22px ${MONO}`;
  ctx.fillText('CAMERA', W - 132, 71);
  // Framing brackets.
  ctx.strokeStyle = 'rgba(243, 238, 228, 0.78)';
  ctx.lineWidth = 5;
  const m = 56;
  const top = 150;
  const bottom = H - 190;
  const L = 54;
  const corners: [number, number, number, number][] = [
    [m, top, 1, 1],
    [W - m, top, -1, 1],
    [m, bottom, 1, -1],
    [W - m, bottom, -1, -1],
  ];
  for (const [x, y, dx, dy] of corners) {
    ctx.beginPath();
    ctx.moveTo(x, y + dy * L);
    ctx.lineTo(x, y);
    ctx.lineTo(x + dx * L, y);
    ctx.stroke();
  }
  // Floor line.
  ctx.strokeStyle = 'rgba(133, 141, 228, 0.55)';
  ctx.lineWidth = 3;
  ctx.setLineDash([10, 10]);
  ctx.beginPath();
  ctx.moveTo(m + 20, bottom - 30);
  ctx.lineTo(W - m - 20, bottom - 30);
  ctx.stroke();
  ctx.setLineDash([]);
  // Prompt pill (the real framing instruction).
  roundRect(ctx, 52, H - 128, W - 104, 64, 32);
  ctx.fillStyle = 'rgba(243, 238, 228, 0.12)';
  ctx.fill();
  ctx.fillStyle = '#42bfa9';
  ctx.beginPath();
  ctx.arc(92, H - 96, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#f3eee4';
  ctx.font = `500 25px ${SANS}`;
  ctx.fillText('Full body in view', 116, H - 95);
  return texture(c);
}

/** RGGB Bayer mosaic with microlens highlights, for the image sensor's active area. */
export function bayerTexture(): CanvasTexture {
  const N = 256;
  const cell = 16;
  const [c, ctx] = canvas(N, N);
  ctx.fillStyle = '#16161c';
  ctx.fillRect(0, 0, N, N);
  const colours = ['#b5463d', '#3e8d58', '#3e8d58', '#3a5ea8'];
  for (let y = 0; y < N / cell; y++) {
    for (let x = 0; x < N / cell; x++) {
      const k = (y % 2) * 2 + (x % 2);
      ctx.fillStyle = colours[k]!;
      roundRect(ctx, x * cell + 1.5, y * cell + 1.5, cell - 3, cell - 3, 3);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.28)';
      ctx.beginPath();
      ctx.arc(x * cell + cell * 0.42, y * cell + cell * 0.4, 2.2, 0, Math.PI * 2);
      ctx.fill();
    }
  }
  const t = texture(c);
  return t;
}

/** Logic board: dark substrate, copper traces, gold pads and vias. Deterministic layout. */
export function pcbTexture(): CanvasTexture {
  const N = 512;
  const [c, ctx] = canvas(N, N);
  ctx.fillStyle = '#18242a';
  ctx.fillRect(0, 0, N, N);
  let seed = 7;
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  ctx.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    let x = Math.round(rnd() * N);
    let y = Math.round(rnd() * N);
    ctx.strokeStyle = rnd() > 0.5 ? 'rgba(92, 132, 128, 0.55)' : 'rgba(70, 104, 104, 0.5)';
    ctx.lineWidth = rnd() > 0.7 ? 3 : 1.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let s = 0; s < 3; s++) {
      if (rnd() > 0.5) x += (rnd() - 0.5) * 220;
      else y += (rnd() - 0.5) * 220;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
    ctx.fillStyle = '#b89a52';
    ctx.beginPath();
    ctx.arc(x, y, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.fillStyle = '#b89a52';
  for (let i = 0; i < 40; i++) ctx.fillRect(Math.round(rnd() * N), Math.round(rnd() * N), 8, 5);
  return texture(c);
}

// ───────────────────────── interface cards ─────────────────────────

export type CardKind = 'risk' | 'explanation' | 'exercise' | 'progress' | 'passport';

/** Texture pixels per world unit for the cards (high quality); low quality halves it. */
const PX_PER_UNIT = 800;

interface CardFrame {
  ctx: CanvasRenderingContext2D;
  W: number;
  H: number;
  k: number;
  pal: Palette;
}

/** Size (texture px at k = 1) of the example tags and "not a live result" notes on the cards. */
const TAG_PX = 32;
const NOTE_PX = 32;

function cardBase(f: CardFrame, eyebrow: string, tag: string): void {
  const { ctx, W, H, k, pal } = f;
  ctx.clearRect(0, 0, W, H);
  roundRect(ctx, 0, 0, W, H, 32 * k);
  ctx.fillStyle = pal.card;
  ctx.fill();
  ctx.lineWidth = 2 * k;
  ctx.strokeStyle = pal.line;
  roundRect(ctx, k, k, W - 2 * k, H - 2 * k, 31 * k);
  ctx.stroke();
  ctx.textBaseline = 'alphabetic';
  ctx.fillStyle = pal.muted;
  ctx.font = `500 ${24 * k}px ${MONO}`;
  drawTracked(ctx, eyebrow.toUpperCase(), 48 * k, 74 * k, 0.08 * 24 * k);
  // Example tag, top right: large enough to read on the small cards (the section also captions it).
  ctx.font = `600 ${TAG_PX * k}px ${MONO}`;
  const tw = ctx.measureText(tag.toUpperCase()).width + 0.06 * TAG_PX * k * tag.length;
  const x = W - 48 * k - tw - 32 * k;
  roundRect(ctx, x, 36 * k, tw + 32 * k, 54 * k, 27 * k);
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 2 * k;
  ctx.stroke();
  ctx.fillStyle = pal.muted;
  drawTracked(ctx, tag.toUpperCase(), x + 16 * k, 74 * k, 0.06 * TAG_PX * k);
}

function drawTracked(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, tracking: number): void {
  let cx = x;
  for (const ch of text) {
    ctx.fillText(ch, cx, y);
    cx += ctx.measureText(ch).width + tracking;
  }
}

function shape(ctx: CanvasRenderingContext2D, kind: 'circle' | 'triangle' | 'diamond', x: number, y: number, r: number): void {
  ctx.beginPath();
  if (kind === 'circle') ctx.arc(x, y, r, 0, Math.PI * 2);
  else if (kind === 'triangle') {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r * 1.05, y + r * 0.8);
    ctx.lineTo(x - r * 1.05, y + r * 0.8);
    ctx.closePath();
  } else {
    ctx.moveTo(x, y - r * 1.1);
    ctx.lineTo(x + r * 1.1, y);
    ctx.lineTo(x, y + r * 1.1);
    ctx.lineTo(x - r * 1.1, y);
    ctx.closePath();
  }
}

const SHAPES = ['circle', 'triangle', 'diamond'] as const;

function drawRisk(f: CardFrame): void {
  const { ctx, W, k, pal } = f;
  const c = CARD_COPY.risk;
  cardBase(f, c.eyebrow, 'Example');
  ctx.fillStyle = pal.text;
  ctx.font = `650 ${40 * k}px ${SANS}`;
  ctx.fillText(c.title, 48 * k, 140 * k);
  const inks = [pal.low, pal.moderate, pal.elevated];
  const fills = [pal.lowFill, pal.moderateFill, pal.elevatedFill];
  const gap = 14 * k;
  const segW = (W - 96 * k - gap * 2) / 3;
  const y = 182 * k;
  for (let i = 0; i < 3; i++) {
    const x = 48 * k + i * (segW + gap);
    const active = i === c.active;
    roundRect(ctx, x, y, segW, 120 * k, 12 * k);
    if (active) {
      ctx.fillStyle = fills[i]!;
      ctx.fill();
    } else {
      ctx.fillStyle = pal.sunken;
      ctx.fill();
    }
    ctx.lineWidth = 2 * k;
    ctx.strokeStyle = active ? fills[i]! : pal.line;
    ctx.stroke();
    shape(ctx, SHAPES[i]!, x + 34 * k, y + 60 * k, 13 * k);
    ctx.fillStyle = active ? '#1d1b19' : inks[i]!;
    ctx.fill();
    ctx.font = `${active ? 650 : 500} ${28 * k}px ${SANS}`;
    ctx.fillStyle = active ? '#1d1b19' : pal.muted;
    ctx.fillText(c.classes[i]!, x + 58 * k, y + 70 * k);
  }
  // Confidence meter: three segments, two filled, with the word label.
  const my = 352 * k;
  ctx.font = `500 ${26 * k}px ${SANS}`;
  ctx.fillStyle = pal.text;
  ctx.fillText(c.confidence, 48 * k, my + 10 * k);
  for (let i = 0; i < 3; i++) {
    roundRect(ctx, W - 48 * k - (3 - i) * 62 * k, my - 8 * k, 54 * k, 18 * k, 4 * k);
    ctx.fillStyle = i < 2 ? pal.viz : pal.sunken;
    ctx.fill();
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 1.5 * k;
    ctx.stroke();
  }
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 2 * k;
  ctx.beginPath();
  ctx.moveTo(48 * k, 412 * k);
  ctx.lineTo(W - 48 * k, 412 * k);
  ctx.stroke();
  ctx.font = `600 ${NOTE_PX * k}px ${MONO}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText(c.note, 48 * k, 470 * k);
}

function drawExplanation(f: CardFrame): void {
  const { ctx, W, k, pal } = f;
  const c = CARD_COPY.explanation;
  cardBase(f, c.eyebrow, 'Example');
  ctx.fillStyle = pal.text;
  ctx.font = `400 ${34 * k}px ${SANS}`;
  c.lines.forEach((line, i) => ctx.fillText(line, 48 * k, (150 + i * 52) * k));
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 2 * k;
  ctx.beginPath();
  ctx.moveTo(48 * k, 412 * k);
  ctx.lineTo(W - 48 * k, 412 * k);
  ctx.stroke();
  ctx.font = `600 ${NOTE_PX * k}px ${MONO}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText(c.note, 48 * k, 470 * k);
}

/** Left area reserved for the looping 3D demonstration figure (card-local fraction of the width). */
export const EXERCISE_FIGURE_AREA = { x0: 48 / 1040, x1: 380 / 1040, y0: 108 / 560, y1: 512 / 560 };

function drawExercise(f: CardFrame): void {
  const { ctx, W, H, k, pal } = f;
  const c = CARD_COPY.exercise;
  cardBase(f, c.eyebrow, c.note);
  const a = EXERCISE_FIGURE_AREA;
  roundRect(ctx, a.x0 * W, a.y0 * H, (a.x1 - a.x0) * W, (a.y1 - a.y0) * H, 12 * k);
  ctx.fillStyle = pal.sunken;
  ctx.fill();
  ctx.strokeStyle = pal.viz;
  ctx.globalAlpha = 0.45;
  ctx.lineWidth = 2 * k;
  ctx.beginPath();
  ctx.moveTo(a.x0 * W + 24 * k, a.y1 * H - 44 * k);
  ctx.lineTo(a.x1 * W - 24 * k, a.y1 * H - 44 * k);
  ctx.stroke();
  ctx.globalAlpha = 1;
  const x = 420 * k;
  ctx.fillStyle = pal.text;
  ctx.font = `650 ${44 * k}px ${SANS}`;
  ctx.fillText(c.title, x, 180 * k);
  ctx.font = `500 ${28 * k}px ${MONO}`;
  ctx.fillStyle = pal.viz;
  ctx.fillText(c.dosage, x, 236 * k);
  ctx.font = `400 ${28 * k}px ${SANS}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText(c.detail, x, 318 * k);
  ctx.fillText(c.detail2, x, 360 * k);
  ctx.font = `500 ${22 * k}px ${MONO}`;
  ctx.fillStyle = pal.low;
  shape(ctx, 'circle', x + 10 * k, 470 * k, 9 * k);
  ctx.fill();
  ctx.fillText('Targets knee alignment', x + 32 * k, 478 * k);
}

function drawProgress(f: CardFrame): void {
  const { ctx, W, k, pal } = f;
  const c = CARD_COPY.progress;
  cardBase(f, c.eyebrow, c.note);
  ctx.fillStyle = pal.text;
  ctx.font = `650 ${40 * k}px ${SANS}`;
  ctx.fillText(c.title, 48 * k, 140 * k);
  const x0 = 64 * k;
  const x1 = W - 64 * k;
  const y0 = 190 * k;
  const y1 = 420 * k;
  ctx.strokeStyle = pal.line;
  ctx.lineWidth = 1.5 * k;
  for (let i = 0; i <= 3; i++) {
    const y = y0 + ((y1 - y0) * i) / 3;
    ctx.beginPath();
    ctx.moveTo(x0, y);
    ctx.lineTo(x1, y);
    ctx.stroke();
  }
  // Illustrative trend: inward knee drift shrinking over six weekly checks.
  const values = [0.82, 0.74, 0.77, 0.58, 0.47, 0.36];
  const pts = values.map((v, i) => [x0 + ((x1 - x0) * i) / (values.length - 1), y1 - (y1 - y0) * v] as const);
  ctx.strokeStyle = pal.low;
  ctx.lineWidth = 5 * k;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i ? ctx.lineTo(x, y) : ctx.moveTo(x, y)));
  ctx.stroke();
  for (const [x, y] of pts) {
    ctx.beginPath();
    ctx.arc(x, y, 9 * k, 0, Math.PI * 2);
    ctx.fillStyle = pal.card;
    ctx.fill();
    ctx.lineWidth = 4 * k;
    ctx.stroke();
  }
  ctx.font = `500 ${22 * k}px ${MONO}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText('WEEK 1', x0 - 8 * k, 466 * k);
  const end = 'WEEK 6';
  ctx.fillText(end, x1 - ctx.measureText(end).width + 8 * k, 466 * k);
  ctx.fillStyle = pal.low;
  ctx.fillText('Less inward drift', W / 2 - 110 * k, 466 * k);
}

function drawPassport(f: CardFrame): void {
  const { ctx, W, k, pal } = f;
  const c = CARD_COPY.passport;
  cardBase(f, c.eyebrow, c.note);
  ctx.fillStyle = pal.text;
  ctx.font = `650 ${40 * k}px ${SANS}`;
  ctx.fillText(c.title, 48 * k, 140 * k);
  const inkFor: Record<string, string> = { Low: pal.low, Moderate: pal.moderate, Elevated: pal.elevated };
  const shapeFor: Record<string, 'circle' | 'triangle' | 'diamond'> = { Low: 'circle', Moderate: 'triangle', Elevated: 'diamond' };
  c.rows.forEach(([movement, category], i) => {
    const y = (206 + i * 82) * k;
    ctx.strokeStyle = pal.line;
    ctx.lineWidth = 2 * k;
    ctx.beginPath();
    ctx.moveTo(48 * k, y - 46 * k);
    ctx.lineTo(W - 48 * k, y - 46 * k);
    ctx.stroke();
    ctx.fillStyle = pal.text;
    ctx.font = `400 ${32 * k}px ${SANS}`;
    ctx.fillText(movement, 48 * k, y);
    ctx.font = `650 ${28 * k}px ${SANS}`;
    const tw = ctx.measureText(category).width;
    ctx.fillStyle = inkFor[category]!;
    ctx.fillText(category, W - 48 * k - tw, y);
    shape(ctx, shapeFor[category]!, W - 48 * k - tw - 26 * k, y - 10 * k, 11 * k);
    ctx.fill();
  });
  ctx.font = `500 ${22 * k}px ${MONO}`;
  ctx.fillStyle = pal.muted;
  ctx.fillText('Shareable summary of your checks', 48 * k, 470 * k);
}

const DRAW: Record<CardKind, (f: CardFrame) => void> = {
  risk: drawRisk,
  explanation: drawExplanation,
  exercise: drawExercise,
  progress: drawProgress,
  passport: drawPassport,
};

/** Draws (or redraws into `reuse`) a card texture sized for a w x h world-unit card face. */
export function cardTexture(kind: CardKind, theme: ThemeName, w: number, h: number, quality: 'high' | 'low', reuse?: Texture | null): CanvasTexture {
  const scale = quality === 'high' ? 1 : 0.6;
  const W = Math.round(w * PX_PER_UNIT * scale);
  const H = Math.round(h * PX_PER_UNIT * scale);
  const existing = reuse instanceof CanvasTexture ? (reuse.image as HTMLCanvasElement) : null;
  const [c, ctx] = existing && existing.width === W && existing.height === H ? [existing, existing.getContext('2d')!] : canvas(W, H);
  DRAW[kind]({ ctx, W, H, k: W / 1040, pal: PALETTES[theme] });
  if (existing === c && reuse instanceof CanvasTexture) {
    reuse.needsUpdate = true;
    return reuse;
  }
  return texture(c);
}
