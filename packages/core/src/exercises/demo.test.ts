/**
 * Demonstration keyframe sanity, checked through the synthetic rig (poseFromRig / rigGlobalPose + projectToImage):
 * every demo is finite and inside the default camera frame of its stated view, joint angles stay in human ranges,
 * standing feet stay on the ground (or on the unseen box/step when rootLift > 0) without skating, and each demo
 * actually reaches its key position. Heights are in metres above the floor; foot heights subtract the rig's
 * surface clearance (heel 1.8 cm, toe 1.5 cm), so 0 means touching the floor.
 */
import { describe, expect, it } from 'vitest';
import type { Exercise, Landmark, RigPose } from '../types';
import { defaultRigCamera, poseFromRig, projectToImage, rigGlobalPose, sampleDemo } from '../rig/index';
import { angleBetween3, sub3 } from '../pose/geometry';
import { exerciseDemoCamera, exerciseDemoFloorY, exerciseDemoFrame, getExercise, listExercises } from './index';

const N = 160; // samples per loop
const CONTACT = 0.004; // a foot point within 4 mm of the floor is in contact

interface Sample {
  t: number;
  pose: RigPose & { bodyPitch?: number; bodyRoll?: number };
  /** height of landmark j's centre above the floor */
  up: (j: number) => number;
  /** floor-frame horizontal position of landmark j */
  at: (j: number) => { x: number; z: number };
  heelL: number; heelR: number; toeL: number; toeR: number; footL: number; footR: number;
  kneeL: number; kneeR: number;
  /** shoulder–hip–knee angle (180 = thigh in line with the trunk) */
  hipAngL: number; hipAngR: number;
  hipH: number;
  trunkFromVertical: number;
  /** shank tilt from vertical (forward knee travel over a flat foot) */
  shankTiltL: number;
  kneeSep: number; ankleSep: number;
}

const UP = { x: 0, y: -1, z: 0 };
const mid = (a: Landmark, b: Landmark) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2 });

function measure(ex: Exercise, t: number): Sample {
  const pose = sampleDemo(ex.demo, t);
  const g = rigGlobalPose(pose);
  const w = g.world;
  const up = (j: number) => -(g.root.y + w[j]!.y);
  const at = (j: number) => ({ x: g.root.x + w[j]!.x, z: g.root.z + w[j]!.z });
  const flex = (h: number, k: number, a: number) => 180 - angleBetween3(sub3(w[h]!, w[k]!), sub3(w[a]!, w[k]!));
  const heelL = up(29) - 0.018, heelR = up(30) - 0.018, toeL = up(31) - 0.015, toeR = up(32) - 0.015;
  return {
    t, pose, up, at, heelL, heelR, toeL, toeR,
    footL: Math.min(heelL, toeL), footR: Math.min(heelR, toeR),
    kneeL: flex(23, 25, 27), kneeR: flex(24, 26, 28),
    hipAngL: angleBetween3(sub3(w[11]!, w[23]!), sub3(w[25]!, w[23]!)),
    hipAngR: angleBetween3(sub3(w[12]!, w[24]!), sub3(w[26]!, w[24]!)),
    hipH: (up(23) + up(24)) / 2,
    trunkFromVertical: angleBetween3(sub3(mid(w[11]!, w[12]!), mid(w[23]!, w[24]!)), UP),
    shankTiltL: angleBetween3(sub3(w[25]!, w[27]!), UP),
    kneeSep: Math.hypot(w[25]!.x - w[26]!.x, w[25]!.y - w[26]!.y, w[25]!.z - w[26]!.z),
    ankleSep: Math.hypot(w[27]!.x - w[28]!.x, w[27]!.z - w[28]!.z),
  };
}

const cache = new Map<string, Sample[]>();
/** One loop of samples (index i at t = i / N of the loop). */
function samples(id: string): Sample[] {
  const hit = cache.get(id);
  if (hit) return hit;
  const ex = getExercise(id)!;
  const list = Array.from({ length: N }, (_, i) => measure(ex, (i / N) * ex.demo.durationSec));
  cache.set(id, list);
  return list;
}

const max = (s: Sample[], f: (x: Sample) => number) => Math.max(...s.map(f));
const min = (s: Sample[], f: (x: Sample) => number) => Math.min(...s.map(f));
const share = (s: Sample[], f: (x: Sample) => boolean) => s.filter(f).length / s.length;
const isUpright = (p: Sample['pose']) => Math.abs(p.bodyPitch ?? 0) < 45 && Math.abs(p.bodyRoll ?? 0) < 45;

