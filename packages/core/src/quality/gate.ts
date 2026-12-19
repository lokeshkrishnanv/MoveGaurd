/**
 * Camera quality gate (docs/ANALYSIS_SPEC.md §13). Pure functions over a rolling window of
 * live-smoothed frames plus pixel statistics computed by the app.
 *
 * - Fewer than 10 frames → every check is `pending` (never a failure).
 * - Pose-based checks use the frames where a pose was detected; geometry is in pixel space
 *   (X = x·width, Y = y·height). Edges (`edge`) are reported in RAW camera-frame terms: flip left/right
 *   when highlighting them on a mirrored preview. Instructions are from the user's point of view (see copy.ts).
 * - `lighting` and `camera_motion` use the latest 5 `stats` samples (medians). Missing person/background luma
 *   skips only the backlight rule. Without any `backgroundMotion`, camera_motion is `pending` and not required
 *   (best effort, labelled "not being checked"); without any stats, lighting is `pending` and blocks.
 *   A moving background warns from `backgroundMotionMax`; it blocks only when severe (`backgroundMotionFail`)
 *   over at least `motionFailSamples` samples, so a person walking past or a light flicker never holds the start.
 * - `stability` is evaluated only when `expectStill` (otherwise `pass`, "Not checked while moving") and not for
 *   side-on protocols (running: the person may already be running during setup). It warns from
 *   `stabilityRmsTL` and blocks only for large movement or jitter (`stabilityFailRmsTL`, e.g. walking about, or
 *   landmarks jumping in poor light); ordinary sway or a practice squat stays advice only.
 * - `allRequiredPass`: every required check is `pass` or `warn`. `primaryIssue`: first failing required check in
 *   the order person_present, full_body, distance, view_angle, framing, lighting, occlusion, camera_motion, stability.
 */
import type {
  BodyRegion,
  CameraView,
  DetectedView,
  FrameEdge,
  FrameStats,
  Landmark,
  QualityCheckId,
  QualityCheckResult,
  QualityInput,
  QualityReport,
} from '../types';
import { BODY_REGIONS, FULL_BODY_GATE, LOWER_LIMB, REQUIRED_FOR_ANALYSIS } from '../pose/landmarks';
import { median } from '../util/math';
import { COPY, moveToward, regionList, regionVerb, sortRegions } from './copy';

/** Thresholds of ANALYSIS_SPEC §13 (dev defaults). */
export const QUALITY_THRESHOLDS = {
  minFrames: 10,
  personPresentRatio: 0.8,
  fullBodyVisibility: 0.5,
  fullBodyMargin: 0.02,
  fullBodyRatio: 0.8,
  distanceMin: 0.5,
  distanceMax: 0.9,
  midHipXMin: 0.3,
  midHipXMax: 0.7,
  maxRollDeg: 8,
  lumaMin: 40,
  lumaMax: 245,
  lumaStdMin: 18,
  personToBackgroundLuma: 0.6,
  lowerLimbVisibility: 0.6,
  requiredVisibility: 0.5,
  maxLowVisibilityShare: 0.3,
  stabilityRmsTL: 0.035,
  /** blocking stability limit: about ±16 px of knee/ankle jitter at 720p and a normal distance (twice the warning) */
  stabilityFailRmsTL: 0.08,
  backgroundMotionMax: 12,
  /** blocking camera-motion limit (mean absolute luma change of the background between samples, 0–255) */
  backgroundMotionFail: 24,
  /** samples needed before camera motion may block (about 0.75 s at 4 samples per second) */
  motionFailSamples: 3,
  frontalSWR: 0.5,
  sagittalSWR: 0.4,
  midHipYMin: 0.35,
  midHipYMax: 0.75,
  statsSamples: 5,
} as const;

/**
 * Gate timing (ANALYSIS_SPEC §13): quality window, continuous pass before the countdown, failures short enough
 * to ignore, and the hold-steady countdown. The app's live pipeline uses these values.
 * `graceFrameIntervals`: on slow devices (about 1 to 3 fps) the grace grows to this many recent frame intervals,
 * so one noisy or late frame never cancels the countdown.
 */
export const QUALITY_GATE_TIMING = {
  windowMs: 1000,
  holdMs: 700,
  graceMs: 400,
  graceFrameIntervals: 1.5,
  countdownMs: 3000,
} as const;

/** Recent update intervals used to estimate the frame interval (median, so one long pause does not count). */
const GATE_INTERVAL_SAMPLES = 5;

