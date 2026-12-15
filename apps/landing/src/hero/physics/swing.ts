/**
 * Interaction layer over the pendulum: drag, release with momentum, pushes, keyboard nudges, the
 * "analysis view" hold and reduced-motion behaviour. Pure TypeScript (no DOM, no three.js).
 */
import { Pendulum, MAX_ANGLE, type Drive, type PendulumParams } from './pendulum';

/** Spring used while the pointer holds the object: follows quickly with a little weight. */
export const DRAG_DRIVE = { frequency: 17, damping: 0.85 } as const;
/** Spring used by the analysis-view hold and the return to rest: smooth, critically damped. */
export const HOLD_DRIVE = { frequency: 3.4, damping: 1 } as const;

const SETTLED_ANGLE = 0.003;
const SETTLED_SPEED = 0.01;

export interface SwingOptions {
  reducedMotion?: boolean;
  params?: Partial<PendulumParams>;
}

/** Physics parameters that differ under reduced motion: critically damped, no free oscillation. */
export function motionParams(reducedMotion: boolean): Partial<PendulumParams> {
  return reducedMotion
    ? { damping: 1, twistDamping: 1, twistCoupling: 0.04, depthDamping: 1 }
    : { damping: 0.07, twistDamping: 0.14, twistCoupling: 0.16, depthDamping: 0.09 };
}

export class SwingController {
  readonly pendulum: Pendulum;
  private reduced: boolean;
  private dragging = false;
  private dragTarget = 0;
  private holdAngle: number | null = null;
  private returning = false;

  constructor(options: SwingOptions = {}) {
    this.reduced = !!options.reducedMotion;
    this.pendulum = new Pendulum({ ...options.params, ...motionParams(this.reduced) });
  }

  get reducedMotion(): boolean {
    return this.reduced;
  }

  get isDragging(): boolean {
    return this.dragging;
  }

  get isHolding(): boolean {
    return this.holdAngle !== null;
  }

  setReducedMotion(reduced: boolean): void {
    if (reduced === this.reduced) return;
    this.reduced = reduced;
    this.pendulum.setParams(motionParams(reduced));
    if (reduced && !this.dragging) {
      // No autonomous motion: come to rest (or to the hold angle) at once.
      this.pendulum.setState({ theta: this.holdAngle ?? 0, omega: 0, phi: 0, phiDot: 0, psi: 0, psiDot: 0 });
    }
    this.applyDrive();
  }

  setParams(params: Partial<PendulumParams>): void {
    this.pendulum.setParams({ ...params, ...motionParams(this.reduced) });
  }

  /** Start dragging toward `target` (rad). */
  grab(target: number): void {
    this.dragging = true;
    this.returning = false;
    this.dragTarget = target;
    this.applyDrive();
  }

  /** Move the drag target (rad). */
  drag(target: number): void {
    if (!this.dragging) return;
    this.dragTarget = target;
    this.applyDrive();
  }

  /** Let go: the drive is removed, the angular velocity is kept (momentum). */
  release(): void {
    if (!this.dragging) return;
    this.dragging = false;
    this.applyDrive();
  }

  /**
   * Push the object so its first excursion is about `amplitude` rad (before damping) in `direction`
   * (-1 = toward the text, screen-left). Heavier models (inertia > 1) swing less far.
   */
  push(direction: -1 | 1, amplitude: number): void {
    const w0 = this.pendulum.naturalFrequency;
    // Critically damped motion peaks at Δω / (w0·e): scale up so a reduced-motion push stays visible.
    const gain = this.reduced ? Math.E * 0.8 : 1;
    const swing = direction * Math.min(amplitude, MAX_ANGLE) * w0 * gain;
    this.returning = false;
    this.pendulum.impulse(swing, -direction * 0.55, this.reduced ? 0 : 0.18);
  }

  /** Hold the object at `angle` (analysis view) or return it to rest (null). */
  setHold(angle: number | null): void {
    this.holdAngle = angle;
    this.returning = angle === null;
    if (this.reduced && !this.dragging) {
      this.pendulum.setState({ theta: angle ?? 0, omega: 0, phi: 0, phiDot: 0, psiDot: 0 });
      this.returning = false;
    }
    this.applyDrive();
  }

  /** Displace the object and release it from rest (intro swing). Ignored under reduced motion. */
  displace(angle: number): void {
    if (this.reduced) return;
    this.pendulum.setState({ theta: angle, omega: 0 });
  }

  /** Advance the simulation by a frame delta (s). */
  update(frameDt: number): void {
    this.pendulum.advance(frameDt);
    if (this.returning && !this.dragging) {
      const s = this.pendulum.state;
      if (Math.abs(s.theta) < SETTLED_ANGLE && Math.abs(s.omega) < SETTLED_SPEED) {
        this.returning = false;
        this.applyDrive();
      }
    }
  }

  private applyDrive(): void {
    let drive: Drive | null = null;
    if (this.dragging) drive = { target: this.dragTarget, ...DRAG_DRIVE };
    else if (this.holdAngle !== null) drive = { target: this.holdAngle, ...HOLD_DRIVE };
    else if (this.returning) drive = { target: 0, ...HOLD_DRIVE };
    this.pendulum.setDrive(drive);
  }
}
