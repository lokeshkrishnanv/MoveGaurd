/**
 * Online rep/event detector over live-smoothed frames (PoseSmoother output) for the rep counter and live cues.
 * DISPLAY ONLY: it never produces stored measurements. Offline segmentation in extractFeatures is authoritative.
 *
 * It mirrors the offline rules causally: squat family uses hip height (never 2D knee angles, which barely change in
 * frontal views), jump landing uses ankle height above a floor level, running uses ankle-height peaks with a short
 * look-ahead (≈ 4 frames of latency). Body scale and floor/standing levels come from the first frames where the
 * lower body is visible (the user stands still during the countdown) and adapt slowly while standing.
 */
import type { AssessmentType, Landmark, PoseFrame, RepSegment, Side, VideoGeometry } from '../types';
import { kneeInAngle2D } from '../rig/kinematics';
import { isUsable } from './preprocess';
import {
  JUMP_AIRBORNE_LL,
  JUMP_CONTACT_LL,
  REP_MAX_SEC,
  REP_MIN_SEC,
  SINGLE_LEG_VALID_PEAK_D,
  SQUAT_END_D,
  SQUAT_REFINE_D,
  SQUAT_START_D,
  SQUAT_VALID_PEAK_D,
  STANCE_DIFF_LL,
  STRIKE_PROMINENCE_LL,
} from './constants';
import { medianOf } from './signal';

/** Display-only live estimates for cue triggers (never stored as measurements). */
export interface LiveRepMetrics {
  /** frontal views: peak signed 2D knee-in angle per side during the rep (jump: first 0.5 s after contact) */
  kneeInPeakDeg?: { left: number | null; right: number | null };
  /** squat family: peak hip drop in leg lengths */
  depthLL?: number;
  /** jump: 3D knee flexion excursion in the 0.6 s after contact (mean of both legs), deg; null without world landmarks */
  kneeFlexionExcursionDeg?: number | null;
  /** single-leg squat stance side, when it could be determined */
  stanceSide?: Side;
}

/** Online rep/event detector for live counting and cues (display only; offline segmentation is authoritative). */
export interface LiveRepEvent {
  kind: 'rep_started' | 'rep_completed' | 'flight' | 'landing' | 'strike';
  t: number;
  rep?: RepSegment;
  /** foot for 'strike' events */
  side?: Side;
  live?: LiveRepMetrics;
}

export interface LiveRepCounter {
  push(frame: PoseFrame): LiveRepEvent[];
  readonly completedReps: RepSegment[];
  reset(): void;
}

const CALIB_FRAMES = 10;
const RUN_LL_WINDOW = 60;
const LANDED_WINDOW_MS = 600;
const KNEE_IN_WINDOW_MS = 500;
const BOX_DROP_LL = 0.1;
const BOX_DROP_FRAMES = 6;
const STRIKE_MIN_GAP_MS = 250;

interface Px {
  x: number;
  y: number;
}

class LiveCounterImpl implements LiveRepCounter {
  completedReps: RepSegment[] = [];
  private readonly W: number;
  private readonly H: number;
  private calib: { ll: number; hipY: number; aL: number; aR: number; up: [number, number, number] | null }[] = [];
  private ll = 0;
  private s0 = 0;
  private floor = { left: 0, right: 0 };
  private up: [number, number, number] | null = null;
  private ready = false;
  // squat family
  private inRep = false;
  private lastLowT: number | null = null;
  private rep = { startT: 0, peak: 0, bottomT: 0, kneeL: null as number | null, kneeR: null as number | null, stanceSum: 0, stanceN: 0, world: false };
  // jump
  private jumpState: 'ground' | 'air' | 'landed' = 'ground';
  private airRun: number[] = [];
  private belowRun: { t: number; yl: number; yr: number }[] = [];
  private flightT = 0;
  private icT = 0;
  private flexAtIC: number | null = null;
  private flexPeak: number | null = null;
  // running
  private runLL: number[] = [];
  private buf = { left: [] as { t: number; y: number }[], right: [] as { t: number; y: number }[] };
  private lastStrike = { left: -Infinity, right: -Infinity };

  constructor(
    private readonly type: AssessmentType,
    video: VideoGeometry,
  ) {
    this.W = video.width > 0 ? video.width : 1;
    this.H = video.height > 0 ? video.height : 1;
  }

  reset(): void {
    this.completedReps = [];
    this.calib = [];
    this.ready = false;
    this.inRep = false;
    this.lastLowT = null;
    this.jumpState = 'ground';
    this.airRun = [];
    this.belowRun = [];
    this.runLL = [];
    this.buf = { left: [], right: [] };
    this.lastStrike = { left: -Infinity, right: -Infinity };
  }

  private px(l: Landmark): Px {
    return { x: l.x * this.W, y: l.y * this.H };
  }