/** Display / priority order of the checks. */
export const QUALITY_CHECK_ORDER: readonly QualityCheckId[] = [
  'person_present',
  'full_body',
  'distance',
  'view_angle',
  'framing',
  'lighting',
  'occlusion',
  'camera_motion',
  'stability',
];

const Q = QUALITY_THRESHOLDS;
const REGION_OF: readonly (BodyRegion | null)[] = (() => {
  const r: (BodyRegion | null)[] = new Array(33).fill(null);
  for (const [name, idx] of Object.entries(BODY_REGIONS) as [BodyRegion, readonly number[]][]) for (const j of idx) r[j] = name;
  return r;
})();
const ARM_CHECK = [13, 14, 15, 16];
/** Side-on, the far limbs are hidden behind the body: side-view checks use the side facing the camera. */
const CHAIN = { left: [11, 23, 25, 27, 29, 31], right: [12, 24, 26, 28, 30, 32] } as const;
const ARM_OF = { left: [13, 15], right: [14, 16] } as const;
function nearSide(present: readonly Landmark[][]): 'left' | 'right' {
  let l = 0, r = 0;
  for (const f of present) {
    for (const j of CHAIN.left) l += finiteLm(f[j]) ? f[j]!.visibility : 0;
    for (const j of CHAIN.right) r += finiteLm(f[j]) ? f[j]!.visibility : 0;
  }
  return l >= r ? 'left' : 'right';
}
interface CheckSets { gate: readonly number[]; arms: readonly number[]; lowerLimb: readonly number[]; required: readonly number[]; stability: readonly number[] }
function setsFor(w: { present: Landmark[][] }, view: CameraView): CheckSets {
  if (view !== 'sagittal') return { gate: FULL_BODY_GATE, arms: ARM_CHECK, lowerLimb: LOWER_LIMB, required: REQUIRED_FOR_ANALYSIS, stability: [25, 26, 27, 28] };
  const side = nearSide(w.present);
  const chain = CHAIN[side];
  return { gate: [0, ...chain], arms: ARM_OF[side], lowerLimb: chain.slice(1), required: chain, stability: [chain[2]!, chain[3]!] };
}

const finiteLm = (l: Landmark | undefined): l is Landmark =>
  !!l && Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.visibility);
const usable = (l: Landmark | undefined): l is Landmark =>
  finiteLm(l) && l.visibility >= 0.5 && l.x >= -0.05 && l.x <= 1.05 && l.y >= -0.05 && l.y <= 1.05;

interface WindowInfo {
  present: Landmark[][];
  presentRatio: number;
  width: number;
  height: number;
  tl: number | null;
  swr: number | null;
  detectedView: DetectedView;
  midHipX: number | null;
  midHipY: number | null;
  /** sign of the facing direction along raw +x (side-on), 0 if unknown */
  facing: -1 | 0 | 1;
}

function analyseWindow(input: QualityInput): WindowInfo {
  const { width, height } = input.video;
  const present = input.frames.flatMap((f) => (f.landmarks && f.landmarks.length >= 33 ? [f.landmarks] : []));
  const tls: number[] = [], swrs: number[] = [], hx: number[] = [], hy: number[] = [], face: number[] = [];
  for (const l of present) {
    const [ls, rs, lh, rh] = [l[11], l[12], l[23], l[24]];
    if (finiteLm(lh) && finiteLm(rh)) {
      hx.push((lh.x + rh.x) / 2);
      hy.push((lh.y + rh.y) / 2);
    }
    if (usable(ls) && usable(rs) && usable(lh) && usable(rh)) {
      const tl = Math.hypot(((ls.x + rs.x - lh.x - rh.x) / 2) * width, ((ls.y + rs.y - lh.y - rh.y) / 2) * height);
      if (tl > 0) {
        tls.push(tl);
        swrs.push(Math.hypot((ls.x - rs.x) * width, (ls.y - rs.y) * height) / tl);
      }
    }
    const [n, le, re] = [l[0], l[7], l[8]];
    if (usable(n) && usable(le) && usable(re)) face.push((n.x - (le.x + re.x) / 2) * width);
  }
  const swr = swrs.length ? median(swrs) : null;
  const detectedView: DetectedView = swr === null ? 'ambiguous' : swr >= Q.frontalSWR ? 'frontal' : swr <= Q.sagittalSWR ? 'sagittal' : 'ambiguous';
  const f = face.length ? median(face) : 0;
  return {
    present,
    presentRatio: input.frames.length ? present.length / input.frames.length : 0,
    width,
    height,
    tl: tls.length ? median(tls) : null,
    swr,
    detectedView,
    midHipX: hx.length ? median(hx) : null,
    midHipY: hy.length ? median(hy) : null,
    facing: f > 0 ? 1 : f < 0 ? -1 : 0,
  };
}

