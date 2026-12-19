/**
 * Regression tests (analysis v3) for the live counter and the offline analysis disagreeing on floor contact, found by
 * feeding real recordings to the app as a fake camera:
 * - jumps in place, each landing followed straight away by the next jump: the live counter showed 3 of 3 landings,
 *   while the analysis rejected every landing (v2 needed 0.8 s without a new take-off after contact);
 * - a squat assessment recorded while jumping: the analysis counted each jump as a squat (and standing still as a
 *   deep rep), while the live counter counted a few.
 * The failure patterns are rebuilt from synthetic rig sessions; no real-person landmarks are used.
 */
import { describe, expect, it } from 'vitest';
import type { RecordedSession } from '../types';
import { PoseSmoother } from '../pose/filters';
import { synthesizeSession } from '../rig/index';
import { CLIP_TIMING } from '../rig/clips';
import { extractFeatures } from './features';
import { type LiveRepEvent, createLiveRepCounter } from './live';
import { detectFloorFlights, segmentJump } from './segment';
import { SCENARIO_LEAD_IN_SEC as LEAD_IN, jumpsAsSquats, jumpsInPlace, liftFeet } from './testScenarios';

/** The app's live path: PoseSmoother output to the counter, with the raw frame for floor contact. */
function live(session: RecordedSession): { events: LiveRepEvent[]; completed: number } {
  const smoother = new PoseSmoother();
  const counter = createLiveRepCounter(session.type, session.video);
  const events = session.frames.flatMap((f) => counter.push({ ...smoother.push(f), t: f.t }, f));
  return { events, completed: counter.completedReps.length };
}

const kinds = (events: LiveRepEvent[], kind: LiveRepEvent['kind']) => events.filter((e) => e.kind === kind);

describe('jumps in place (landing followed straight away by another jump)', () => {
  it('counts each landing that holds its 0.5 s landing window, offline and live alike', () => {
    for (const fps of [30, 12]) {
      const session = jumpsInPlace({ reps: 5, seed: 31, holdSec: 0.4, fps, params: { kneeValgusR: 12 } });
      const f = extractFeatures(session);
      expect(f.failure).toBeUndefined();
      expect(f.reps.map((r) => r.valid)).toEqual([true, true, true, true, true]);
      // The failure pattern: every take-off but the last came within 0.8 s of the landing before it, which v2 rejected.
      for (let i = 0; i + 1 < f.reps.length; i++) {
        const contactMs = f.reps[i + 1]!.events.flightStartT! - f.reps[i]!.events.initialContactT!;
        expect(contactMs).toBeGreaterThan(500);
        expect(contactMs).toBeLessThan(800);
      }
      // Landing measures stay as accurate as for held landings.
      expect(Math.abs(f.metrics.find((m) => m.id === 'knee_in_angle_peak' && m.side === 'right')!.value! - 12)).toBeLessThanOrEqual(3);
      const { events, completed } = live(session);
      expect(completed).toBe(5);
      expect(kinds(events, 'rep_rejected')).toHaveLength(0);
      // Live contact comes from the raw ankles: within one frame of the offline initial contact.
      const landings = kinds(events, 'landing').map((e) => e.t);
      f.reps.forEach((r, i) => expect(Math.abs(landings[i]! - r.events.initialContactT!)).toBeLessThanOrEqual(1000 / fps + 1));
    }
  });

  it('does not measure settling after a landing that is followed by another jump', () => {
    const f = extractFeatures(jumpsInPlace({ reps: 4, seed: 32, holdSec: 0.4 }));
    expect(f.reps.filter((r) => r.valid)).toHaveLength(4);
    const settle = f.metrics.find((m) => m.id === 'time_to_stabilize')!;
    // Only the last landing, followed by standing, can settle.
    expect(settle.perRep!.slice(0, 3)).toEqual([null, null, null]);
    expect(settle.perRep![3]).not.toBeNull();
  });

  it('rejects a landing when the next jump starts within its landing window, and says why, offline and live', () => {
    const session = jumpsInPlace({ reps: 5, seed: 33, holdSec: 0.1 });
    const f = extractFeatures(session);
    expect(f.reps.map((r) => r.invalidReason ?? 'valid')).toEqual(['next_jump_too_soon', 'next_jump_too_soon', 'next_jump_too_soon', 'next_jump_too_soon', 'valid']);
    const { events, completed } = live(session);
    expect(completed).toBe(1);
    expect(kinds(events, 'rep_rejected').map((e) => e.reason)).toEqual(['next_jump_too_soon', 'next_jump_too_soon', 'next_jump_too_soon', 'next_jump_too_soon']);
  });

  it('still needs half a second of recording after the last landing', () => {
    const n = 120;
    const floor = new Float64Array(n).fill(300);
    // Flight at samples 50–62, contact at 63; the data ends 10 samples later.
    for (let k = 50; k <= 62; k++) floor[k] = 280;
    const reps = segmentJump(floor.subarray(0, 74), floor.subarray(0, 74), 100);
    expect(reps).toHaveLength(1);
    expect(reps[0]!.invalidReason).toBe('too_short_after_contact');
    expect(segmentJump(floor, floor, 100)[0]!.valid).toBe(true);
  });
});