  private legLength(lms: Landmark[]): number | null {
    if (![23, 24, 25, 26, 27, 28].every((j) => isUsable(lms[j]))) return null;
    const d = (a: number, b: number) => Math.hypot(this.px(lms[a]!).x - this.px(lms[b]!).x, this.px(lms[a]!).y - this.px(lms[b]!).y);
    return (d(23, 25) + d(25, 27) + d(24, 26) + d(26, 28)) / 2;
  }

  push(frame: PoseFrame): LiveRepEvent[] {
    const lms = frame.landmarks;
    if (!lms || lms.length < 33 || !Number.isFinite(frame.t)) return [];
    if (this.type === 'running') return this.pushRunning(frame.t, lms);
    if (!this.ready) {
      this.calibrate(lms, frame.world);
      return [];
    }
    return this.type === 'jump_landing' ? this.pushJump(frame, lms) : this.pushSquat(frame, lms);
  }

  private calibrate(lms: Landmark[], world: Landmark[] | null): void {
    const ll = this.legLength(lms);
    if (ll === null || !(ll > 0)) return;
    let up: [number, number, number] | null = null;
    if (world && world.length >= 33) {
      const m = (a: number, b: number, k: 'x' | 'y' | 'z') => (world[a]![k] + world[b]![k]) / 2;
      const v: [number, number, number] = [m(11, 12, 'x') - m(23, 24, 'x'), m(11, 12, 'y') - m(23, 24, 'y'), m(11, 12, 'z') - m(23, 24, 'z')];
      const n = Math.hypot(...v);
      if (n > 0) up = [v[0] / n, v[1] / n, v[2] / n];
    }
    this.calib.push({ ll, hipY: (this.px(lms[23]!).y + this.px(lms[24]!).y) / 2, aL: this.px(lms[27]!).y, aR: this.px(lms[28]!).y, up });
    if (this.calib.length < CALIB_FRAMES) return;
    this.ll = medianOf(this.calib.map((c) => c.ll));
    this.s0 = medianOf(this.calib.map((c) => c.hipY));
    this.floor = { left: medianOf(this.calib.map((c) => c.aL)), right: medianOf(this.calib.map((c) => c.aR)) };
    const ups = this.calib.map((c) => c.up).filter((u): u is [number, number, number] => !!u);
    if (ups.length) {
      const v: [number, number, number] = [medianOf(ups.map((u) => u[0])), medianOf(ups.map((u) => u[1])), medianOf(ups.map((u) => u[2]))];
      const n = Math.hypot(...v);
      this.up = n > 0 ? [v[0] / n, v[1] / n, v[2] / n] : null;
    }
    this.ready = true;
  }

  private kneeIn(lms: Landmark[], side: Side): number | null {
    const [h, k, a, o] = side === 'left' ? [23, 25, 27, 24] : [24, 26, 28, 23];
    if (![h, k, a, o].every((j) => isUsable(lms[j]))) return null;
    const H = this.px(lms[h]!), K = this.px(lms[k]!), A = this.px(lms[a]!), O = this.px(lms[o]!);
    return kneeInAngle2D(H, K, A, { x: O.x - H.x, y: O.y - H.y });
  }

  private flexion3d(world: Landmark[] | null, side: Side): number | null {
    if (!world || world.length < 33) return null;
    const [h, k, a] = side === 'left' ? [23, 25, 27] : [24, 26, 28];
    const v1 = [world[h]!.x - world[k]!.x, world[h]!.y - world[k]!.y, world[h]!.z - world[k]!.z];
    const v2 = [world[a]!.x - world[k]!.x, world[a]!.y - world[k]!.y, world[a]!.z - world[k]!.z];
    const l1 = Math.hypot(...v1), l2 = Math.hypot(...v2);
    if (!(l1 > 0 && l2 > 0)) return null;
    const c = Math.max(-1, Math.min(1, (v1[0]! * v2[0]! + v1[1]! * v2[1]! + v1[2]! * v2[2]!) / (l1 * l2)));
    return 180 - (Math.acos(c) * 180) / Math.PI;
  }

  private maxOrNull(a: number | null, b: number | null): number | null {
    return a === null ? b : b === null ? a : Math.max(a, b);
  }

