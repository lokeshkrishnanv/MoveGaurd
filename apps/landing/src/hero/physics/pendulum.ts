/**
 * Damped pendulum for the hero object: a real numerical simulation (RK4 at 240 Hz with an accumulator).
 *
 * Degrees of freedom:
 * - theta: swing in the screen plane (rad from straight down, positive = hang point moves screen-right).
 * - phi: a small out-of-plane swing (toward the camera), treated as a second, weakly damped pendulum.
 * - psi: twist about the cord, a torsional oscillator excited by impulses and by the swing acceleration.
 *
 * External input (all scaled by 1 / inertia, so heavier models answer more slowly):
 * - a drive: spring-damper toward a target angle (pointer drag or the "analysis view" hold);
 * - impulses (click/tap push, keyboard nudges, variation switches);
 * - a bounded, decaying cursor acceleration (gentle influence of nearby pointer movement).
 */

export interface PendulumParams {
  /** Pivot to centre of mass (world units). */
  length: number;
  /** Gravity (world units / s²). */
  gravity: number;
  /** Swing damping ratio (0 = undamped, 1 = critically damped). */
  damping: number;
  /** Relative rotational inertia (MODEL_META.inertia; 1 = the knee joint). */
  inertia: number;
  /** Natural frequency of the twist oscillator for inertia 1 (Hz). */
  twistFrequency: number;
  /** Twist damping ratio. */
  twistDamping: number;
  /** Twist excited per unit of swing acceleration (rad of twist acceleration per rad/s²). */
  twistCoupling: number;
  /** Damping ratio of the out-of-plane swing. */
  depthDamping: number;
}

export interface PendulumState {
  theta: number;
  omega: number;
  phi: number;
  phiDot: number;
  psi: number;
  psiDot: number;
}

/** Spring-damper toward a target swing angle. */
export interface Drive {
  target: number;
  /** Natural frequency (rad/s) for inertia 1. */
  frequency: number;
  /** Damping ratio. */
  damping: number;
}

/** Fixed integration step (s): 240 Hz. */
export const STEP = 1 / 240;
/** Largest frame gap simulated (s); longer gaps (tab switches, stalls) are clamped. */
export const MAX_FRAME = 1 / 15;
/** Cursor influence decay time constant (s) and its bound (rad/s²). */
export const CURSOR_TAU = 0.15;
export const CURSOR_MAX = 1.6;
/** Largest swing angle the drive may target (rad). */
export const MAX_ANGLE = (58 * Math.PI) / 180;

export const DEFAULT_PARAMS: PendulumParams = {
  length: 1,
  gravity: 9.81,
  damping: 0.07,
  inertia: 1,
  twistFrequency: 0.62,
  twistDamping: 0.14,
  twistCoupling: 0.16,
  depthDamping: 0.09,
};

export function restState(): PendulumState {
  return { theta: 0, omega: 0, phi: 0, phiDot: 0, psi: 0, psiDot: 0 };
}

/** Small-angle period 2π√(L/g). */
export function smallAnglePeriod(p: Pick<PendulumParams, 'length' | 'gravity'>): number {
  return 2 * Math.PI * Math.sqrt(p.length / p.gravity);
}

