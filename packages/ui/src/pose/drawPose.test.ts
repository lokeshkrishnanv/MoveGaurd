import { POSE_CONNECTIONS } from '@moveguard/core';
import { describe, expect, it } from 'vitest';
import { drawPose, POSE_BONES, projectLandmarks } from './drawPose';
import { computeFit, projectPoint, unprojectPoint } from './geometry';
import { createRecordingContext, standingPose, standingPoseFlat } from './test-helpers';
import { DEFAULT_POSE_COLORS, resolveThemeColors } from './themeColors';
import type { DrawPoseOptions } from './types';

const colors = { ...DEFAULT_POSE_COLORS, bone: 'BONE', left: 'LEFT', right: 'RIGHT', highlight: 'HIGHLIGHT', joint: 'JOINT' };
const base: DrawPoseOptions = {
  rect: { x: 0, y: 0, width: 400, height: 300 },
  source: { width: 640, height: 480 },
  colors,
};

describe('drawPose', () => {
  it('draws nothing for null input or fewer than 33 landmarks', () => {
    const rec = createRecordingContext();
    drawPose(rec.ctx, null, base);
    drawPose(rec.ctx, standingPose().slice(0, 20), base);
    drawPose(rec.ctx, [0.1, 0.2, 0, 1], base);
    expect(rec.calls).toHaveLength(0);
  });

  it('draws every skeleton connection once, batched by colour', () => {
    const rec = createRecordingContext();
    drawPose(rec.ctx, standingPose(), base);
    const boneLines = rec.methods('lineTo');
    expect(boneLines).toHaveLength(POSE_CONNECTIONS.length);
    // One stroke per colour/detail group, not one per bone.
    const strokes = rec.methods('stroke');
    expect(strokes.length).toBeLessThan(POSE_CONNECTIONS.length / 2);
    const strokeColours = new Set(strokes.map((c) => c.state.strokeStyle));
    expect(strokeColours).toEqual(new Set(['BONE', 'LEFT', 'RIGHT', 'JOINT']));
    expect(rec.calls[0].name).toBe('save');
    expect(rec.calls[rec.calls.length - 1].name).toBe('restore');
  });

  it('skips face and hand detail when detail is false', () => {
    const rec = createRecordingContext();
    drawPose(rec.ctx, standingPose(), { ...base, detail: false });
    const detailBones = POSE_BONES.filter((b) => b.detail).length;
    expect(detailBones).toBeGreaterThan(0);
    expect(rec.methods('lineTo')).toHaveLength(POSE_CONNECTIONS.length - detailBones);
  });

  it('accepts the flat 132-number replay format', () => {
    const a = createRecordingContext();
    const b = createRecordingContext();
    drawPose(a.ctx, standingPose(), base);
    drawPose(b.ctx, standingPoseFlat(), base);
    expect(b.methods('lineTo').map((c) => c.args)).toEqual(a.methods('lineTo').map((c) => c.args));
  });

  it('fits with contain and cover and mirrors x', () => {
    const pose = standingPose();
    const contain = projectLandmarks(pose, { rect: { x: 0, y: 0, width: 200, height: 200 }, source: { width: 640, height: 480 } });
    // contain: scale 200/640, drawn height 150, centred vertically (offset 25)
    expect(contain![0].x).toBeCloseTo(100);
    expect(contain![0].y).toBeCloseTo(25 + 0.16 * 150);
    const cover = projectLandmarks(pose, { rect: { x: 0, y: 0, width: 200, height: 200 }, source: { width: 640, height: 480 }, fit: 'cover' });
    // cover: scale 200/480, drawn width ≈ 266.7, offset x ≈ −33.3
    expect(cover![11].x).toBeCloseTo(-33.333 + 0.59 * 266.667, 1);
    const mirrored = projectLandmarks(pose, { rect: { x: 0, y: 0, width: 200, height: 200 }, source: { width: 640, height: 480 }, mirrored: true });
    expect(mirrored![11].x).toBeCloseTo(200 - contain![11].x);
    expect(mirrored![11].y).toBeCloseTo(contain![11].y);
  });

  it('round-trips through project/unproject', () => {
    const fit = computeFit({ width: 1280, height: 720 }, { x: 10, y: 20, width: 300, height: 400 }, 'cover');
    const p = projectPoint(0.3, 0.7, fit, true);
    const back = unprojectPoint(p.x, p.y, fit, true);
    expect(back.x).toBeCloseTo(0.3);
    expect(back.y).toBeCloseTo(0.7);
  });

  it('clips to the rect in cover mode', () => {
    const rec = createRecordingContext();
    drawPose(rec.ctx, standingPose(), { ...base, fit: 'cover' });
    expect(rec.methods('clip')).toHaveLength(1);
    const plain = createRecordingContext();
    drawPose(plain.ctx, standingPose(), base);
    expect(plain.methods('clip')).toHaveLength(0);
  });

  it('draws low-visibility landmarks hollow, faded and dashed', () => {
    const pose = standingPose();
    pose[25] = { ...pose[25], visibility: 0.1 }; // left knee
    const rec = createRecordingContext();
    drawPose(rec.ctx, pose, base);
    const fadedStrokes = rec.methods('stroke').filter((c) => (c.state.globalAlpha as number) < 1);
    expect(fadedStrokes.length).toBeGreaterThanOrEqual(2); // faded bones + hollow joint ring
    const fadedBone = fadedStrokes.find((c) => Array.isArray(c.state.lineDash) && (c.state.lineDash as number[]).length > 0);
    expect(fadedBone?.state.strokeStyle).toBe('LEFT');
    // The faded joint pass is stroked but never filled.
    const fills = rec.methods('fill');
    expect(fills.every((c) => (c.state.globalAlpha as number) === 1)).toBe(true);
  });

  it('rings highlighted joints in the highlight colour', () => {
    const rec = createRecordingContext();
    drawPose(rec.ctx, standingPose(), { ...base, highlight: [25], annotations: [{ kind: 'highlight', landmarks: [26] }] });
    const ring = rec.methods('stroke').find((c) => c.state.strokeStyle === 'HIGHLIGHT');
    expect(ring).toBeDefined();
    const ringArcs = rec.calls.filter((c, i) => c.name === 'arc' && rec.calls.slice(i).find((n) => n.name === 'stroke')?.state.strokeStyle === 'HIGHLIGHT');
    expect(ringArcs.length).toBeGreaterThanOrEqual(2);
  });

  it('draws angle arcs with a mono degree label, alignment lines and labels', () => {
    const pose = standingPose();
    pose[25] = { ...pose[25], x: pose[25].x - 0.03 }; // bend the left knee inward
    const rec = createRecordingContext();
    drawPose(rec.ctx, pose, {
      ...base,
      annotations: [
        { kind: 'angle', vertex: 25, from: 23, to: 27 },
        { kind: 'angle', vertex: 26, from: 24, to: 28, label: '14° in' },
        { kind: 'line', points: [23, 25, 27], extend: 20 },
        { kind: 'label', landmark: 25, text: 'L knee' },
        { kind: 'guide', y: 0.93, label: 'Floor' },
      ],
    });
    const texts = rec.methods('fillText').map((c) => c.args[0]);
    expect(texts.some((t) => /^\d+°$/.test(String(t)))).toBe(true);
    expect(texts).toContain('14° in');
    expect(texts).toContain('L knee');
    expect(texts).toContain('Floor');
    const fonts = rec.methods('fillText').map((c) => String(c.state.font));
    expect(fonts.every((f) => f.includes(colors.font))).toBe(true);
    const dashed = rec.methods('stroke').filter((c) => c.state.strokeStyle === 'HIGHLIGHT' && (c.state.lineDash as number[] | undefined)?.length);
    expect(dashed.length).toBeGreaterThanOrEqual(1);
  });

  it('ignores annotations that reference missing landmarks', () => {
    const pose = standingPose();
    pose[27] = { ...pose[27], x: Number.NaN };
    const rec = createRecordingContext();
    expect(() =>
      drawPose(rec.ctx, pose, { ...base, annotations: [{ kind: 'angle', vertex: 25, from: 23, to: 27 }, { kind: 'label', landmark: 99, text: 'x' }] }),
    ).not.toThrow();
    expect(rec.methods('fillText')).toHaveLength(0);
  });

  it('colours every bone with the bone colour when side colouring is off', () => {
    const rec = createRecordingContext();
    drawPose(rec.ctx, standingPose(), { ...base, sideColoring: false });
    const colours = new Set(rec.methods('stroke').map((c) => c.state.strokeStyle));
    expect(colours).toEqual(new Set(['BONE', 'JOINT']));
  });

  it('stays well under 1 ms per frame', () => {
    const noop = () => undefined;
    const ctx = new Proxy({}, { get: (_t, p) => (p === 'measureText' ? () => ({ width: 30 }) : noop), set: () => true }) as unknown as CanvasRenderingContext2D;
    const frame = standingPoseFlat();
    const options: DrawPoseOptions = {
      ...base,
      highlight: [25, 26],
      annotations: [
        { kind: 'angle', vertex: 25, from: 23, to: 27 },
        { kind: 'line', points: [23, 25, 27] },
      ],
    };
    for (let i = 0; i < 50; i++) drawPose(ctx, frame, options);
    const runs = 500;
    const start = performance.now();
    for (let i = 0; i < runs; i++) drawPose(ctx, frame, options);
    const perFrame = (performance.now() - start) / runs;
    expect(perFrame).toBeLessThan(1);
  });
});

describe('resolveThemeColors', () => {
  it('reads CSS custom properties and applies overrides', () => {
    const el = document.createElement('div');
    el.style.setProperty('--mg-bone', '#123456');
    el.style.setProperty('--mg-left', ' #abcdef ');
    document.body.appendChild(el);
    const resolved = resolveThemeColors(el, { highlight: 'orange' });
    expect(resolved.bone).toBe('#123456');
    expect(resolved.left).toBe('#abcdef');
    expect(resolved.highlight).toBe('orange');
    expect(resolved.right).toBe(DEFAULT_POSE_COLORS.right);
    el.remove();
  });

  it('falls back to defaults without an element', () => {
    expect(resolveThemeColors(null)).toEqual(DEFAULT_POSE_COLORS);
  });
});
