import { describe, expect, it } from 'vitest';
import { getProtocol, type LiveRepEvent } from '@moveguard/core';
import { ENCOURAGE_EVERY, FAST_DESCENT_MS, RepCueSelector } from './cues';

const squatCues = getProtocol('squat').liveCues;
const jumpCues = getProtocol('jump_landing').liveCues;

function squatRep(depthLL: number, descentMs = 1200, kneeIn = 2): LiveRepEvent {
  return {
    kind: 'rep_completed',
    t: 0,
    rep: { index: 0, startT: 1000, endT: 1000 + descentMs * 2, events: { bottomT: 1000 + descentMs }, valid: true },
    live: { depthLL, kneeInPeakDeg: { left: kneeIn, right: 2 } },
  };
}

describe('RepCueSelector (movement cues from live rep data)', () => {
  it('keeps the form cue first', () => {
    const s = new RepCueSelector('squat', squatCues);
    expect(s.next(squatRep(0.3, 300, 15))).toBe('knees_aligned');
  });

  it('asks for a controlled movement after a fast drop into the squat', () => {
    const s = new RepCueSelector('squat', squatCues);
    expect(s.next(squatRep(0.3, FAST_DESCENT_MS - 100))).toBe('controlled_movement');
    expect(s.next(squatRep(0.3, FAST_DESCENT_MS + 300))).toBeNull();
  });

  it('praises a rep that is back in line after an inconsistent one', () => {
    const s = new RepCueSelector('squat', squatCues);
    expect(s.next(squatRep(0.3))).toBeNull();
    expect(s.next(squatRep(0.31))).toBeNull();
    expect(s.next(squatRep(0.18))).toBe('good_rep'); // third clean rep: occasional encouragement
    expect(s.next(squatRep(0.3))).toBe('more_consistent'); // the shallow rep was off; this one is back in line
  });

  it('encourages at most once every few clean reps', () => {
    const s = new RepCueSelector('squat', squatCues);
    const said = Array.from({ length: 9 }, () => s.next(squatRep(0.3)));
    expect(said.filter((c) => c === 'good_rep')).toHaveLength(9 / ENCOURAGE_EVERY);
    expect(said.slice(0, ENCOURAGE_EVERY - 1)).toEqual([null, null]);
  });

  it('uses landing cues for jumps, and only cues the protocol allows', () => {
    const s = new RepCueSelector('jump_landing', jumpCues);
    const landing = (exc: number): LiveRepEvent => ({ kind: 'rep_completed', t: 0, live: { kneeInPeakDeg: { left: 2, right: 2 }, kneeFlexionExcursionDeg: exc } });
    expect(s.next(landing(60))).toBeNull();
    expect(s.next(landing(62))).toBeNull();
    expect(s.next(landing(61))).toBe('nice_landing');
    // single-leg squat does not allow consistency praise
    const single = new RepCueSelector('single_leg_squat', getProtocol('single_leg_squat').liveCues);
    for (const d of [0.2, 0.21, 0.1]) single.next(squatRep(d));
    expect(single.next(squatRep(0.2))).not.toBe('more_consistent');
  });
});
