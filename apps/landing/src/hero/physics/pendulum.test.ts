import { describe, expect, it } from 'vitest';
import { MAX_FRAME, Pendulum, STEP, gravityForPeriod, smallAnglePeriod } from './pendulum';
import { DRAG_DRIVE, SwingController } from './swing';

/** Times of downward zero crossings of theta (linear interpolation between steps). */
function crossings(p: Pendulum, seconds: number): number[] {
  const out: number[] = [];
  let prev = p.state.theta;
  const n = Math.round(seconds / STEP);
  for (let i = 0; i < n; i++) {
    p.step(STEP);
    const cur = p.state.theta;
    if (prev > 0 && cur <= 0) out.push(p.time - STEP * (cur / (cur - prev)));
    prev = cur;
  }
  return out;
}

describe('Pendulum', () => {
  it('has a small-angle period of 2π√(L/g) within 3%', () => {
    for (const [length, gravity] of [
      [1, 9.81],
      [15.9, 109],
      [2.4, 16],
    ] as const) {
      const p = new Pendulum({ length, gravity, damping: 0 }, { theta: 0.05, omega: 0, phi: 0, phiDot: 0, psi: 0, psiDot: 0 });
      const t = crossings(p, smallAnglePeriod({ length, gravity }) * 6);
      expect(t.length).toBeGreaterThanOrEqual(4);
      const measured = (t[t.length - 1]! - t[0]!) / (t.length - 1);
      const expected = smallAnglePeriod({ length, gravity });
      expect(Math.abs(measured - expected) / expected).toBeLessThan(0.03);
    }
  });

  it('gravityForPeriod produces the requested period', () => {
    const g = gravityForPeriod(15.9, 2.4);
    expect(smallAnglePeriod({ length: 15.9, gravity: g })).toBeCloseTo(2.4, 6);
  });

  it('loses energy monotonically when damped', () => {
    const p = new Pendulum({ length: 2, gravity: 13, damping: 0.07 }, { theta: 0.5, omega: 0, phi: 0.05, phiDot: 0, psi: 0, psiDot: 0 });
    let last = p.energy();
    const start = last;
    for (let i = 0; i < 40; i++) {
      for (let j = 0; j < 24; j++) p.step(STEP);
      const e = p.energy();
      expect(e).toBeLessThanOrEqual(last + 1e-12);
      last = e;
    }
    expect(last).toBeLessThan(start * 0.5);
  });

  it('conserves energy without damping (integrator check)', () => {
    const p = new Pendulum({ length: 2, gravity: 13, damping: 0, depthDamping: 0 }, { theta: 0.6, omega: 0, phi: 0, phiDot: 0, psi: 0, psiDot: 0 });
    const e0 = p.energy();
    p.advance(MAX_FRAME);
    for (let i = 0; i < 600; i++) p.step(STEP);
    expect(Math.abs(p.energy() - e0) / e0).toBeLessThan(1e-4);
  });

  it('stays stable and bounded with huge frame gaps', () => {
    const p = new Pendulum({ length: 2, gravity: 13 }, { theta: 0.4, omega: 1, phi: 0, phiDot: 0, psi: 0.2, psiDot: 0 });
    const steps = p.advance(30);
    expect(steps).toBe(Math.floor(MAX_FRAME / STEP + 1e-9));
    for (let i = 0; i < 200; i++) p.advance(i % 7 === 0 ? 5 : 1 / 60);
    for (const v of Object.values(p.state)) expect(Number.isFinite(v)).toBe(true);
    expect(Math.abs(p.state.theta)).toBeLessThan(0.5);
    expect(p.advance(NaN)).toBe(0);
    expect(p.advance(-1)).toBe(0);
  });

  it('answers impulses in proportion to 1 / inertia', () => {
    const light = new Pendulum({ inertia: 0.7 });
    const heavy = new Pendulum({ inertia: 1.4 });
    light.impulse(1);
    heavy.impulse(1);
    expect(light.state.omega).toBeCloseTo(1 / 0.7, 9);
    expect(heavy.state.omega).toBeCloseTo(1 / 1.4, 9);
  });

  it('twists in response to the swing and lets the twist decay', () => {
    const p = new Pendulum({ length: 2, gravity: 13 });
    p.impulse(1.2, 0.5);
    let peak = 0;
    for (let i = 0; i < 240 * 2; i++) {
      p.step(STEP);
      peak = Math.max(peak, Math.abs(p.state.psi));
    }
    expect(peak).toBeGreaterThan(0.02);
    for (let i = 0; i < 240 * 30; i++) p.step(STEP);
    expect(Math.abs(p.state.psi)).toBeLessThan(peak * 0.1);
  });

  it('bounds and decays the cursor influence', () => {
    const p = new Pendulum({ length: 2, gravity: 13 });
    p.pushCursor(100);
    for (let i = 0; i < 240; i++) p.step(STEP);
    // CURSOR_MAX for ~CURSOR_TAU seconds can only add a small velocity.
    expect(Math.abs(p.state.omega)).toBeLessThan(0.4);
    expect(Math.abs(p.state.theta)).toBeLessThan(0.2);
  });
});