describe('squat reps in which the feet left the floor', () => {
  it('rejects jumps recorded in a squat assessment, offline and live, and never reads standing as a squat', () => {
    const session = jumpsAsSquats(4, 34);
    const f = extractFeatures(session);
    expect(f.reps.length).toBeGreaterThan(0);
    expect(f.reps.every((r) => r.invalidReason === 'left_floor')).toBe(true);
    expect(f.failure?.reason).toBe('no_valid_reps');
    // The standing lead-in is not part of any rep (v2 put the standing level at flight height).
    expect(f.reps[0]!.startT).toBeGreaterThan(LEAD_IN * 1000);
    const { events, completed } = live(session);
    expect(completed).toBe(0);
    expect(kinds(events, 'rep_rejected').length).toBeGreaterThanOrEqual(4);
    expect(kinds(events, 'rep_rejected').every((e) => e.reason === 'left_floor')).toBe(true);
  });

  it('finds no flights in ordinary squats and counts them exactly as before', () => {
    for (const seed of [41, 42]) {
      const session = synthesizeSession({ type: 'squat', reps: 8, seed });
      const f = extractFeatures(session);
      expect(f.reps.filter((r) => r.valid)).toHaveLength(8);
      expect(live(session).completed).toBe(8);
    }
    const single = synthesizeSession({ type: 'single_leg_squat', reps: 4, seed: 43 });
    expect(extractFeatures(single).reps.filter((r) => r.valid)).toHaveLength(4);
    expect(live(single).completed).toBe(4);
  });

  it('does not mistake a person shifting position for leaving the floor', () => {
    // From the standing phase between reps 4 and 5 on, both feet sit 0.09 leg lengths higher in the picture, as after a
    // step back (the hips stay put: the camera is at hip height).
    const base = synthesizeSession({ type: 'squat', reps: 8, seed: 44, noise: 0.001 });
    const shiftAt = (LEAD_IN + 4 * CLIP_TIMING.squat.repSec + 0.1) * 1000;
    const session = liftFeet(base, shiftAt, (0.09 * extractFeatures(base).scale!.legLengthPx) / base.video.height);
    const f = extractFeatures(session);
    expect(f.reps.filter((r) => r.valid)).toHaveLength(8);
    expect(live(session).completed).toBe(8);
  });

  it('detects flights of 0.1 to 0.8 s with both feet up, and nothing else', () => {
    const n = 200;
    const L = new Float64Array(n).fill(300);
    const R = new Float64Array(n).fill(300);
    for (let k = 40; k < 52; k++) L[k] = R[k] = 285; // jump: 12 samples, 0.15 LL up (LL = 100 px)
    for (let k = 80; k < 110; k++) L[k] = 280; // one foot lifted only
    for (let k = 130; k < 132; k++) L[k] = R[k] = 285; // two samples: too short
    expect(detectFloorFlights(L, R, 100)).toEqual([{ start: 40, end: 51 }]);
  });
});
