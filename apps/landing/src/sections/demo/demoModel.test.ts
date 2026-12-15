import { describe, expect, it } from 'vitest';
import { computeDemo, DEMO_SCENARIOS, frameAt, kneeInAngle, metric } from './demoModel';

const hasTag = (id: string, tag: string, side?: string) =>
  computeDemo(id as never).risk.tags.some((t) => t.id === tag && (side === undefined || t.side === side));

describe('product demo model (real core pipeline on simulated sessions)', () => {
  it('scores every scenario with the development heuristic and a usable confidence', () => {
    for (const s of DEMO_SCENARIOS) {
      const r = computeDemo(s.id);
      if (process.env.MG_DEMO_DEBUG) {
        console.log(s.id, r.risk.status, r.risk.score, r.risk.category, r.risk.confidenceLevel, r.risk.confidence.toFixed(2),
          r.risk.tags.map((t) => `${t.id}:${t.side ?? '-'}:${t.severity.toFixed(2)}`).join(' '),
          JSON.stringify(r.measurements.map((m) => [m.id, m.left ?? m.value, m.right ?? ''])),
          r.replay.keyFrames.map((k) => k.label).join(' | '));
      }
      expect(r.risk.source).toBe('heuristic-dev');
      expect(r.risk.status).toBe('scored');
      expect(r.risk.confidenceLevel).not.toBe('low');
      expect(r.replay.landmarks.length).toBeGreaterThan(30);
      expect(r.series.t.length).toBe(r.replay.t.length);
    }
  });

  it('separates the scenarios the way their names promise', () => {
    expect(hasTag('controlled', 'knee_valgus')).toBe(false);
    expect(hasTag('controlled', 'stiff_landing')).toBe(false);
    expect(hasTag('knee-in', 'knee_valgus', 'right')).toBe(true);
    expect(hasTag('knee-in', 'knee_valgus', 'left')).toBe(false);
    expect(hasTag('stiff', 'stiff_landing')).toBe(true);
    const fatigue = computeDemo('fatigue');
    expect(metric(fatigue.features, 'form_drift_knee_in')?.value ?? 0).toBeGreaterThan(2);
    expect(computeDemo('controlled').risk.score!).toBeLessThan(computeDemo('knee-in').risk.score!);
  });

  it('memoises per scenario', () => {
    expect(computeDemo('stiff')).toBe(computeDemo('stiff'));
  });

  it('computes the signed knee-in angle (positive = inward)', () => {
    const flat = new Array(132).fill(0);
    const set = (i: number, x: number, y: number) => {
      flat[i * 4] = x;
      flat[i * 4 + 1] = y;
      flat[i * 4 + 3] = 1;
    };
    // Person faces the camera: their left hip (23) is at larger image x.
    set(23, 0.55, 0.5); set(24, 0.45, 0.5);
    set(25, 0.53, 0.7); set(27, 0.55, 0.9); // left knee pulled toward the midline
    set(26, 0.45, 0.7); set(28, 0.45, 0.9); // right leg straight
    expect(kneeInAngle(flat, 'left', 1, 1)!).toBeGreaterThan(5);
    expect(Math.abs(kneeInAngle(flat, 'right', 1, 1)!)).toBeLessThan(0.01);
    set(25, 0.57, 0.7); // knee pushed outward
    expect(kneeInAngle(flat, 'left', 1, 1)!).toBeLessThan(-5);
    expect(kneeInAngle(null, 'left', 1, 1)).toBeNull();
  });

  it('finds the replay frame nearest to a time', () => {
    const r = computeDemo('controlled');
    const k = r.replay.keyFrames[0]!;
    expect(Math.abs(r.replay.t[frameAt(r.replay, k.t)]! - k.t)).toBeLessThanOrEqual(1000 / r.replay.fps);
  });
});
