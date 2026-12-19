import { beforeEach, describe, expect, it } from 'vitest';
import { getCue, type RoutinePlan } from '@moveguard/core';
import voicePack from '../../../public/voice/manifest.json';
import { isDeviceOnlyCue } from '../../services/audio/coach';
import {
  ROUTINE_PROGRESS_KEY,
  buildRoutineLog,
  createPlayerState,
  hasProgressFor,
  loadProgress,
  playerReducer,
  restCue,
  restoreProgress,
  saveProgress,
  timerRemainingMs,
  type PlayerAction,
  type PlayerState,
} from './routinePlayer';

const plan: RoutinePlan = {
  id: 'routine-1',
  createdAt: '2026-12-15T08:00:00.000Z',
  source: 'planner',
  rulesVersion: 'planner-v1',
  libraryVersion: 'library-2026-12-dev',
  totalSec: 300,
  targetSec: 360,
  items: [
    { exerciseId: 'glute_bridge', sets: 2, reps: 10, perSide: false, restSec: 30, estimatedSec: 90, reason: 'form_drift' },
    { exerciseId: 'side_plank_knees', sets: 1, holdSec: 20, perSide: true, restSec: 20, estimatedSec: 60, reason: 'trunk_lean' },
    { exerciseId: 'calf_raise', sets: 1, reps: 12, perSide: false, restSec: 0, estimatedSec: 40, reason: 'general' },
  ],
  rationale: [],
};

const LOG_ID = '3f2b8a1e-4c5d-4e6f-8a7b-9c0d1e2f3a4b';
const T0 = Date.parse('2026-12-15T09:00:00.000Z');

function run(state: PlayerState, ...actions: PlayerAction[]): PlayerState {
  return actions.reduce((s, a) => playerReducer(s, a, plan), state);
}