describe('SwingController', () => {
  const params = { length: 2, gravity: gravityForPeriod(2, 2.4) };

  it('follows a drag and keeps the measured velocity on release', () => {
    const c = new SwingController({ params });
    c.grab(0);
    for (let i = 0; i < 60; i++) {
      c.drag(-0.5 * Math.sin((i / 60) * Math.PI * 0.5));
      c.update(1 / 60);
    }
    expect(c.pendulum.state.theta).toBeLessThan(-0.3);
    const before = { ...c.pendulum.state };
    expect(Math.abs(before.omega)).toBeGreaterThan(0.05);
    c.release();
    expect(c.pendulum.activeDrive).toBeNull();
    expect(c.pendulum.state.omega).toBe(before.omega);
    expect(c.pendulum.state.theta).toBe(before.theta);
    // Momentum carries it on, then gravity brings it back through rest.
    let crossed = false;
    for (let i = 0; i < 240 * 3; i++) {
      c.update(STEP);
      if (c.pendulum.state.theta > 0) crossed = true;
    }
    expect(crossed).toBe(true);
  });

  it('tracks the drag target closely', () => {
    const c = new SwingController({ params });
    c.grab(-0.4);
    for (let i = 0; i < 120; i++) c.update(1 / 60);
    expect(c.pendulum.state.theta).toBeCloseTo(-0.4, 1);
    expect(DRAG_DRIVE.frequency).toBeGreaterThan(10);
  });

  it('push gives roughly the requested first excursion', () => {
    const c = new SwingController({ params: { ...params, inertia: 1 } });
    c.push(-1, 0.3);
    let min = 0;
    for (let i = 0; i < 240 * 1.5; i++) {
      c.update(STEP);
      min = Math.min(min, c.pendulum.state.theta);
    }
    expect(min).toBeLessThan(-0.22);
    expect(min).toBeGreaterThan(-0.32);
  });

  it('holds the analysis angle and returns to rest without overshooting far', () => {
    const c = new SwingController({ params });
    c.setHold(-0.45);
    for (let i = 0; i < 240 * 4; i++) c.update(STEP);
    expect(c.pendulum.state.theta).toBeCloseTo(-0.45, 2);
    c.setHold(null);
    let max = -Infinity;
    for (let i = 0; i < 240 * 6; i++) {
      c.update(STEP);
      max = Math.max(max, c.pendulum.state.theta);
    }
    expect(max).toBeLessThan(0.05);
    expect(Math.abs(c.pendulum.state.theta)).toBeLessThan(0.01);
    expect(c.pendulum.activeDrive).toBeNull();
  });

  it('reduced motion: no free oscillation, instant hold, still draggable', () => {
    const c = new SwingController({ params, reducedMotion: true });
    c.displace(0.4);
    expect(c.pendulum.state.theta).toBe(0);
    c.setHold(-0.5);
    expect(c.pendulum.state.theta).toBe(-0.5);
    c.setHold(null);
    expect(c.pendulum.state.theta).toBe(0);
    c.push(-1, 0.3);
    let min = 0;
    let max = 0;
    for (let i = 0; i < 240 * 6; i++) {
      c.update(STEP);
      min = Math.min(min, c.pendulum.state.theta);
      max = Math.max(max, c.pendulum.state.theta);
    }
    expect(min).toBeLessThan(-0.1);
    expect(max).toBeLessThan(1e-3); // critically damped: never swings back past rest
    c.grab(0.3);
    for (let i = 0; i < 120; i++) c.update(1 / 60);
    expect(c.pendulum.state.theta).toBeGreaterThan(0.2);
  });
});