  // ── squat / single-leg squat: hip height relative to the standing level ──
  private pushSquat(frame: PoseFrame, lms: Landmark[]): LiveRepEvent[] {
    if (!isUsable(lms[23]) || !isUsable(lms[24])) return [];
    const t = frame.t;
    const hipY = (this.px(lms[23]!).y + this.px(lms[24]!).y) / 2;
    const d = (hipY - this.s0) / this.ll;
    const events: LiveRepEvent[] = [];
    const singleLeg = this.type === 'single_leg_squat';
    if (!this.inRep) {
      if (d < SQUAT_REFINE_D) {
        this.lastLowT = t;
        this.s0 += 0.02 * (hipY - this.s0);
      }
      if (d > SQUAT_START_D) {
        this.inRep = true;
        this.rep = { startT: this.lastLowT ?? t, peak: d, bottomT: t, kneeL: null, kneeR: null, stanceSum: 0, stanceN: 0, world: false };
        events.push({ kind: 'rep_started', t });
      }
      return events;
    }
    const r = this.rep;
    if (d > r.peak) {
      r.peak = d;
      r.bottomT = t;
    }
    r.kneeL = this.maxOrNull(r.kneeL, this.kneeIn(lms, 'left'));
    r.kneeR = this.maxOrNull(r.kneeR, this.kneeIn(lms, 'right'));
    if (singleLeg) this.accumulateStance(frame, lms);
    if (t - r.startT > REP_MAX_SEC * 1000) {
      this.inRep = false;
      this.lastLowT = null;
      return events;
    }
    if (d < SQUAT_END_D) {
      this.inRep = false;
      this.lastLowT = t;
      const dur = (t - r.startT) / 1000;
      const minPeak = singleLeg ? SINGLE_LEG_VALID_PEAK_D : SQUAT_VALID_PEAK_D;
      if (r.peak >= minPeak && dur >= REP_MIN_SEC && dur <= REP_MAX_SEC) {
        const seg: RepSegment = { index: this.completedReps.length, startT: r.startT, endT: t, events: { bottomT: r.bottomT }, valid: true };
        const live: LiveRepMetrics = { depthLL: r.peak, kneeInPeakDeg: { left: r.kneeL, right: r.kneeR } };
        if (singleLeg && r.stanceN > 0) {
          const m = r.stanceSum / r.stanceN;
          if (Math.abs(m) > STANCE_DIFF_LL) {
            seg.side = m > 0 ? 'left' : 'right';
            live.stanceSide = seg.side;
            live.kneeInPeakDeg = { left: seg.side === 'left' ? r.kneeL : null, right: seg.side === 'right' ? r.kneeR : null };
          }
        }
        this.completedReps.push(seg);
        events.push({ kind: 'rep_completed', t, rep: seg, live });
      }
    }
    return events;
  }

  /** Stance evidence: right ankle higher than left (world up, or image Y when no world) means left stance. */
  private accumulateStance(frame: PoseFrame, lms: Landmark[]): void {
    const w = frame.world;
    if (w && w.length >= 33 && this.up) {
      const [ux, uy, uz] = this.up;
      const v = ((w[28]!.x - w[27]!.x) * ux + (w[28]!.y - w[27]!.y) * uy + (w[28]!.z - w[27]!.z) * uz) / this.worldLegLength(w);
      if (Number.isFinite(v)) {
        this.rep.stanceSum += v;
        this.rep.stanceN++;
      }
      return;
    }
    if (isUsable(lms[27]) && isUsable(lms[28])) {
      this.rep.stanceSum += (this.px(lms[27]!).y - this.px(lms[28]!).y) / this.ll;
      this.rep.stanceN++;
    }
  }

  private worldLegLength(w: Landmark[]): number {
    const d = (a: number, b: number) => Math.hypot(w[a]!.x - w[b]!.x, w[a]!.y - w[b]!.y, w[a]!.z - w[b]!.z);
    return (d(23, 25) + d(25, 27) + d(24, 26) + d(26, 28)) / 2;
  }