describe('routine player reducer', () => {
  beforeEach(() => localStorage.clear());

  it('starts on the first exercise and announces the safety cue', () => {
    const s = createPlayerState(plan, LOG_ID, T0);
    expect(s).toMatchObject({ index: 0, phase: 'work', paused: false, side: 0 });
    expect(s.announce?.cueId).toBe('stop_if_pain');
  });

  it('rests between sets, then moves to the next exercise after the last set', () => {
    let s = run(createPlayerState(plan, LOG_ID, T0), { type: 'completeSet', now: T0 + 1000 });
    expect(s.phase).toBe('rest');
    expect(s.items[0].setsCompleted).toBe(1);
    expect(s.announce?.cueId).toBe('rest_30s');
    expect(timerRemainingMs(s.timer, T0 + 11_000)).toBe(20_000);

    s = run(s, { type: 'tick', now: T0 + 31_000 });
    expect(s.phase).toBe('work');
    expect(s.announce?.cueId).toBe('rest_over');
    s = run(s, { type: 'completeSet', now: T0 + 40_000 });
    expect(s.index).toBe(1);
    expect(s.items[0].setsCompleted).toBe(2);
    expect(s.announce?.cueId).toBe('next_exercise');
  });

  it('runs hold timers per side with a switch-sides cue', () => {
    let s = run(createPlayerState(plan, LOG_ID, T0), { type: 'next', now: T0 });
    expect(s.index).toBe(1);
    s = run(s, { type: 'startHold', now: T0 });
    expect(s.phase).toBe('hold');
    s = run(s, { type: 'tick', now: T0 + 19_000 });
    expect(s.phase).toBe('hold');
    s = run(s, { type: 'tick', now: T0 + 20_000 });
    expect(s).toMatchObject({ side: 1, phase: 'work' });
    expect(s.announce?.cueId).toBe('switch_sides');
    s = run(s, { type: 'startHold', now: T0 + 21_000 }, { type: 'completeSet', now: T0 + 30_000 }); // ended early
    expect(s.items[1].setsCompleted).toBe(1);
    expect(s.index).toBe(2);
    expect(s.timer).toBeNull();
  });

  it('freezes timers while paused and resumes from the remaining time', () => {
    let s = run(createPlayerState(plan, LOG_ID, T0), { type: 'completeSet', now: T0 }, { type: 'pause', now: T0 + 10_000 });
    expect(s.paused).toBe(true);
    expect(timerRemainingMs(s.timer, T0 + 60_000)).toBe(20_000);
    expect(run(s, { type: 'tick', now: T0 + 60_000 }).phase).toBe('rest');
    expect(run(s, { type: 'completeSet', now: T0 + 60_000 })).toBe(s); // ignored while paused
    s = run(s, { type: 'resume', now: T0 + 60_000 });
    expect(timerRemainingMs(s.timer, T0 + 70_000)).toBe(10_000);
    expect(run(s, { type: 'tick', now: T0 + 80_000 }).phase).toBe('work');
  });

  it('skips an exercise, can go back, and finishes with a partial log', () => {
    let s = run(createPlayerState(plan, LOG_ID, T0), { type: 'skipExercise', now: T0 });
    expect(s.index).toBe(1);
    expect(s.items[0].skipped).toBe(true);
    s = run(s, { type: 'previous', now: T0 });
    expect(s.index).toBe(0);
    s = run(s, { type: 'completeSet', now: T0 }, { type: 'finish', now: T0 + 5000 });
    expect(s.phase).toBe('done');
    const log = buildRoutineLog(s, plan, T0 + 6000);
    expect(log).toMatchObject({ clientLogId: LOG_ID, status: 'partial', completedAt: new Date(T0 + 5000).toISOString() });
    expect(log.items).toEqual([
      { exerciseId: 'glute_bridge', setsCompleted: 1, skipped: true },
      { exerciseId: 'side_plank_knees', setsCompleted: 0, skipped: true },
      { exerciseId: 'calf_raise', setsCompleted: 0, skipped: true },
    ]);
  });

  it('completes the routine and logs it as completed', () => {
    const s = run(
      createPlayerState(plan, LOG_ID, T0),
      { type: 'completeSet', now: T0 },
      { type: 'skipRest', now: T0 },
      { type: 'completeSet', now: T0 },
      { type: 'startHold', now: T0 },
      { type: 'tick', now: T0 + 20_000 },
      { type: 'startHold', now: T0 + 20_000 },
      { type: 'tick', now: T0 + 40_000 },
      { type: 'completeSet', now: T0 + 50_000 },
    );
    expect(s.phase).toBe('done');
    expect(s.announce?.cueId).toBe('routine_complete');
    expect(buildRoutineLog(s, plan, T0 + 60_000).status).toBe('completed');
  });

  it('does not move past the last exercise with "next"', () => {
    const s = run(createPlayerState(plan, LOG_ID, T0), { type: 'next', now: T0 }, { type: 'next', now: T0 });
    expect(s.index).toBe(2);
    expect(run(s, { type: 'next', now: T0 })).toBe(s);
  });

  it('restores saved progress paused, with running timers frozen', () => {
    const s = run(createPlayerState(plan, LOG_ID, T0), { type: 'completeSet', now: T0 });
    saveProgress(s);
    const restored = loadProgress(plan, T0 + 12_000);
    expect(restored).not.toBeNull();
    expect(restored).toMatchObject({ paused: true, phase: 'rest', clientLogId: LOG_ID, index: 0 });
    expect(timerRemainingMs(restored!.timer, T0 + 99_000)).toBe(18_000);
    expect(hasProgressFor(plan)).toBe(true);
  });

  it('rejects progress for another routine or malformed data', () => {
    const s = createPlayerState(plan, LOG_ID, T0);
    expect(restoreProgress(JSON.stringify({ ...s, routineId: 'other' }), plan, T0)).toBeNull();
    expect(restoreProgress('{not json', plan, T0)).toBeNull();
    expect(restoreProgress(JSON.stringify({ ...s, items: s.items.slice(1) }), plan, T0)).toBeNull();
    localStorage.setItem(ROUTINE_PROGRESS_KEY, JSON.stringify(s));
    expect(hasProgressFor(plan)).toBe(false); // nothing done yet
  });

  it('announces once when a rest between sets ends, by the timer or by skipping it', () => {
    const resting = run(createPlayerState(plan, LOG_ID, T0), { type: 'completeSet', now: T0 });
    const seq = resting.announce!.seq;
    // still resting: nothing new
    expect(run(resting, { type: 'tick', now: T0 + 29_000 }).announce?.seq).toBe(seq);
    // the timer runs out
    const timedOut = run(resting, { type: 'tick', now: T0 + 30_000 });
    expect(timedOut).toMatchObject({ phase: 'work', announce: { cueId: 'rest_over', seq: seq + 1 } });
    // later ticks with no timer say nothing more
    expect(run(timedOut, { type: 'tick', now: T0 + 31_000 })).toBe(timedOut);
    // skipping the rest says the same
    expect(run(resting, { type: 'skipRest', now: T0 + 5000 })).toMatchObject({ phase: 'work', announce: { cueId: 'rest_over', seq: seq + 1 } });
    // a paused rest does not run out
    const paused = run(resting, { type: 'pause', now: T0 + 1000 }, { type: 'tick', now: T0 + 60_000 });
    expect(paused).toMatchObject({ phase: 'rest', announce: { seq } });
  });

  it('moves to the next exercise with next_exercise, not rest_over', () => {
    // the last set of an exercise goes straight on (no rest between exercises)
    const s = run(createPlayerState(plan, LOG_ID, T0), { type: 'completeSet', now: T0 }, { type: 'skipRest', now: T0 }, { type: 'completeSet', now: T0 });
    expect(s).toMatchObject({ index: 1, phase: 'work', announce: { cueId: 'next_exercise' } });
  });

  it('only announces rest durations the cue catalog has', () => {
    expect(restCue(45)).toBe('rest_45s');
    expect(restCue(25)).toBe('set_complete');
  });

  it('only announces catalogued cues (every announcement has recorded audio or a device voice)', () => {
    let s = createPlayerState(plan, LOG_ID, T0);
    const said = [s.announce!.cueId];
    for (const a of [{ type: 'completeSet' }, { type: 'skipRest' }, { type: 'completeSet' }, { type: 'startHold' }, { type: 'tick' }] as const) {
      s = run(s, { ...a, now: T0 + 60_000 });
      if (s.announce && !said.includes(s.announce.cueId)) said.push(s.announce.cueId);
    }
    expect(said).toContain('rest_over');
    for (const id of said) {
      expect(getCue(id), id).toBeDefined();
      // recorded in the committed voice pack, or deliberately left to the device voice
      expect(voicePack.cues.includes(id) || isDeviceOnlyCue(id), id).toBe(true);
    }
  });
});