/** Human joint ranges (deg; metres for rootLift/rootForward, leg lengths for pelvisDrop, hip widths for pelvisShift). */
const RANGES: Record<string, [number, number]> = {
  hipFlexion: [-30, 125], hipAbduction: [-20, 45], hipRotation: [-45, 45], kneeFlexion: [0, 140], kneeValgus: [-10, 10],
  ankleFlexion: [-50, 45], shoulderFlexion: [-60, 180], shoulderAbduction: [-10, 180], elbowFlexion: [0, 145],
  trunkFlexion: [-30, 90], trunkLateral: [-35, 35], trunkRotation: [-45, 45], neckFlexion: [-45, 60],
  pelvisTilt: [-15, 15], pelvisShift: [-1, 1], pelvisDrop: [0, 0.6], yaw: [-90, 90],
  rootLift: [0, 0.35], rootForward: [-0.3, 0.3], bodyPitch: [-120, 90], bodyRoll: [-90, 90], supportBias: [-1, 1],
};

/**
 * Documented exception to the no-skate rule (metres of horizontal travel while in contact). Linear interpolation of
 * joint angles cannot keep a closed chain exactly fixed between keyframes: in the split squat the back toe drifts up
 * to ~7.5 cm mid-descent and returns (top and bottom keyframes put it on the same spot). It is the far-side foot in
 * the default sagittal view. An extra mid keyframe would remove it but make the figure stall halfway down.
 */
const SKATE_ALLOWANCE: Record<string, Partial<Record<'heelL' | 'heelR' | 'toeL' | 'toeR', number>>> = {
  split_squat_supported: { toeR: 0.08 },
};

