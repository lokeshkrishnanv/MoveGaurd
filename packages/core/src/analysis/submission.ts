/** API wire format (AssessmentSubmission): 132 numbers per frame via packLandmarks. */
import type { AssessmentSubmission, FeatureSet, Landmark, PoseFrame, RecordedSession } from '../types';
import { LANDMARK_COUNT, packLandmarks, unpackLandmarks } from '../pose/landmarks';
import { medianOf } from './signal';

const FLAT = LANDMARK_COUNT * 4;

const roundTo = (v: number, decimals: number): number => {
  const f = 10 ** decimals;
  const r = Math.round(v * f) / f;
  return Object.is(r, -0) ? 0 : r;
};

/** Pack 33 landmarks; a landmark with any non-finite number becomes (0, 0, 0, 0), i.e. unusable. */
function packFrame(lms: readonly Landmark[] | null, decimals: number): number[] | null {
  if (!lms || lms.length !== LANDMARK_COUNT) return null;
  const safe = lms.map((l) =>
    l && Number.isFinite(l.x) && Number.isFinite(l.y) && Number.isFinite(l.z) && Number.isFinite(l.visibility) ? l : { x: 0, y: 0, z: 0, visibility: 0 },
  );
  return packLandmarks(safe).map((v) => roundTo(v, decimals));
}

/** Frames per second from the median positive frame interval (2 decimals); 0 with fewer than 2 frames. */
export function estimateFps(frames: readonly PoseFrame[]): number {
  const dts: number[] = [];
  for (let i = 1; i < frames.length; i++) {
    const dt = frames[i]!.t - frames[i - 1]!.t;
    if (dt > 0 && Number.isFinite(dt)) dts.push(dt);
  }
  const m = medianOf(dts);
  return Number.isFinite(m) && m > 0 ? roundTo(1000 / m, 2) : 0;
}

/**
 * Pack a session into the API wire format. Coordinates and visibility are rounded to `decimals` (default 5;
 * 1e-5 of the frame is ~0.01 px at 1280 px), timestamps to 3 decimals. `world` is null when no frame has world
 * landmarks. Analyse `fromSubmission(toSubmission(session))` when client and server results must match exactly.
 */
export function toSubmission(
  session: RecordedSession,
  extras?: { clientFeatures?: FeatureSet; fpsEstimate?: number; decimals?: number },
): AssessmentSubmission {
  const decimals = extras?.decimals ?? 5;
  const frames = session.frames ?? [];
  const anyWorld = frames.some((f) => !!f.world);
  const lastT = frames.length ? frames[frames.length - 1]!.t : 0;
  const startMs = Date.parse(session.startedAt);
  const completedAt = session.completedAt ?? (Number.isFinite(startMs) ? new Date(startMs + Math.ceil(lastT)).toISOString() : session.startedAt);
  const sub: AssessmentSubmission = {
    clientSessionId: session.clientSessionId,
    type: session.type,
    protocolVersion: session.protocolVersion,
    view: session.view,
    startedAt: session.startedAt,
    completedAt,
    video: { width: session.video.width, height: session.video.height, mirrored: session.video.mirrored, fpsEstimate: extras?.fpsEstimate ?? estimateFps(frames) },
    frames: {
      t: frames.map((f) => roundTo(f.t, 3)),
      landmarks: frames.map((f) => packFrame(f.landmarks, decimals)),
      world: anyWorld ? frames.map((f) => packFrame(f.world, decimals)) : null,
    },
    reps: (session.reps ?? []).map((r) => ({ ...r, events: { ...r.events } })),
    painReported: !!session.painReported,
  };
  if (extras?.clientFeatures) sub.clientFeatures = extras.clientFeatures;
  return sub;
}

const isFlat = (a: unknown): a is number[] => Array.isArray(a) && a.length === FLAT && a.every((v) => typeof v === 'number');

/** Unpack the API wire format into a session. Malformed frame arrays become null frames (never throws on them). */
export function fromSubmission(sub: AssessmentSubmission): RecordedSession {
  const t = Array.isArray(sub.frames?.t) ? sub.frames.t : [];
  const lms = Array.isArray(sub.frames?.landmarks) ? sub.frames.landmarks : [];
  const world = Array.isArray(sub.frames?.world) ? sub.frames.world : null;
  const frames: PoseFrame[] = t.map((ti, i) => ({
    t: ti,
    landmarks: isFlat(lms[i]) ? unpackLandmarks(lms[i]!) : null,
    world: world && isFlat(world[i]) ? unpackLandmarks(world[i]!) : null,
  }));
  const session: RecordedSession = {
    clientSessionId: sub.clientSessionId,
    type: sub.type,
    protocolVersion: sub.protocolVersion,
    view: sub.view,
    startedAt: sub.startedAt,
    completedAt: sub.completedAt,
    video: { width: sub.video?.width, height: sub.video?.height, mirrored: !!sub.video?.mirrored },
    frames,
    reps: Array.isArray(sub.reps) ? sub.reps.map((r) => ({ ...r, events: { ...r.events } })) : [],
    painReported: !!sub.painReported,
  };
  return session;
}