/** Gravity that gives a pendulum of `length` the small-angle `period`. */
export function gravityForPeriod(length: number, period: number): number {
  const w = (2 * Math.PI) / period;
  return length * w * w;
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

type Vec6 = [number, number, number, number, number, number];

export class Pendulum {
  params: PendulumParams;
  state: PendulumState;
  /** Simulated time (s). */
  time = 0;
  private accumulator = 0;
  private drive: Drive | null = null;
  private cursor = 0;
  private readonly k: Vec6[] = [
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
    [0, 0, 0, 0, 0, 0],
  ];
  private readonly tmp: Vec6 = [0, 0, 0, 0, 0, 0];

  constructor(params: Partial<PendulumParams> = {}, state: PendulumState = restState()) {
    this.params = { ...DEFAULT_PARAMS, ...params };
    this.state = { ...state };
  }

  setParams(params: Partial<PendulumParams>): void {
    this.params = { ...this.params, ...params };
  }

  /** Swing natural frequency √(g/L) (rad/s). */
  get naturalFrequency(): number {
    return Math.sqrt(this.params.gravity / Math.max(1e-6, this.params.length));
  }

  get activeDrive(): Drive | null {
    return this.drive;
  }

  /** Spring-damper toward a target angle (drag, hold); null releases it and keeps the current velocity. */
  setDrive(drive: Drive | null): void {
    this.drive = drive ? { ...drive, target: clamp(drive.target, -MAX_ANGLE, MAX_ANGLE) } : null;
  }

  /** Instant change of angular velocities, divided by the inertia (rad/s for inertia 1). */
  impulse(swing: number, twist = 0, depth = 0): void {
    const inv = 1 / Math.max(0.1, this.params.inertia);
    this.state.omega += swing * inv;
    this.state.psiDot += twist * inv;
    this.state.phiDot += depth * inv;
  }

  /** Gentle cursor influence: a bounded acceleration (rad/s²) that decays with CURSOR_TAU. */
  pushCursor(acceleration: number): void {
    this.cursor = clamp(acceleration, -CURSOR_MAX, CURSOR_MAX);
  }

  /** Jump to a state (reduced motion: instant moves). */
  setState(state: Partial<PendulumState>): void {
    this.state = { ...this.state, ...state };
  }

  /**
   * Advance by a frame delta (s): clamps large gaps, runs fixed RK4 steps through an accumulator.
   * Returns the number of steps taken.
   */
  advance(frameDt: number): number {
    if (!Number.isFinite(frameDt) || frameDt <= 0) return 0;
    this.accumulator += Math.min(frameDt, MAX_FRAME);
    let steps = 0;
    while (this.accumulator >= STEP) {
      this.step(STEP);
      this.accumulator -= STEP;
      steps++;
    }
    return steps;
  }

  /** Mechanical energy per unit mass of the swing (in-plane + out-of-plane), world units. */
  energy(): number {
    const { length: L, gravity: g } = this.params;
    const s = this.state;
    return 0.5 * L * L * (s.omega * s.omega + s.phiDot * s.phiDot) + g * L * (1 - Math.cos(s.theta)) + g * L * (1 - Math.cos(s.phi));
  }

  /** One RK4 step of length h (s). */
  step(h: number): void {
    const s = this.state;
    const y: Vec6 = [s.theta, s.omega, s.phi, s.phiDot, s.psi, s.psiDot];
    const [k1, k2, k3, k4] = this.k as [Vec6, Vec6, Vec6, Vec6];
    const t = this.tmp;
    this.derivative(y, k1);
    for (let i = 0; i < 6; i++) t[i] = y[i]! + 0.5 * h * k1[i]!;
    this.derivative(t, k2);
    for (let i = 0; i < 6; i++) t[i] = y[i]! + 0.5 * h * k2[i]!;
    this.derivative(t, k3);
    for (let i = 0; i < 6; i++) t[i] = y[i]! + h * k3[i]!;
    this.derivative(t, k4);
    for (let i = 0; i < 6; i++) y[i] = y[i]! + (h / 6) * (k1[i]! + 2 * k2[i]! + 2 * k3[i]! + k4[i]!);
    s.theta = clamp(y[0], -Math.PI * 0.95, Math.PI * 0.95);
    s.omega = y[1];
    s.phi = clamp(y[2], -0.6, 0.6);
    s.phiDot = y[3];
    s.psi = y[4];
    s.psiDot = y[5];
    this.cursor *= Math.exp(-h / CURSOR_TAU);
    if (Math.abs(this.cursor) < 1e-5) this.cursor = 0;
    this.time += h;
  }

  private derivative(y: Vec6, out: Vec6): void {
    const p = this.params;
    const inv = 1 / Math.max(0.1, p.inertia);
    const w0 = this.naturalFrequency;
    const [theta, omega, phi, phiDot, psi, psiDot] = y;
    let a = -w0 * w0 * Math.sin(theta) - 2 * p.damping * w0 * omega + this.cursor * inv;
    const d = this.drive;
    // Gravity feed-forward makes the target an exact equilibrium (the object rests where it is held).
    if (d) a += w0 * w0 * Math.sin(d.target) + (d.frequency * d.frequency * (d.target - theta) - 2 * d.damping * d.frequency * omega) * inv;
    const aPhi = -w0 * w0 * Math.sin(phi) - 2 * p.depthDamping * w0 * phiDot;
    const wt = (2 * Math.PI * p.twistFrequency) / Math.sqrt(Math.max(0.1, p.inertia));
    const aPsi = -wt * wt * psi - 2 * p.twistDamping * wt * psiDot + p.twistCoupling * a;
    out[0] = omega;
    out[1] = a;
    out[2] = phiDot;
    out[3] = aPhi;
    out[4] = psiDot;
    out[5] = aPsi;
  }
}