describe('exercise demos (synthetic rig)', () => {
  const exercises = listExercises();

  it('are finite, framed by the default camera of their stated view and visibly moving', () => {
    for (const ex of exercises) {
      const cam = defaultRigCamera(ex.demo.view);
      expect(exerciseDemoCamera(ex.demo)).toEqual(cam);
      let lo = { x: 1, y: 1 }, hi = { x: 0, y: 0 }, motion = 0;
      const first = exerciseDemoFrame(ex.demo, 0).landmarks!;
      for (let i = 0; i < N; i++) {
        const t = (i / N) * ex.demo.durationSec;
        const pose = sampleDemo(ex.demo, t);
        const world = poseFromRig(pose);
        const plain = projectToImage(world, cam);
        const frame = exerciseDemoFrame(ex.demo, t);
        for (const l of [...world, ...plain, ...frame.landmarks!, ...frame.world!]) {
          expect(Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z), `${ex.id} t=${t}`).toBe(true);
        }
        frame.landmarks!.forEach((l, j) => {
          lo = { x: Math.min(lo.x, l.x), y: Math.min(lo.y, l.y) };
          hi = { x: Math.max(hi.x, l.x), y: Math.max(hi.y, l.y) };
          motion = Math.max(motion, Math.hypot(l.x - first[j]!.x, l.y - first[j]!.y));
        });
      }
      expect(lo.x, `${ex.id} left edge`).toBeGreaterThan(0.01);
      expect(lo.y, `${ex.id} top edge`).toBeGreaterThan(0.01);
      expect(hi.x, `${ex.id} right edge`).toBeLessThan(0.99);
      expect(hi.y, `${ex.id} bottom edge`).toBeLessThan(0.99);
      expect(Math.max(hi.x - lo.x, hi.y - lo.y), `${ex.id} figure size`).toBeGreaterThan(0.25);
      expect(motion, `${ex.id} visible motion`).toBeGreaterThan(0.04);
    }
    // Pure CPU (every landmark of every sampled frame of every demo): about 3 s alone, over 5 s in a full parallel run.
  }, 20_000);

  it('keep joint angles within human ranges (keyframes and measured from landmarks)', () => {
    for (const ex of exercises) {
      for (const { pose } of ex.demo.keyframes) {
        const p = pose as Record<string, number>;
        for (const [field, value] of Object.entries(p)) {
          const range = RANGES[field.replace(/[LR]$/, '')];
          expect(range, `${ex.id}: no range for ${field}`).toBeDefined();
          expect(value, `${ex.id}.${field}`).toBeGreaterThanOrEqual(range![0]);
          expect(value, `${ex.id}.${field}`).toBeLessThanOrEqual(range![1]);
        }
        if (isUpright(pose)) {
          for (const s of ['L', 'R']) {
            // an undefined ankle keeps the foot flat: implied dorsiflexion = knee − hip flexion
            const ankle = p[`ankleFlexion${s}`] ?? (p[`kneeFlexion${s}`] ?? 0) - (p[`hipFlexion${s}`] ?? 0);
            expect(ankle, `${ex.id} implied ankle ${s}`).toBeGreaterThanOrEqual(RANGES.ankleFlexion![0]);
            expect(ankle, `${ex.id} implied ankle ${s}`).toBeLessThanOrEqual(RANGES.ankleFlexion![1]);
          }
        }
      }
      for (const s of samples(ex.id)) {
        for (const k of [s.kneeL, s.kneeR]) {
          expect(k, ex.id).toBeGreaterThanOrEqual(-1);
          expect(k, ex.id).toBeLessThanOrEqual(150);
        }
        expect(Math.min(s.hipAngL, s.hipAngR), `${ex.id} trunk–thigh angle`).toBeGreaterThan(40);
      }
    }
  });

  it('keep standing feet on the ground (or on the unseen box/step) and planted feet still', () => {
    for (const ex of exercises) {
      const list = samples(ex.id);
      if (ex.demo.keyframes.every((k) => isUpright(k.pose))) {
        for (const s of list) {
          // the lowest point of the body is a foot, resting on the floor (or rootLift above it)
          expect(Math.min(s.footL, s.footR) - (s.pose.rootLift ?? 0), `${ex.id} t=${s.t.toFixed(2)}`).toBeCloseTo(0, 2);
        }
      }
      // Skating: a foot point resting on the floor for a long stretch (≥ 25% of the loop) must not slide. The first
      // and last 5% of the loop of each stretch are the swing foot touching down / lifting off and are not stance.
      const doubled = [...list, ...list];
      const trim = Math.round(N * 0.05);
      for (const key of ['heelL', 'heelR', 'toeL', 'toeR'] as const) {
        const j = { heelL: 29, heelR: 30, toeL: 31, toeR: 32 }[key];
        const limit = SKATE_ALLOWANCE[ex.id]?.[key] ?? 0.025;
        let run: { x: number; z: number }[] = [];
        const flush = () => {
          if (run.length >= N / 4) {
            const stance = run.slice(trim, run.length - trim);
            const span = Math.max(...stance.map((p) => Math.hypot(p.x - stance[0]!.x, p.z - stance[0]!.z)));
            expect(span, `${ex.id} ${key} slides`).toBeLessThanOrEqual(limit);
          }
          run = [];
        };
        for (const s of doubled) {
          if (s[key] < CONTACT) run.push(s.at(j));
          else flush();
        }
        flush();
      }
    }
  });

  /** Key position of each demo (the movement is actually shown). */
  const KEY: Record<string, (s: Sample[]) => void> = {
    marching_warm_up: (s) => {
      expect(max(s, (x) => (x.footL > 0.15 && x.footR < CONTACT ? 180 - x.hipAngL : 0))).toBeGreaterThan(50);
      expect(max(s, (x) => (x.footR > 0.15 && x.footL < CONTACT ? 180 - x.hipAngR : 0))).toBeGreaterThan(50);
    },
    ankle_knee_to_wall: (s) => {
      expect(max(s, (x) => x.heelL)).toBeLessThan(CONTACT); // front heel stays down
      expect(max(s, (x) => x.shankTiltL)).toBeGreaterThan(30); // knee travels forward over the toes
      expect(max(s, (x) => x.shankTiltL) - min(s, (x) => x.shankTiltL)).toBeGreaterThan(10);
    },
    hip_flexor_kneeling_stretch: (s) => {
      expect(max(s, (x) => x.up(25))).toBeLessThan(0.07); // back knee on the floor
      expect(max(s, (x) => Math.max(x.heelR, x.toeR))).toBeLessThan(CONTACT); // front foot flat
      expect(max(s, (x) => x.hipAngL)).toBeGreaterThan(160); // back hip extended
      expect(max(s, (x) => x.trunkFromVertical)).toBeLessThan(10); // trunk upright
    },
    glute_bridge: (s) => {
      expect(s[0]!.hipH).toBeLessThan(0.12); // starts lying down
      expect(max(s, (x) => (x.hipH > 0.2 ? Math.min(x.hipAngL, x.hipAngR) : 0))).toBeGreaterThan(165); // hips extended at the top
      expect(max(s, (x) => Math.max(x.up(11), x.up(12)))).toBeLessThan(0.12); // shoulders stay down
      expect(max(s, (x) => Math.max(x.footL, x.footR))).toBeLessThan(0.008); // feet stay planted
    },
    side_lying_hip_abduction: (s) => {
      expect(min(s, (x) => x.trunkFromVertical)).toBeGreaterThan(70);
      expect(max(s, (x) => x.up(24))).toBeLessThan(0.12); // lying on the right side
      expect(max(s, (x) => x.kneeL)).toBeLessThan(10); // top leg straight
      expect(max(s, (x) => x.up(27)) - min(s, (x) => x.up(27))).toBeGreaterThan(0.25); // top leg lifts
    },
    clamshell: (s) => {
      expect(max(s, (x) => x.kneeSep) - min(s, (x) => x.kneeSep)).toBeGreaterThan(0.15); // knees open
      expect(max(s, (x) => x.ankleSep)).toBeLessThan(0.06); // feet stay together
      expect(min(s, (x) => Math.min(x.kneeL, x.kneeR))).toBeGreaterThan(70);
    },
    banded_lateral_walk: (s) => {
      expect(min(s, (x) => Math.min(x.kneeL, x.kneeR))).toBeGreaterThan(25); // stays in a slight squat
      expect(max(s, (x) => x.ankleSep) - min(s, (x) => x.ankleSep)).toBeGreaterThan(0.15); // steps out sideways
    },
    dead_bug: (s) => {
      expect(min(s, (x) => x.trunkFromVertical)).toBeGreaterThan(80);
      expect(max(s, (x) => Math.max(x.up(11), x.up(12), x.up(23), x.up(24)))).toBeLessThan(0.12); // back on the floor
      expect(max(s, (x) => (x.kneeL < 15 ? x.pose.shoulderFlexionR ?? 0 : 0))).toBeGreaterThan(150); // opposite arm and leg
      expect(max(s, (x) => (x.kneeR < 15 ? x.pose.shoulderFlexionL ?? 0 : 0))).toBeGreaterThan(150);
    },
    side_plank_knees: (s) => {
      expect(min(s, (x) => x.up(24))).toBeLessThan(0.12); // starts with the hip down
      expect(max(s, (x) => x.up(24))).toBeGreaterThan(0.2); // hips lift
      expect(max(s, (x) => x.hipAngR)).toBeGreaterThan(165); // straight line at the top
      expect(max(s, (x) => Math.max(x.up(14), x.up(16)))).toBeLessThan(0.06); // forearm stays down
      expect(max(s, (x) => x.up(26))).toBeLessThan(0.1); // bottom knee stays down
    },
    bodyweight_box_squat: (s) => {
      expect(max(s, (x) => Math.min(x.kneeL, x.kneeR))).toBeGreaterThanOrEqual(80);
      expect(max(s, (x) => Math.max(x.heelL, x.heelR, x.toeL, x.toeR))).toBeLessThan(CONTACT); // feet flat
      expect(max(s, (x) => x.hipH) - min(s, (x) => x.hipH)).toBeGreaterThan(0.3);
    },
    tempo_squat_pause: (s) => {
      const deepest = max(s, (x) => x.kneeL);
      expect(deepest).toBeGreaterThan(75);
      expect(share(s, (x) => x.kneeL > 0.95 * deepest)).toBeGreaterThan(0.1); // the pause at the bottom
      expect(max(s, (x) => Math.max(x.heelL, x.heelR))).toBeLessThan(CONTACT);
    },
    split_squat_supported: (s) => {
      expect(max(s, (x) => x.kneeL)).toBeGreaterThan(80); // front knee
      expect(min(s, (x) => x.up(26))).toBeLessThan(0.2); // back knee lowers towards the floor
      expect(max(s, (x) => Math.max(x.heelL, x.toeL))).toBeLessThan(0.006); // front foot flat
      expect(min(s, (x) => x.heelR)).toBeGreaterThan(0.05); // back heel up
    },
    lateral_step_down: (s) => {
      expect(min(s, (x) => x.footL)).toBeGreaterThan(0.1); // stance foot on the (unseen) step...
      expect(max(s, (x) => x.footL)).toBeLessThan(0.17);
      expect(max(s, (x) => x.footL) - min(s, (x) => x.footL)).toBeLessThan(0.04); // ...which does not move
      expect(min(s, (x) => x.heelR)).toBeLessThan(CONTACT); // free heel taps the floor
      expect(max(s, (x) => x.footR)).toBeGreaterThan(0.08); // and hovers at the top
      expect(max(s, (x) => x.kneeL)).toBeGreaterThan(50);
    },
    single_leg_balance: (s) => {
      expect(share(s, (x) => x.footR > 0.06 && x.footL < CONTACT)).toBeGreaterThan(0.25);
      expect(share(s, (x) => x.footL > 0.06 && x.footR < CONTACT)).toBeGreaterThan(0.25);
    },
    snap_down_soft_landing: (s) => {
      expect(max(s, (x) => Math.max(x.toeL, x.toeR))).toBeLessThan(0.006); // never leaves the ground
      expect(max(s, (x) => x.heelL)).toBeGreaterThan(0.05); // starts on the balls of the feet
      expect(share(s, (x) => Math.min(x.kneeL, x.kneeR) > 55 && Math.max(x.heelL, x.heelR) < CONTACT)).toBeGreaterThan(0.2); // landing hold, feet flat
    },
    drop_landing_stick: (s) => {
      expect(Math.min(s[0]!.footL, s[0]!.footR)).toBeGreaterThan(0.2); // starts on the (unseen) box
      expect(share(s, (x) => Math.max(x.footL, x.footR) < CONTACT && Math.min(x.kneeL, x.kneeR) > 60)).toBeGreaterThan(0.2); // stuck landing on both feet
      expect(max(s, (x) => Math.abs(x.pose.kneeValgusL ?? 0) + Math.abs(x.pose.kneeValgusR ?? 0))).toBe(0); // knees in line
    },
    calf_raise: (s) => {
      expect(max(s, (x) => Math.min(x.heelL, x.heelR))).toBeGreaterThan(0.08); // heels lift
      expect(max(s, (x) => Math.max(x.toeL, x.toeR))).toBeLessThan(CONTACT); // toes stay down
      expect(max(s, (x) => Math.max(x.kneeL, x.kneeR))).toBeLessThan(10);
    },
    a_march_posture: (s) => {
      expect(max(s, (x) => (x.toeR < CONTACT ? 180 - x.hipAngL : 0))).toBeGreaterThan(75); // thigh to about horizontal
      expect(max(s, (x) => (x.toeL < CONTACT ? 180 - x.hipAngR : 0))).toBeGreaterThan(75);
      expect(min(s, (x) => Math.min(x.heelL, x.heelR))).toBeGreaterThan(0.01); // on the balls of the feet
    },
    quick_step_cadence_drill: (s) => {
      expect(getExercise('quick_step_cadence_drill')!.demo.durationSec).toBeLessThanOrEqual(1); // quick steps
      expect(max(s, (x) => x.footL)).toBeGreaterThan(0.03);
      expect(max(s, (x) => x.footR)).toBeGreaterThan(0.03);
      expect(max(s, (x) => Math.min(x.footL, x.footR))).toBeLessThan(CONTACT); // one foot always down
    },
  };

  it('reach the key position of every exercise', () => {
    expect(Object.keys(KEY).sort()).toEqual(exercises.map((e) => e.id).sort());
    for (const ex of exercises) {
      try {
        KEY[ex.id]!(samples(ex.id));
      } catch (err) {
        throw new Error(`${ex.id}: ${(err as Error).message}`);
      }
    }
  });
});

