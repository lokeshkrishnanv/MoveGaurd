import * as THREE from 'three';
import { LABEL_FONTS, canvasTexture } from '../figures/labels';
import type { ModelQuality } from '../types';

/**
 * Procedural canvas textures of the Risk Passport (no image files, no network). Cached for the page
 * lifetime per quality and shared by every passport instance. Generic labels only: no personal data,
 * no scores, no claims.
 */

/** MoveGuard mark (packages/ui Logo, 32 x 32 viewBox): pivot, rest axis, angle arc, swinging line, node. */
function drawMark(ctx: CanvasRenderingContext2D, cx: number, cy: number, size: number, stroke: string, node: string, lineW = 2.2) {
  ctx.save();
  ctx.translate(cx - size / 2, cy - size / 2);
  ctx.scale(size / 32, size / 32);
  ctx.lineCap = 'round';
  ctx.strokeStyle = stroke;
  ctx.lineWidth = lineW;
  ctx.stroke(new Path2D('M10 4.5h12'));
  ctx.stroke(new Path2D('M16 4.5L23 24.5'));
  ctx.stroke(new Path2D('M16 13.5A9 9 0 0 0 18.97 12.99'));
  ctx.setLineDash([1.6, 2.4]);
  ctx.stroke(new Path2D('M16 8.5v18.5'));
  ctx.setLineDash([]);
  ctx.fillStyle = node;
  ctx.beginPath();
  ctx.arc(23, 24.5, 3.6, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

/** Deterministic pseudo-random sequence (same weave on every load). */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function weave(ctx: CanvasRenderingContext2D, w: number, h: number, base: string, light: string, dark: string, step: number) {
  ctx.fillStyle = base;
  ctx.fillRect(0, 0, w, h);
  const r = rng(7);
  ctx.globalAlpha = 0.5;
  for (let y = 0; y < h; y += step) {
    ctx.fillStyle = r() > 0.5 ? light : dark;
    ctx.fillRect(0, y, w, Math.max(1, step * (0.35 + 0.3 * r())));
  }
  ctx.globalAlpha = 0.42;
  for (let x = 0; x < w; x += step) {
    ctx.fillStyle = r() > 0.5 ? light : dark;
    ctx.fillRect(x, 0, Math.max(1, step * (0.3 + 0.3 * r())), h);
  }
  // Slubs: short thicker threads typical of linen.
  ctx.globalAlpha = 0.35;
  for (let i = 0; i < (w * h) / 900; i++) {
    ctx.fillStyle = r() > 0.5 ? light : dark;
    const horizontal = r() > 0.5;
    const len = step * (3 + 8 * r());
    const x = r() * w, y = r() * h;
    if (horizontal) ctx.fillRect(x, y, len, step * 0.6);
    else ctx.fillRect(x, y, step * 0.6, len);
  }
  ctx.globalAlpha = 1;
}

export interface PassportTextures {
  /** Cover colour with the foil mark (front) / plain (back). */
  coverFront: THREE.Texture | null;
  coverBack: THREE.Texture | null;
  /** Height maps (white = raised) for the weave and the embossed mark. */
  bumpFront: THREE.Texture | null;
  bumpBack: THREE.Texture | null;
  /** Printed page (anatomy look). */
  page: THREE.Texture | null;
  /** Emissive line art for the analysis look: cover mark and page data lines (white on black). */
  coverGlow: THREE.Texture | null;
  pageGlow: THREE.Texture | null;
  /** Analysis tile faces (white on black, emissive), one per assessment. */
  tiles: (THREE.Texture | null)[];
}

const LINEN = { base: '#2a2d4f', light: '#3b3f69', dark: '#1d1f3a' };
const INK = '#2b2a3a';
const PRINT = '#5f64b5';

function coverColour(ctx: CanvasRenderingContext2D, w: number, h: number, mark: boolean) {
  weave(ctx, w, h, LINEN.base, LINEN.light, LINEN.dark, Math.max(2, Math.round(w / 256)));
  if (!mark) return;
  // Pale pewter foil: the mark and a title rule.
  const m = w * 0.3;
  drawMark(ctx, w / 2, h * 0.36, m, '#c9cbe0', '#d9dbef', 2);
  ctx.fillStyle = '#c9cbe0';
  ctx.font = `600 ${Math.round(w * 0.045)}px ${LABEL_FONTS.mono}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RISK PASSPORT', w / 2, h * 0.58);
  ctx.fillRect(w * 0.38, h * 0.62, w * 0.24, Math.max(1, w * 0.003));
}

function coverBump(ctx: CanvasRenderingContext2D, w: number, h: number, mark: boolean) {
  weave(ctx, w, h, '#808080', '#a0a0a0', '#606060', Math.max(2, Math.round(w / 256)));
  if (!mark) return;
  ctx.filter = `blur(${Math.max(1, w / 400)}px)`;
  drawMark(ctx, w / 2, h * 0.36, w * 0.3, '#ffffff', '#ffffff', 2.4);
  ctx.fillStyle = '#ffffff';
  ctx.font = `700 ${Math.round(w * 0.045)}px ${LABEL_FONTS.mono}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RISK PASSPORT', w / 2, h * 0.58);
  ctx.filter = 'none';
}

/** Trend line points (0..1 page fractions inside the chart box): an illustrative, label-free curve. */
const TREND = [0.72, 0.58, 0.46, 0.34];

function pagePrint(ctx: CanvasRenderingContext2D, w: number, h: number, glow: boolean) {
  // The analysis look replaces the printed tiles with the 3D rising tiles.
  const ink = glow ? '#ffffff' : INK;
  const print = glow ? '#ffffff' : PRINT;
  const faint = glow ? 'rgba(255,255,255,0.35)' : 'rgba(43,42,58,0.28)';
  if (!glow) {
    ctx.fillStyle = '#f3eee2';
    ctx.fillRect(0, 0, w, h);
    const r = rng(11);
    ctx.globalAlpha = 0.05;
    for (let i = 0; i < 1400; i++) {
      ctx.fillStyle = r() > 0.5 ? '#8a7f6a' : '#ffffff';
      ctx.fillRect(r() * w, r() * h, 1 + r() * 3, 1);
    }
    ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);
  }
  const u = w / 100;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  // Header.
  ctx.fillStyle = ink;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.font = `600 ${Math.round(3.4 * u)}px ${LABEL_FONTS.mono}`;
  ctx.fillText('RISK PASSPORT', 8 * u, 11 * u);
  ctx.textAlign = 'right';
  ctx.font = `500 ${Math.round(2.8 * u)}px ${LABEL_FONTS.mono}`;
  ctx.fillText('MOVEMENT RECORD', 92 * u, 11 * u);
  ctx.fillStyle = faint;
  ctx.fillRect(8 * u, 14 * u, 84 * u, Math.max(1, 0.25 * u));
  // Left column: the mark and form rules (generic, no personal data).
  drawMark(ctx, 20 * u, 30 * u, 18 * u, ink, print, 2.2);
  ctx.textAlign = 'left';
  ctx.fillStyle = ink;
  ctx.font = `600 ${Math.round(2.6 * u)}px ${LABEL_FONTS.mono}`;
  ctx.fillText('PROFILE', 8 * u, 48 * u);
  ctx.fillStyle = faint;
  for (let i = 0; i < 4; i++) ctx.fillRect(8 * u, (54 + i * 7) * u, (28 - (i % 2) * 8) * u, Math.max(1, 0.25 * u));
  // Right column: trend chart.
  const cx0 = 48 * u, cx1 = 92 * u, cy0 = 22 * u, cy1 = 62 * u;
  ctx.fillStyle = ink;
  ctx.font = `600 ${Math.round(2.6 * u)}px ${LABEL_FONTS.mono}`;
  ctx.fillText('TREND', cx0, cy0 - 1.5 * u);
  ctx.strokeStyle = faint;
  ctx.lineWidth = Math.max(1, 0.25 * u);
  for (let i = 0; i <= 3; i++) {
    const y = cy0 + 3 * u + ((cy1 - cy0 - 3 * u) * i) / 3;
    ctx.beginPath();
    ctx.moveTo(cx0, y);
    ctx.lineTo(cx1, y);
    ctx.stroke();
  }
  const px = (i: number) => cx0 + 4 * u + ((cx1 - cx0 - 8 * u) * i) / (TREND.length - 1);
  const py = (v: number) => cy0 + 3 * u + (cy1 - cy0 - 3 * u) * v;
  ctx.strokeStyle = print;
  ctx.lineWidth = glow ? 0.9 * u : 0.7 * u;
  ctx.beginPath();
  TREND.forEach((v, i) => (i === 0 ? ctx.moveTo(px(i), py(v)) : ctx.lineTo(px(i), py(v))));
  ctx.stroke();
  ctx.fillStyle = print;
  TREND.forEach((v, i) => {
    ctx.beginPath();
    ctx.arc(px(i), py(v), 1.3 * u, 0, Math.PI * 2);
    ctx.fill();
  });
  ctx.fillStyle = ink;
  ctx.textAlign = 'center';
  ctx.font = `500 ${Math.round(2.4 * u)}px ${LABEL_FONTS.mono}`;
  TREND.forEach((_, i) => ctx.fillText(String(i + 1), px(i), cy1 + 4 * u));
  // Assessment tiles (2 x 2).
  for (let i = 0; i < (glow ? 0 : 4); i++) {
    const tx = cx0 + (i % 2) * 23 * u;
    const ty = 72 * u + Math.floor(i / 2) * 17 * u;
    ctx.strokeStyle = glow ? 'rgba(255,255,255,0.8)' : 'rgba(43,42,58,0.45)';
    ctx.lineWidth = Math.max(1, 0.3 * u);
    ctx.strokeRect(tx, ty, 21 * u, 14 * u);
    ctx.fillStyle = ink;
    ctx.textAlign = 'left';
    ctx.font = `600 ${Math.round(2.1 * u)}px ${LABEL_FONTS.mono}`;
    ctx.fillText(`ASSESSMENT ${i + 1}`, tx + 2 * u, ty + 4.6 * u);
    ctx.fillStyle = faint;
    ctx.fillRect(tx + 2 * u, ty + 8 * u, 17 * u, 1.4 * u);
    ctx.fillStyle = print;
    ctx.fillRect(tx + 2 * u, ty + 8 * u, (6 + 3 * i) * u, 1.4 * u);
  }
}

function coverGlow(ctx: CanvasRenderingContext2D, w: number, h: number) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  drawMark(ctx, w / 2, h * 0.36, w * 0.3, '#ffffff', '#ffffff', 1.6);
  ctx.fillStyle = '#ffffff';
  ctx.font = `600 ${Math.round(w * 0.045)}px ${LABEL_FONTS.mono}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText('RISK PASSPORT', w / 2, h * 0.58);
  ctx.globalAlpha = 0.5;
  ctx.fillRect(w * 0.08, h * 0.92, w * 0.84, Math.max(1, w * 0.002));
  ctx.globalAlpha = 1;
}

function tileFace(ctx: CanvasRenderingContext2D, w: number, h: number, i: number) {
  ctx.fillStyle = '#000000';
  ctx.fillRect(0, 0, w, h);
  const u = w / 100;
  ctx.strokeStyle = 'rgba(255,255,255,0.7)';
  ctx.lineWidth = Math.max(1, 0.8 * u);
  ctx.strokeRect(1.5 * u, 1.5 * u, w - 3 * u, h - 3 * u);
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.font = `600 ${Math.round(9 * u)}px ${LABEL_FONTS.mono}`;
  ctx.fillText(`ASSESSMENT ${i + 1}`, 8 * u, h * 0.36);
  ctx.globalAlpha = 0.3;
  ctx.fillRect(8 * u, h * 0.66, 84 * u, 4 * u);
  ctx.globalAlpha = 1;
  ctx.fillRect(8 * u, h * 0.66, (30 + 16 * i) * u, 4 * u);
}

const cache = new Map<ModelQuality, PassportTextures>();

export function getPassportTextures(quality: ModelQuality): PassportTextures {
  let t = cache.get(quality);
  if (t) return t;
  const hi = quality === 'high';
  const cw = hi ? 1024 : 512;
  const ch = Math.round(cw * 1.44);
  const pw = hi ? 1024 : 512;
  const ph = Math.round(pw * 1.42);
  t = {
    coverFront: canvasTexture(cw, ch, (c, w, h) => coverColour(c, w, h, true)),
    coverBack: canvasTexture(cw / 2, ch / 2, (c, w, h) => coverColour(c, w, h, false)),
    bumpFront: canvasTexture(cw, ch, (c, w, h) => coverBump(c, w, h, true), false),
    bumpBack: canvasTexture(cw / 2, ch / 2, (c, w, h) => coverBump(c, w, h, false), false),
    page: canvasTexture(pw, ph, (c, w, h) => pagePrint(c, w, h, false)),
    coverGlow: canvasTexture(cw / 2, ch / 2, coverGlow),
    pageGlow: canvasTexture(pw, ph, (c, w, h) => pagePrint(c, w, h, true)),
    tiles: [0, 1, 2, 3].map((i) => canvasTexture(hi ? 512 : 256, hi ? 256 : 128, (c, w, h) => tileFace(c, w, h, i))),
  };
  cache.set(quality, t);
  return t;
}
