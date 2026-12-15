/**
 * Pose interpolation and exercise-demo sampling.
 * - Numeric fields are interpolated linearly; a field missing on one side counts as 0 (neutral), except:
 *   knee/hip flexion of a pelvisDrop-driven leg take their solved values, and an undefined (auto-flat) ankle
 *   takes its flat-foot value (knee − hip), so mixing explicit and implicit keyframes does not jump.
 * - Fields undefined on both sides stay undefined (keeps auto-flat feet and drop-driven legs).
 * - sampleDemo eases between keyframes (cosine in/out) and loops when `demo.loop`.
 */
import type { ExerciseDemo, RigPose, Side } from '../types';
import { resolveLegAngles } from './kinematics';
import { easeInOut } from '../util/math';

type PoseRecord = Record<string, number | undefined>;

function implicitValue(pose: RigPose, key: string): number {
  const side: Side | null = key.endsWith('L') ? 'left' : key.endsWith('R') ? 'right' : null;
  if (side && (key.startsWith('kneeFlexion') || key.startsWith('hipFlexion') || key.startsWith('ankleFlexion'))) {
    const a = resolveLegAngles(pose, side);
    if (key.startsWith('kneeFlexion')) return a.kneeFlexion;
    if (key.startsWith('hipFlexion')) return a.hipFlexion;
    return a.ankleFlexion ?? a.kneeFlexion - a.hipFlexion;
  }
  return 0;
}

export function interpolateRigPose(a: RigPose, b: RigPose, t: number): RigPose {
  const ra = a as PoseRecord, rb = b as PoseRecord;
  const out: PoseRecord = {};
  const keys = new Set([...Object.keys(ra), ...Object.keys(rb)]);
  for (const k of keys) {
    const va = ra[k], vb = rb[k];
    const fa = va !== undefined && Number.isFinite(va);
    const fb = vb !== undefined && Number.isFinite(vb);
    if (!fa && !fb) continue;
    const x = fa ? va! : implicitValue(a, k);
    const y = fb ? vb! : implicitValue(b, k);
    out[k] = x + (y - x) * t;
  }
  return out as RigPose;
}

/** Pose of an exercise demo at time `timeSec` (loops when demo.loop). */
export function sampleDemo(demo: ExerciseDemo, timeSec: number): RigPose {
  const kfs = [...demo.keyframes].filter((k) => Number.isFinite(k.t)).sort((p, q) => p.t - q.t);
  if (kfs.length === 0) return {};
  if (kfs.length === 1 || !(demo.durationSec > 0) || !Number.isFinite(timeSec)) return { ...kfs[0]!.pose };
  let u = timeSec / demo.durationSec;
  if (demo.loop) u = u - Math.floor(u);
  else u = Math.min(1, Math.max(0, u));
  const first = kfs[0]!, last = kfs[kfs.length - 1]!;
  if (u <= first.t || u >= last.t) {
    if (!demo.loop) return { ...(u <= first.t ? first : last).pose };
    // Wrap from the last keyframe to the first across the loop boundary.
    const span = first.t + 1 - last.t;
    const local = span > 0 ? (u >= last.t ? u - last.t : u + 1 - last.t) / span : 0;
    return interpolateRigPose(last.pose, first.pose, easeInOut(local));
  }
  for (let i = 0; i < kfs.length - 1; i++) {
    const p = kfs[i]!, q = kfs[i + 1]!;
    if (u >= p.t && u <= q.t) {
      const span = q.t - p.t;
      return interpolateRigPose(p.pose, q.pose, span > 0 ? easeInOut((u - p.t) / span) : 1);
    }
  }
  return { ...last.pose };
}