const result = (id: QualityCheckId, status: QualityCheckResult['status'], required: boolean, message: string, extra: Partial<QualityCheckResult> = {}): QualityCheckResult => {
  const r: QualityCheckResult = { id, status, required, message };
  for (const [k, v] of Object.entries(extra)) if (v !== undefined) (r as unknown as Record<string, unknown>)[k] = v;
  return r;
};
const pending = (id: QualityCheckId, required = true, message: string = COPY.pending) => result(id, 'pending', required, message);

/** The view used for direction words: the protocol view when the detected view is ambiguous. */
const phrasingView = (w: WindowInfo, protocolView: CameraView): CameraView => (w.detectedView === 'ambiguous' ? protocolView : w.detectedView);

function edgeOf(l: Landmark): FrameEdge | null {
  const m = Q.fullBodyMargin;
  const out: [FrameEdge, number][] = [['bottom', l.y - (1 - m)], ['top', m - l.y], ['left', m - l.x], ['right', l.x - (1 - m)]];
  let best: FrameEdge | null = null, bestV = 0;
  for (const [e, v] of out) if (v > bestV) { best = e; bestV = v; }
  return best;
}

function edgeFix(edge: FrameEdge | undefined, regions: readonly BodyRegion[], view: CameraView, facing: -1 | 0 | 1, opposite: boolean): string {
  const what = regionList(regions).toLowerCase();
  const verb = regionVerb(regions);
  if (opposite) return view === 'sagittal' ? COPY.full_body.tooBigFixSide : COPY.full_body.tooBigFix;
  if (edge === 'bottom') return `Move the camera back or tilt it down so your ${what} ${verb} visible.`;
  if (edge === 'top') return `Move the camera back or tilt it up so your ${what} ${verb} visible.`;
  if (edge === 'left') return `${moveToward(1, view, facing)} so your whole body is in the frame.`;
  if (edge === 'right') return `${moveToward(-1, view, facing)} so your whole body is in the frame.`;
  return `Make sure nothing is blocking your ${what} and that the room is well lit.`;
}

