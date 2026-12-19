import { describe, expect, it } from 'vitest';
import { Matrix4, Quaternion, Vector3 } from 'three';
import { CARD_PARTS, PART_FACE, PART_IDS, PARTS, PHONE, sceneAt, writePoints, type SceneState } from './sceneAt';
import { PIPELINE_AT, STAGES, pipelineCount, stageAt } from './stages';
import { buildPointLayout, exampleSkeleton, particlesPerBone } from './skeleton';
import { dist3 } from './math';

const samples = (n: number) => Array.from({ length: n + 1 }, (_, i) => i / n);

describe('stage boundaries', () => {
  it('maps progress to the four stages (boundaries belong to the later stage)', () => {
    expect(stageAt(0)).toBe(0);
    expect(stageAt(0.1799)).toBe(0);
    expect(stageAt(0.18)).toBe(1);
    expect(stageAt(0.4499)).toBe(1);
    expect(stageAt(0.45)).toBe(2);
    expect(stageAt(0.7499)).toBe(2);
    expect(stageAt(0.75)).toBe(3);
    expect(stageAt(1)).toBe(3);
    for (const s of STAGES) {
      expect(sceneAt(s.keyP).stage).toBe(s.index);
      expect(s.keyP).toBeGreaterThanOrEqual(s.from);
      expect(s.keyP).toBeLessThanOrEqual(s.to);
    }
  });

  it('clamps out-of-range and invalid progress', () => {
    expect(sceneAt(-1).p).toBe(0);
    expect(sceneAt(2).p).toBe(1);
    expect(sceneAt(Number.NaN).p).toBe(0);
    expect(sceneAt(-1)).toEqual(sceneAt(0));
    expect(sceneAt(7)).toEqual(sceneAt(1));
  });

  it('shows the right content in each stage', () => {
    const s0 = sceneAt(0);
    expect(s0.explode).toBe(0);
    expect(s0.rays).toBe(0);
    expect(s0.skeleton.points).toBe(0);
    expect(Object.values(s0.labels).every((l) => l.opacity === 0)).toBe(true);

    const s1 = sceneAt(STAGES[1]!.keyP);
    expect(s1.explode).toBeCloseTo(1, 5);
    for (const id of ['lens', 'assembly', 'sensor', 'processing', 'casing', 'electronics'] as const) expect(s1.labels[id].opacity).toBeCloseTo(1, 5);
    expect(s1.labels.landmarks.opacity).toBe(0);

    const s2 = sceneAt(STAGES[2]!.keyP);
    expect(s2.explode).toBe(0);
    expect(s2.skeleton.lift).toBe(1);
    expect(s2.skeleton.bones).toBe(1);
    expect(s2.skeleton.features).toBe(1);
    expect(s2.parts.board.morph).toBe(1);
    expect(s2.parts.battery.morph).toBe(1);
    expect(s2.parts.soc.opacity).toBe(0);
    expect(s2.pipeline).toBe(6);
    expect(s2.labels.landmarks.opacity).toBe(1);

    const s3 = sceneAt(1);
    for (const id of CARD_PARTS) expect(s3.parts[id].morph).toBe(1);
    expect(s3.connectors).toBe(1);
    expect(s3.miniFigure).toBe(1);
    expect(s3.exerciseSwap).toBe(1);
    expect(s3.pipelineOpacity).toBe(0);
    // The final composition keeps one readable measurement (the stage-3 labels are gone).
    expect(s3.labels.measures.opacity).toBe(1);
    expect(Object.entries(s3.labels).every(([id, l]) => id === 'measures' || l.opacity === 0)).toBe(true);
    expect(s2.labels.measures.opacity).toBe(0);
    expect(s1.labels.measures.opacity).toBe(0);
  });

  it('reveals pipeline steps in order', () => {
    expect(pipelineCount(PIPELINE_AT[0]! - 1e-4)).toBe(0);
    PIPELINE_AT.forEach((at, i) => expect(pipelineCount(at)).toBe(i + 1));
    let prev = 0;
    for (const p of samples(400)) {
      const n = sceneAt(p).pipeline;
      expect(n).toBeGreaterThanOrEqual(prev);
      prev = n;
    }
  });
});

describe('determinism and reversibility', () => {
  it('returns identical states for the same progress, whatever was computed before', () => {
    const a = sceneAt(0.37);
    sceneAt(0.9);
    sceneAt(0.1, { aspect: 0.6 });
    const b = sceneAt(0.37);
    expect(b).toEqual(a);
  });

  it('scrolling backwards retraces the forward path exactly', () => {
    const ps = samples(120);
    const forward = new Map<number, SceneState>();
    for (const p of ps) forward.set(p, sceneAt(p));
    for (const p of [...ps].reverse()) expect(sceneAt(p)).toEqual(forward.get(p));
  });
});

describe('camera path', () => {
  for (const aspect of [1.0, 1.6, 0.6]) {
    it(`is monotonic and continuous (aspect ${aspect})`, () => {
      let prev = sceneAt(0, { aspect });
      let maxStep = 0;
      for (const p of samples(2000).slice(1)) {
        const s = sceneAt(p, { aspect });
        expect(s.camera.s).toBeGreaterThanOrEqual(prev.camera.s - 1e-12);
        maxStep = Math.max(maxStep, dist3(s.camera.pos, prev.camera.pos), dist3(s.camera.target, prev.camera.target));
        prev = s;
      }
      expect(maxStep).toBeLessThan(0.08);
    });
  }
});