  // ── jump landing: ankle height above the floor level ──
  private pushJump(frame: PoseFrame, lms: Landmark[]): LiveRepEvent[] {
    if (!isUsable(lms[27]) || !isUsable(lms[28])) return [];
    const t = frame.t;
    const yl = this.px(lms[27]!).y, yr = this.px(lms[28]!).y;
    const hL = (this.floor.left - yl) / this.ll;
    const hR = (this.floor.right - yr) / this.ll;
    const events: LiveRepEvent[] = [];
    const airborne = hL > JUMP_AIRBORNE_LL && hR > JUMP_AIRBORNE_LL;
    if (this.jumpState === 'ground') {
      if (airborne) {
        this.airRun.push(t);
        if (this.airRun.length >= 3) {
          this.jumpState = 'air';
          this.flightT = this.airRun[0]!;
          events.push({ kind: 'flight', t: this.flightT });
        }
      } else {
        this.airRun = [];
        if (Math.abs(hL) < JUMP_CONTACT_LL && Math.abs(hR) < JUMP_CONTACT_LL) {
          this.floor.left += 0.05 * (yl - this.floor.left);
          this.floor.right += 0.05 * (yr - this.floor.right);
        }
        // Started on a box: the floor level was learnt on the box, so stepping off reads as going below it.
        if (hL < -BOX_DROP_LL && hR < -BOX_DROP_LL) {
          this.belowRun.push({ t, yl, yr });
          if (this.belowRun.length >= BOX_DROP_FRAMES) {
            this.floor = { left: yl, right: yr };
            this.flightT = this.belowRun[0]!.t;
            events.push({ kind: 'flight', t: this.flightT });
            this.startLanding(this.belowRun[0]!.t, frame, events);
            this.belowRun = [];
          }
        } else this.belowRun = [];
      }
      return events;
    }
    if (this.jumpState === 'air') {
      if (Math.min(hL, hR) <= JUMP_CONTACT_LL) this.startLanding(t, frame, events);
      return events;
    }
    // landed: follow knee bend and knee-in for the landing windows
    if (t - this.icT <= KNEE_IN_WINDOW_MS) {
      this.rep.kneeL = this.maxOrNull(this.rep.kneeL, this.kneeIn(lms, 'left'));
      this.rep.kneeR = this.maxOrNull(this.rep.kneeR, this.kneeIn(lms, 'right'));
    }
    const fl = this.meanFlex(frame.world);
    if (fl !== null) this.flexPeak = this.maxOrNull(this.flexPeak, fl);
    if (t - this.icT >= LANDED_WINDOW_MS) {
      const seg: RepSegment = {
        index: this.completedReps.length,
        startT: this.flightT - 300,
        endT: t,
        events: { flightStartT: this.flightT, initialContactT: this.icT },
        valid: true,
      };
      this.completedReps.push(seg);
      const exc = this.flexAtIC !== null && this.flexPeak !== null ? this.flexPeak - this.flexAtIC : null;
      events.push({ kind: 'rep_completed', t, rep: seg, live: { kneeInPeakDeg: { left: this.rep.kneeL, right: this.rep.kneeR }, kneeFlexionExcursionDeg: exc } });
      this.jumpState = 'ground';
      this.airRun = [];
    }
    return events;
  }

  private meanFlex(world: Landmark[] | null): number | null {
    const l = this.flexion3d(world, 'left'), r = this.flexion3d(world, 'right');
    return l !== null && r !== null ? (l + r) / 2 : (l ?? r);
  }

  private startLanding(t: number, frame: PoseFrame, events: LiveRepEvent[]): void {
    this.jumpState = 'landed';
    this.icT = t;
    this.flexAtIC = this.meanFlex(frame.world);
    this.flexPeak = this.flexAtIC;
    this.rep = { startT: this.flightT, peak: 0, bottomT: t, kneeL: null, kneeR: null, stanceSum: 0, stanceN: 0, world: false };
    events.push({ kind: 'landing', t });
  }

  // ── running: ankle-height peaks with a 4-frame look-ahead ──
  private pushRunning(t: number, lms: Landmark[]): LiveRepEvent[] {
    const ll = this.legLength(lms);
    if (ll !== null && ll > 0) {
      this.runLL.push(ll);
      if (this.runLL.length > RUN_LL_WINDOW) this.runLL.shift();
    }
    const events: LiveRepEvent[] = [];
    if (this.runLL.length < CALIB_FRAMES) return events;
    const LL = medianOf(this.runLL);
    for (const side of ['left', 'right'] as const) {
      const a = lms[side === 'left' ? 27 : 28];
      const b = this.buf[side];
      b.push({ t, y: isUsable(a) ? this.px(a!).y : Number.NaN });
      if (b.length > 14) b.shift();
      if (b.length < 14) continue;
      const c = 9;
      const yc = b[c]!.y;
      if (!Number.isFinite(yc)) continue;
      let isPeak = true;
      let lo = Infinity;
      for (let i = 0; i < b.length; i++) {
        const y = b[i]!.y;
        if (!Number.isFinite(y)) continue;
        lo = Math.min(lo, y);
        if (i >= c - 4 && i < c && y >= yc) isPeak = false;
        if (i > c && y > yc) isPeak = false;
      }
      if (!isPeak || yc - lo < STRIKE_PROMINENCE_LL * LL || b[c]!.t - this.lastStrike[side] < STRIKE_MIN_GAP_MS) continue;
      this.lastStrike[side] = b[c]!.t;
      const seg: RepSegment = { index: this.completedReps.length, startT: b[c]!.t, endT: b[c]!.t, events: { strikeT: b[c]!.t }, side, valid: true };
      this.completedReps.push(seg);
      events.push({ kind: 'strike', t: b[c]!.t, side, rep: seg });
    }
    return events;
  }
}

/**
 * Create an online detector. Feed every live-smoothed frame (in time order); events report rep starts and
 * completions (squat family), flights, landings and completed landings (jump) or foot strikes (running).
 */
export function createLiveRepCounter(type: AssessmentType, video: VideoGeometry): LiveRepCounter {
  return new LiveCounterImpl(type, video);
}