function checkFullBody(w: WindowInfo, protocolView: CameraView): QualityCheckResult {
  const n = w.present.length;
  const sets = setsFor(w, protocolView);
  const GATE = sets.gate, ARMS = sets.arms;
  const BODY_CHECK = [...GATE, ...ARMS];
  const GATE_SET = new Set(GATE);
  const ok = (l: Landmark | undefined) =>
    finiteLm(l) && l.visibility >= Q.fullBodyVisibility && l.x >= Q.fullBodyMargin && l.x <= 1 - Q.fullBodyMargin && l.y >= Q.fullBodyMargin && l.y <= 1 - Q.fullBodyMargin;
  const fails = new Map<number, number>();
  const gateEdges = new Map<FrameEdge, number>();
  const armEdges = new Map<FrameEdge, number>();
  const edgesByLandmark = new Map<number, Set<FrameEdge>>();
  let passFrames = 0;
  for (const l of w.present) {
    let all = true;
    for (const j of BODY_CHECK) {
      if (ok(l[j])) continue;
      fails.set(j, (fails.get(j) ?? 0) + 1);
      const inGate = GATE_SET.has(j);
      if (inGate) all = false;
      const e = finiteLm(l[j]) ? edgeOf(l[j]!) : null;
      if (e) {
        const edges = inGate ? gateEdges : armEdges;
        edges.set(e, (edges.get(e) ?? 0) + 1);
        if (!edgesByLandmark.has(j)) edgesByLandmark.set(j, new Set());
        edgesByLandmark.get(j)!.add(e);
      }
    }
    if (all) passFrames++;
  }
  const passRatio = passFrames / n;
  const view = phrasingView(w, protocolView);
  const failingRegions = (idx: readonly number[], minShare: number) =>
    sortRegions(idx.filter((j) => (fails.get(j) ?? 0) / n > minShare).map((j) => REGION_OF[j]!).filter(Boolean));
  const mainEdge = (edges: Map<FrameEdge, number>): FrameEdge | undefined => {
    let best: FrameEdge | undefined, bestN = 0;
    for (const [e, c] of edges) if (c > bestN) { best = e; bestN = c; }
    return best;
  };
  if (passRatio >= Q.fullBodyRatio) {
    const arms = failingRegions(ARMS, 0.1);
    if (arms.length) {
      return result('full_body', 'warn', true, COPY.full_body.armsWarn, { fix: COPY.full_body.armsFix, value: passRatio, regions: arms, edge: mainEdge(armEdges) });
    }
    return result('full_body', 'pass', true, COPY.full_body.pass, { value: passRatio });
  }
  let regions = failingRegions(GATE, 1 - Q.fullBodyRatio);
  if (!regions.length) {
    // Different landmarks fail in different frames: report the most frequent offenders.
    const worst = Math.max(...GATE.map((j) => fails.get(j) ?? 0));
    regions = sortRegions(GATE.filter((j) => (fails.get(j) ?? 0) === worst).map((j) => REGION_OF[j]!));
  }
  regions = sortRegions([...regions, ...failingRegions(ARMS, 0.5)]);
  const edge = mainEdge(gateEdges);
  // Leaving through opposite edges means the body is too big for the frame: step back instead of tilting.
  const failingEdges = new Set<FrameEdge>();
  for (const j of GATE) {
    if ((fails.get(j) ?? 0) / n > 1 - Q.fullBodyRatio) for (const e of edgesByLandmark.get(j) ?? []) failingEdges.add(e);
  }
  const opposite = (failingEdges.has('top') && failingEdges.has('bottom')) || (failingEdges.has('left') && failingEdges.has('right'));
  const message = `${regionList(regions)} ${regionVerb(regions)} ${edge ? 'out of frame' : 'not clearly visible'}`;
  return result('full_body', 'fail', true, message, { fix: edgeFix(edge, regions, view, w.facing, opposite), value: passRatio, regions, edge });
}

function checkDistance(w: WindowInfo, view: CameraView): QualityCheckResult {
  const hs: number[] = [], top: number[] = [], bottom: number[] = [];
  for (const l of w.present) {
    const nose = l[0];
    let maxY = -Infinity;
    for (let j = 27; j <= 32; j++) if (finiteLm(l[j])) maxY = Math.max(maxY, l[j]!.y);
    if (!finiteLm(nose) || !Number.isFinite(maxY)) continue;
    hs.push(maxY - nose.y);
    top.push(nose.y);
    bottom.push(maxY);
  }
  if (!hs.length) return pending('distance');
  const h = median(hs);
  const edgeBoth = median(top) < Q.fullBodyMargin && median(bottom) > 1 - Q.fullBodyMargin;
  const side = view === 'sagittal';
  if (h > Q.distanceMax || edgeBoth) {
    return result('distance', 'fail', true, COPY.distance.tooClose, { fix: side ? COPY.distance.tooCloseFixSide : COPY.distance.tooCloseFix, value: h });
  }
  if (h < Q.distanceMin) {
    return result('distance', 'fail', true, COPY.distance.tooFar, { fix: side ? COPY.distance.tooFarFixSide : COPY.distance.tooFarFix, value: h });
  }
  return result('distance', 'pass', true, COPY.distance.pass, { value: h });
}

function checkViewAngle(w: WindowInfo, protocolView: CameraView): QualityCheckResult {
  if (w.swr === null) return pending('view_angle');
  const C = COPY.view_angle;
  const sideOk = protocolView === 'sagittal' && w.detectedView === 'ambiguous';
  if (w.detectedView !== protocolView && !sideOk) {
    const message = w.detectedView === 'ambiguous' ? C.angled : w.detectedView === 'sagittal' ? C.sideOn : C.facing;
    return result('view_angle', 'fail', true, message, { fix: protocolView === 'frontal' ? C.faceFix : C.sideFix, value: w.swr });
  }
  if (w.midHipY !== null && (w.midHipY < Q.midHipYMin || w.midHipY > Q.midHipYMax)) {
    return result('view_angle', 'fail', true, w.midHipY < Q.midHipYMin ? C.tooLow : C.tooHigh, { fix: C.heightFix, value: w.swr });
  }
  return result('view_angle', 'pass', true, protocolView === 'frontal' ? C.passFrontal : C.passSide, { value: w.swr });
}