describe('demo floor line', () => {
  const FEET = [29, 30, 31, 32];
  /** Lowest point of the feet in the image (largest y) over the clip, normalised. */
  const lowestFoot = (ex: Exercise, from = 0, to = 1): number => {
    let y = -Infinity;
    for (let i = 0; i <= 80; i++) {
      const t = ex.demo.durationSec * (from + ((to - from) * i) / 80);
      const lm = exerciseDemoFrame(ex.demo, t).landmarks!;
      for (const j of FEET) y = Math.max(y, lm[j]!.y);
    }
    return y;
  };

  it('sits where the feet meet the floor for every demo standing on the floor', () => {
    for (const ex of listExercises()) {
      const floor = exerciseDemoFloorY(ex.demo);
      expect(floor, ex.id).toBeGreaterThan(0.5);
      expect(floor, ex.id).toBeLessThan(1);
      // feet never go below the floor line
      expect(lowestFoot(ex), ex.id).toBeLessThanOrEqual(floor);
    }
    for (const id of ['bodyweight_box_squat', 'calf_raise', 'single_leg_balance']) {
      const ex = getExercise(id)!;
      expect(exerciseDemoFloorY(ex.demo) - lowestFoot(ex), id).toBeLessThan(0.012);
    }
  });

  it('shows the box height under a drop landing: the feet start above the floor line and land on it', () => {
    const ex = getExercise('drop_landing_stick')!;
    const floor = exerciseDemoFloorY(ex.demo);
    const start = exerciseDemoFrame(ex.demo, 0).landmarks!;
    expect(floor - Math.max(...FEET.map((j) => start[j]!.y))).toBeGreaterThan(0.05);
    expect(floor - lowestFoot(ex)).toBeLessThan(0.012);
  });
});