describe('objects move continuously', () => {
  it('has no jumps in part transforms, opacity or labels', () => {
    let prev = sceneAt(0);
    for (const p of samples(2000).slice(1)) {
      const s = sceneAt(p);
      for (const id of PART_IDS) {
        const a = prev.parts[id];
        const b = s.parts[id];
        expect(dist3(a.pos, b.pos)).toBeLessThan(0.06);
        expect(Math.abs(a.opacity - b.opacity)).toBeLessThan(0.08);
        expect(Math.abs(a.morph - b.morph)).toBeLessThan(0.08);
        const qa = new Quaternion(...a.quat);
        const qb = new Quaternion(...b.quat);
        expect(qa.angleTo(qb)).toBeLessThan(0.08);
      }
      for (const key of Object.keys(s.labels) as (keyof SceneState['labels'])[]) {
        expect(Math.abs(s.labels[key].opacity - prev.labels[key].opacity)).toBeLessThan(0.15);
      }
      prev = s;
    }
  });

  it('keeps every part on screen-sized coordinates (no stray objects)', () => {
    for (const p of samples(200)) {
      const s = sceneAt(p);
      for (const id of PART_IDS) for (const c of s.parts[id].pos) expect(Math.abs(c)).toBeLessThan(4);
    }
  });
});

describe('layouts', () => {
  it('uses the compact layout for portrait canvases', () => {
    expect(sceneAt(0.5, { aspect: 0.6 }).layout).toBe('compact');
    expect(sceneAt(0.5, { aspect: 1.5 }).layout).toBe('wide');
    expect(sceneAt(0.5, { aspect: 1.5, compact: true }).layout).toBe('compact');
  });

  it('frames the final composition further away on narrow canvases', () => {
    const wide = sceneAt(1, { aspect: 1.6 });
    const square = sceneAt(1, { aspect: 1.0 });
    expect(dist3(square.camera.pos, square.camera.target)).toBeGreaterThan(dist3(wide.camera.pos, wide.camera.target));
  });
});

describe('sensor points', () => {
  const model = exampleSkeleton();
  const layout = buildPointLayout(model, particlesPerBone('high'));
  const pos = new Float32Array(layout.count * 3);
  const size = new Float32Array(layout.count);

  it('builds 33 landmarks plus bone particles', () => {
    expect(layout.isLandmark.reduce((a, b) => a + b, 0)).toBe(33);
    expect(layout.count).toBe(33 + 35 * particlesPerBone('high'));
    expect(model.kneeFlexion.left).toBeGreaterThan(40);
    expect(model.kneeFlexion.right).toBeGreaterThan(40);
  });

  it('are hidden before the sensor lights up', () => {
    writePoints(sceneAt(0.3), layout, pos, size);
    expect(Math.max(...size)).toBe(0);
  });

  it('land exactly on the skeleton once assembled', () => {
    const s = sceneAt(0.73);
    writePoints(s, layout, pos, size);
    const m = new Matrix4().compose(new Vector3(...s.skeleton.pose.pos), new Quaternion(...s.skeleton.pose.quat), new Vector3(...s.skeleton.pose.scale));
    for (let i = 0; i < layout.count; i++) {
      const t = new Vector3(layout.targets[i * 3]!, layout.targets[i * 3 + 1]!, layout.targets[i * 3 + 2]!).applyMatrix4(m);
      expect(Math.hypot(pos[i * 3]! - t.x, pos[i * 3 + 1]! - t.y, pos[i * 3 + 2]! - t.z)).toBeLessThan(1e-4);
      expect(size[i]).toBeCloseTo(layout.isLandmark[i] ? 1 : 0, 5);
    }
  });

  it('move continuously while they fly', () => {
    const prevPos = new Float32Array(layout.count * 3);
    writePoints(sceneAt(0.48), layout, prevPos, size);
    for (const p of samples(600).filter((q) => q > 0.48 && q < 0.66)) {
      writePoints(sceneAt(p), layout, pos, size);
      for (let i = 0; i < pos.length; i++) expect(Math.abs(pos[i]! - prevPos[i]!)).toBeLessThan(0.12);
      prevPos.set(pos);
    }
  });
});

describe('stage 4 hand-over', () => {
  /** World point -> device-local coordinates (inverse device pose). */
  const toDevice = (s: SceneState, world: readonly [number, number, number]) => {
    const m = new Matrix4().compose(new Vector3(...s.device.pos), new Quaternion(...s.device.quat), new Vector3(...s.device.scale));
    return new Vector3(...world).applyMatrix4(m.invert());
  };

  for (const compact of [false, true]) {
    it(`${compact ? 'compact' : 'wide'}: the flex cables leave behind the display, never across the screen`, () => {
      const halfW = PART_FACE.flex[0] / 2;
      const displayBack = PARTS.display.home[2];
      let checked = 0;
      for (const p of samples(800).filter((q) => q >= 0.74 && q <= 0.9)) {
        const s = sceneAt(p, { compact });
        const local = toDevice(s, s.parts.flex.pos);
        // While any of it is within the phone's outline, it must be behind the display.
        if (Math.abs(local.x) - halfW < PHONE.w / 2 && Math.abs(local.y) - PART_FACE.flex[1] / 2 < PHONE.h / 2) {
          expect(local.z, `p=${p.toFixed(4)}`).toBeLessThan(displayBack);
          checked++;
        }
      }
      expect(checked).toBeGreaterThan(10);
    });
  }
});