function lineAngleDeg(a: Landmark, b: Landmark, width: number, height: number): number | null {
  const dx = (b.x - a.x) * width, dy = (b.y - a.y) * height;
  if (Math.hypot(dx, dy) < 1e-6 || Math.abs(dx) < Math.abs(dy)) return null;
  let deg = (Math.atan2(dy, dx) * 180) / Math.PI;
  if (deg > 90) deg -= 180;
  if (deg < -90) deg += 180;
  return deg;
}

function checkFraming(w: WindowInfo, protocolView: CameraView): QualityCheckResult {
  if (w.midHipX === null) return pending('framing');
  const view = phrasingView(w, protocolView);
  const C = COPY.framing;
  if (w.midHipX < Q.midHipXMin || w.midHipX > Q.midHipXMax) {
    const dir: 1 | -1 = w.midHipX < Q.midHipXMin ? 1 : -1;
    // Off-centre only blocks when the body is close to the edge; full-body visibility is checked separately.
    const far = w.midHipX < 0.15 || w.midHipX > 0.85;
    return result('framing', far ? 'fail' : 'warn', true, C.offCentre, { fix: `${moveToward(dir, view, w.facing)}.`, value: w.midHipX });
  }
  if (w.detectedView === 'frontal') {
    const rolls: number[] = [];
    for (const l of w.present) {
      const parts: number[] = [];
      if (usable(l[11]) && usable(l[12])) { const a = lineAngleDeg(l[12]!, l[11]!, w.width, w.height); if (a !== null) parts.push(a); }
      if (usable(l[23]) && usable(l[24])) { const a = lineAngleDeg(l[24]!, l[23]!, w.width, w.height); if (a !== null) parts.push(a); }
      if (parts.length) rolls.push(parts.reduce((s, v) => s + v, 0) / parts.length);
    }
    const roll = rolls.length ? Math.abs(median(rolls)) : 0;
    if (roll > Q.maxRollDeg) return result('framing', 'warn', true, C.tilted, { fix: C.tiltedFix, value: w.midHipX });
  }
  return result('framing', 'pass', true, C.pass, { value: w.midHipX });
}

function recentStats(stats: readonly FrameStats[]): FrameStats[] {
  return stats.slice(-Q.statsSamples);
}

function checkLighting(stats: readonly FrameStats[]): QualityCheckResult {
  const C = COPY.lighting;
  const s = recentStats(stats).filter((x) => Number.isFinite(x.meanLuma));
  if (!s.length) return pending('lighting', true, C.pending);
  const mean = median(s.map((x) => x.meanLuma));
  const std = median(s.map((x) => x.lumaStd).filter((v) => Number.isFinite(v)));
  const pb = s.filter((x) => Number.isFinite(x.personLuma) && Number.isFinite(x.backgroundLuma) && (x.backgroundLuma as number) > 0);
  const ratio = pb.length ? median(pb.map((x) => (x.personLuma as number) / (x.backgroundLuma as number))) : null;
  if (mean < Q.lumaMin) return result('lighting', 'fail', true, C.dark, { fix: C.darkFix, value: mean });
  if (ratio !== null && ratio < Q.personToBackgroundLuma) return result('lighting', 'warn', true, C.backlit, { fix: C.backlitFix, value: mean });
  if (mean > Q.lumaMax) return result('lighting', 'fail', true, C.bright, { fix: C.brightFix, value: mean });
  if (Number.isFinite(std) && std < Q.lumaStdMin) return result('lighting', 'warn', true, C.flat, { fix: C.flatFix, value: mean });
  return result('lighting', 'pass', true, C.pass, { value: mean });
}

function checkOcclusion(w: WindowInfo, protocolView: CameraView): QualityCheckResult {
  const n = w.present.length;
  const sets = setsFor(w, protocolView);
  const LIMB = sets.lowerLimb, REQ = sets.required;
  let llSum = 0;
  const low = new Map<number, number>();
  for (const l of w.present) {
    let s = 0;
    for (const j of LIMB) s += finiteLm(l[j]) ? l[j]!.visibility : 0;
    llSum += s / LIMB.length;
    for (const j of REQ) if (!finiteLm(l[j]) || l[j]!.visibility < Q.requiredVisibility) low.set(j, (low.get(j) ?? 0) + 1);
  }
  const ll = llSum / n;
  const hidden = REQ.filter((j) => (low.get(j) ?? 0) / n > Q.maxLowVisibilityShare);
  const C = COPY.occlusion;
  if (ll >= Q.lowerLimbVisibility && !hidden.length) return result('occlusion', 'pass', true, C.pass, { value: ll });
  const regions = sortRegions(hidden.map((j) => REGION_OF[j]!).filter(Boolean));
  const legs = ll < Q.lowerLimbVisibility || hidden.some((j) => LIMB.includes(j));
  return result('occlusion', 'fail', true, legs ? C.legs : C.body, { fix: legs ? C.legsFix : C.bodyFix, value: ll, regions: regions.length ? regions : undefined });
}

function checkStability(w: WindowInfo, expectStill: boolean, protocolView: CameraView = 'frontal'): QualityCheckResult {
  const C = COPY.stability;
  if (!expectStill || protocolView === 'sagittal') return result('stability', 'pass', true, C.notChecked);
  if (!w.tl) return pending('stability');
  const idx = setsFor(w, protocolView).stability;
  let sq = 0, cnt = 0;
  for (const j of idx) {
    const pts = w.present.map((l) => l[j]).filter(usable);
    if (pts.length < 2) continue;
    const mx = pts.reduce((s, p) => s + p.x, 0) / pts.length;
    const my = pts.reduce((s, p) => s + p.y, 0) / pts.length;
    for (const p of pts) {
      sq += ((p.x - mx) * w.width) ** 2 + ((p.y - my) * w.height) ** 2;
      cnt++;
    }
  }
  if (!cnt) return pending('stability');
  const rms = Math.sqrt(sq / cnt) / w.tl;
  if (rms < Q.stabilityRmsTL) return result('stability', 'pass', true, C.pass, { value: rms });
  if (rms < Q.stabilityFailRmsTL) return result('stability', 'warn', true, C.fail, { fix: C.fix, value: rms });
  return result('stability', 'fail', true, C.severe, { fix: C.severeFix, value: rms });
}

function checkCameraMotion(stats: readonly FrameStats[]): QualityCheckResult {
  const C = COPY.camera_motion;
  const s = recentStats(stats);
  const m = s.map((x) => x.backgroundMotion).filter((v): v is number => v !== undefined && Number.isFinite(v));
  if (!s.length) return pending('camera_motion', true, C.pending);
  if (!m.length) return result('camera_motion', 'pending', false, C.unavailable);
  const v = median(m);
  if (v < Q.backgroundMotionMax) return result('camera_motion', 'pass', true, C.pass, { value: v });
  if (v >= Q.backgroundMotionFail && m.length >= Q.motionFailSamples) {
    return result('camera_motion', 'fail', true, C.severe, { fix: C.severeFix, value: v });
  }
  return result('camera_motion', 'warn', true, C.fail, { fix: C.fix, value: v });
}

/** Evaluate every check for the current window. Never throws on empty input (returns 'pending'). */
export function evaluateQuality(input: QualityInput): QualityReport {
  const frames = Array.isArray(input?.frames) ? input.frames : [];
  const stats = Array.isArray(input?.stats) ? input.stats : [];
  const protocolView: CameraView = input?.protocol?.view === 'sagittal' ? 'sagittal' : 'frontal';
  const video = input?.video && input.video.width > 0 && input.video.height > 0 ? input.video : { width: 1, height: 1, mirrored: false };
  const safe: QualityInput = { frames, stats, video, protocol: { view: protocolView, type: input?.protocol?.type ?? 'squat' }, expectStill: !!input?.expectStill };

  let checks: QualityCheckResult[];
  let detectedView: DetectedView = 'ambiguous';
  if (frames.length < Q.minFrames) {
    checks = QUALITY_CHECK_ORDER.map((id) => pending(id, true, id === 'person_present' ? COPY.person_present.pending : COPY.pending));
  } else {
    const w = analyseWindow(safe);
    detectedView = w.detectedView;
    const personOk = w.presentRatio >= Q.personPresentRatio;
    const person = personOk
      ? result('person_present', 'pass', true, COPY.person_present.pass, { value: w.presentRatio })
      : result('person_present', 'fail', true, COPY.person_present.fail, { fix: COPY.person_present.fix, value: w.presentRatio });
    const enoughPose = w.present.length >= Q.minFrames;
    const view = phrasingView(w, protocolView);
    const byId: Record<QualityCheckId, QualityCheckResult> = {
      person_present: person,
      full_body: enoughPose ? checkFullBody(w, protocolView) : pending('full_body'),
      distance: enoughPose ? checkDistance(w, view) : pending('distance'),
      view_angle: enoughPose ? checkViewAngle(w, protocolView) : pending('view_angle'),
      framing: enoughPose ? checkFraming(w, protocolView) : pending('framing'),
      lighting: checkLighting(stats),
      occlusion: enoughPose ? checkOcclusion(w, protocolView) : pending('occlusion'),
      camera_motion: checkCameraMotion(stats),
      stability: enoughPose ? checkStability(w, safe.expectStill, protocolView) : pending('stability'),
    };
    checks = QUALITY_CHECK_ORDER.map((id) => byId[id]);
  }
  const allRequiredPass = checks.every((c) => !c.required || c.status === 'pass' || c.status === 'warn');
  const primaryIssue = checks.find((c) => c.required && c.status === 'fail');
  const report: QualityReport = { checks, allRequiredPass, detectedView };
  if (primaryIssue) report.primaryIssue = primaryIssue;
  return report;
}

export interface GateState {
  /** true once all required checks passed continuously for `holdMs` */
  open: boolean;
  /** ms of continuous passing so far */
  passingForMs: number;
  /** remaining countdown before recording starts, when open */
  countdownMs: number | null;
}

/** Stateful helper implementing "pass continuously for `holdMs`, then a 3 s hold-steady countdown". */
export class QualityGate {
  private passingSince: number | null = null;
  private failSince: number | null = null;
  private lastUpdateAt: number | null = null;
  private intervals: number[] = [];

  /**
   * holdMs: continuous passing before the countdown (short, so capture starts quickly once the person is in place).
   * graceMs: a failure shorter than this (one noisy frame, a hand passing the lens) is ignored instead of resetting.
   * graceFrameIntervals: the grace is at least this many recent update intervals, so at 1 to 3 fps (where 400 ms is
   * shorter than one frame) a single bad frame is still ignored. Each update() is taken as one frame.
   */
  constructor(
    public holdMs: number = QUALITY_GATE_TIMING.holdMs,
    public countdownMs: number = QUALITY_GATE_TIMING.countdownMs,
    public graceMs: number = QUALITY_GATE_TIMING.graceMs,
    public graceFrameIntervals: number = QUALITY_GATE_TIMING.graceFrameIntervals,
  ) {}

  /** The grace in force: the larger of `graceMs` and `graceFrameIntervals` × the median recent update interval. */
  get effectiveGraceMs(): number {
    if (!this.intervals.length) return this.graceMs;
    return Math.max(this.graceMs, this.graceFrameIntervals * median(this.intervals));
  }

  update(report: QualityReport, nowMs: number): GateState {
    if (!Number.isFinite(nowMs)) return { open: false, passingForMs: 0, countdownMs: null };
    this.noteUpdate(nowMs);
    if (!report.allRequiredPass) {
      if (this.passingSince === null) return { open: false, passingForMs: 0, countdownMs: null };
      if (this.failSince === null) this.failSince = nowMs;
      if (nowMs - this.failSince >= this.effectiveGraceMs) {
        this.passingSince = null;
        this.failSince = null;
        return { open: false, passingForMs: 0, countdownMs: null };
      }
      // brief blip: keep the gate state as if still passing
    } else {
      this.failSince = null;
    }
    if (this.passingSince === null || nowMs < this.passingSince) this.passingSince = nowMs;
    const passingForMs = nowMs - this.passingSince;
    if (passingForMs < this.holdMs) return { open: false, passingForMs, countdownMs: null };
    const remaining = Math.max(0, this.countdownMs - (passingForMs - this.holdMs));
    return { open: true, passingForMs, countdownMs: remaining };
  }

  /** Clear the gate. The frame-interval estimate starts again too (a pause or a new camera is not a frame interval). */
  reset(): void {
    this.passingSince = null;
    this.failSince = null;
    this.lastUpdateAt = null;
    this.intervals = [];
  }

  private noteUpdate(nowMs: number): void {
    if (this.lastUpdateAt !== null && nowMs > this.lastUpdateAt) {
      this.intervals.push(nowMs - this.lastUpdateAt);
      if (this.intervals.length > GATE_INTERVAL_SAMPLES) this.intervals.shift();
    }
    this.lastUpdateAt = nowMs;
  }
}
