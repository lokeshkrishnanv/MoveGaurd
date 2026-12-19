/**
 * Routine player state machine (pure; the page supplies `now`). Progress is persisted to localStorage
 * `mg-routine-progress` so a reload, call or tab switch resumes where the person left off (restored paused).
 *
 * Per item: sets × (one side, or left then right when `perSide`). Rep items are marked complete by the person;
 * timed items (`holdSec`) run a countdown. Between sets a rest countdown runs (`restSec`); when it ends, or the person
 * skips it, "Rest over. Start the next set." is announced. The last set of an item moves on to the next item
 * ("Next exercise."); the last item ends the routine (`done`), after which the page saves the log.
 */
import type { CueId, RoutineItem, RoutineLogInput, RoutinePlan } from '@moveguard/core';

export const ROUTINE_PROGRESS_KEY = 'mg-routine-progress';
const VERSION = 1;

export type PlayerPhase = 'work' | 'hold' | 'rest' | 'done';

export interface PlayerTimer {
  kind: 'hold' | 'rest';
  totalMs: number;
  /** remaining when `runningSince` was set (or now, when paused) */
  remainingMs: number;
  runningSince: number | null;
}

export interface PlayerItemProgress {
  exerciseId: string;
  setsCompleted: number;
  skipped: boolean;
}

export interface PlayerState {
  version: typeof VERSION;
  routineId: string;
  clientLogId: string;
  startedAt: string;
  index: number;
  /** perSide items: 0 = first side, 1 = second side */
  side: 0 | 1;
  phase: PlayerPhase;
  timer: PlayerTimer | null;
  paused: boolean;
  items: PlayerItemProgress[];
  finishedAt: string | null;
  /** latest audio cue for the page to speak (seq increases with every announcement) */
  announce: { cueId: CueId; seq: number } | null;
}

export type PlayerAction =
  | { type: 'completeSet'; now: number }
  | { type: 'startHold'; now: number }
  | { type: 'tick'; now: number }
  | { type: 'skipRest'; now: number }
  | { type: 'pause'; now: number }
  | { type: 'resume'; now: number }
  | { type: 'next'; now: number }
  | { type: 'previous'; now: number }
  | { type: 'skipExercise'; now: number }
  | { type: 'finish'; now: number };

const REST_CUES: Record<number, CueId> = {
  10: 'rest_10s',
  15: 'rest_15s',
  20: 'rest_20s',
  30: 'rest_30s',
  45: 'rest_45s',
  60: 'rest_60s',
  90: 'rest_90s',
};

/** "Rest for N seconds." only when the catalog has exactly that duration; otherwise "Set complete." */
export function restCue(restSec: number): CueId {
  return REST_CUES[restSec] ?? 'set_complete';
}

const iso = (now: number) => new Date(now).toISOString();

function announce(state: PlayerState, cueId: CueId): PlayerState['announce'] {
  return { cueId, seq: (state.announce?.seq ?? 0) + 1 };
}

export function createPlayerState(plan: RoutinePlan, clientLogId: string, now: number): PlayerState {
  const base: PlayerState = {
    version: VERSION,
    routineId: plan.id,
    clientLogId,
    startedAt: iso(now),
    index: 0,
    side: 0,
    phase: plan.items.length > 0 ? 'work' : 'done',
    timer: null,
    paused: false,
    items: plan.items.map((i) => ({ exerciseId: i.exerciseId, setsCompleted: 0, skipped: false })),
    finishedAt: plan.items.length > 0 ? null : iso(now),
    announce: null,
  };
  return { ...base, announce: announce(base, 'stop_if_pain') };
}

export function timerRemainingMs(timer: PlayerTimer | null, now: number): number {
  if (!timer) return 0;
  if (timer.runningSince === null) return Math.max(0, timer.remainingMs);
  return Math.max(0, timer.remainingMs - (now - timer.runningSince));
}

function makeTimer(kind: PlayerTimer['kind'], seconds: number, now: number, paused: boolean): PlayerTimer {
  const ms = Math.max(0, Math.round(seconds * 1000));
  return { kind, totalMs: ms, remainingMs: ms, runningSince: paused ? null : now };
}

export function isItemComplete(state: PlayerState, plan: RoutinePlan, index: number): boolean {
  const item = plan.items[index];
  return !!item && state.items[index].setsCompleted >= item.sets;
}

/**
 * A rest between two sets of the same exercise is over (rests only ever run between sets of one exercise; moving to
 * the next exercise is announced with next_exercise instead). rest_over is a device-voice-only cue: the voice pack
 * has no recording of it, so the coach speaks it with the device voice, within the same mute and volume settings.
 */
function endRest(state: PlayerState): PlayerState {
  return { ...state, phase: 'work', timer: null, announce: announce(state, 'rest_over') };
}

function goTo(state: PlayerState, plan: RoutinePlan, index: number, now: number, cue: CueId | null): PlayerState {
  if (index >= plan.items.length) {
    const allDone = plan.items.every((_, i) => isItemComplete(state, plan, i));
    return {
      ...state,
      phase: 'done',
      timer: null,
      side: 0,
      paused: false,
      finishedAt: state.finishedAt ?? iso(now),
      announce: allDone ? announce(state, 'routine_complete') : state.announce,
    };
  }
  return {
    ...state,
    index: Math.max(0, index),
    side: 0,
    phase: 'work',
    timer: null,
    finishedAt: null,
    announce: cue ? announce(state, cue) : state.announce,
  };
}

/** The current side or set is finished (rep set marked complete, or the hold countdown ended). */
function completeCurrent(state: PlayerState, plan: RoutinePlan, now: number): PlayerState {
  const item: RoutineItem | undefined = plan.items[state.index];
  if (!item) return state;
  if (item.perSide && state.side === 0) {
    return { ...state, side: 1, phase: 'work', timer: null, announce: announce(state, 'switch_sides') };
  }
  const items = state.items.map((p, i) => (i === state.index ? { ...p, setsCompleted: Math.min(item.sets, p.setsCompleted + 1) } : p));
  const next = { ...state, items, side: 0 as const };
  if (items[state.index].setsCompleted < item.sets) {
    if (item.restSec > 0) {
      return { ...next, phase: 'rest', timer: makeTimer('rest', item.restSec, now, state.paused), announce: announce(state, restCue(item.restSec)) };
    }
    return { ...next, phase: 'work', timer: null, announce: announce(state, 'set_complete') };
  }
  return goTo(next, plan, state.index + 1, now, 'next_exercise');
}

export function playerReducer(state: PlayerState, action: PlayerAction, plan: RoutinePlan): PlayerState {
  const item = plan.items[state.index];
  switch (action.type) {
    case 'completeSet':
      // Rep sets are marked complete by the person; a running hold can also be ended early by them.
      if (state.paused || (state.phase !== 'work' && state.phase !== 'hold') || !item) return state;
      return completeCurrent({ ...state, timer: null }, plan, action.now);

    case 'startHold':
      if (state.paused || state.phase !== 'work' || !item?.holdSec) return state;
      return { ...state, phase: 'hold', timer: makeTimer('hold', item.holdSec, action.now, false) };

    case 'tick': {
      if (state.paused || !state.timer || state.timer.runningSince === null) return state;
      if (timerRemainingMs(state.timer, action.now) > 0) return state;
      if (state.phase === 'hold') return completeCurrent({ ...state, timer: null }, plan, action.now);
      if (state.phase === 'rest') return endRest(state);
      return state;
    }

    case 'skipRest':
      if (state.phase !== 'rest') return state;
      return endRest(state);

    case 'pause': {
      if (state.paused || state.phase === 'done') return state;
      const timer = state.timer ? { ...state.timer, remainingMs: timerRemainingMs(state.timer, action.now), runningSince: null } : null;
      return { ...state, paused: true, timer };
    }

    case 'resume': {
      if (!state.paused) return state;
      const timer = state.timer ? { ...state.timer, runningSince: action.now } : null;
      return { ...state, paused: false, timer };
    }

    case 'next':
      if (state.phase === 'done' || state.index >= plan.items.length - 1) return state;
      return goTo(state, plan, state.index + 1, action.now, 'next_exercise');

    case 'previous':
      if (state.phase === 'done') return goTo(state, plan, plan.items.length - 1, action.now, null);
      if (state.index === 0) return state;
      return goTo(state, plan, state.index - 1, action.now, null);

    case 'skipExercise': {
      if (state.phase === 'done' || !item) return state;
      const items = state.items.map((p, i) => (i === state.index && p.setsCompleted < item.sets ? { ...p, skipped: true } : p));
      return goTo({ ...state, items }, plan, state.index + 1, action.now, state.index + 1 < plan.items.length ? 'next_exercise' : null);
    }

    case 'finish':
      if (state.phase === 'done') return state;
      return goTo(state, plan, plan.items.length, action.now, null);

    default:
      return state;
  }
}

export interface PlayerTotals {
  setsDone: number;
  setsPlanned: number;
  itemsCompleted: number;
}

export function playerTotals(state: PlayerState, plan: RoutinePlan): PlayerTotals {
  let setsDone = 0;
  let setsPlanned = 0;
  let itemsCompleted = 0;
  plan.items.forEach((item, i) => {
    setsPlanned += item.sets;
    setsDone += Math.min(item.sets, state.items[i]?.setsCompleted ?? 0);
    if (isItemComplete(state, plan, i)) itemsCompleted += 1;
  });
  return { setsDone, setsPlanned, itemsCompleted };
}

/** Log for `repository.logRoutine` (idempotent on clientLogId). Items not started are logged as skipped. */
export function buildRoutineLog(state: PlayerState, plan: RoutinePlan, now: number): RoutineLogInput {
  const items = plan.items.map((item, i) => {
    const p = state.items[i];
    const setsCompleted = Math.min(item.sets, p?.setsCompleted ?? 0);
    return { exerciseId: item.exerciseId, setsCompleted, skipped: (p?.skipped ?? false) || setsCompleted === 0 };
  });
  const allDone = items.every((x, i) => x.setsCompleted >= plan.items[i].sets);
  const anyDone = items.some((x) => x.setsCompleted > 0);
  const status: RoutineLogInput['status'] = allDone ? 'completed' : anyDone ? 'partial' : 'skipped';
  return {
    clientLogId: state.clientLogId,
    startedAt: state.startedAt,
    completedAt: status === 'skipped' ? null : (state.finishedAt ?? iso(now)),
    status,
    items,
  };
}

// ───────────────────────────── persistence ─────────────────────────────

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function saveProgress(state: PlayerState): void {
  try {
    storage()?.setItem(ROUTINE_PROGRESS_KEY, JSON.stringify(state));
  } catch {
    // Storage full or blocked: progress lasts for this visit only.
  }
}

export function clearProgress(): void {
  try {
    storage()?.removeItem(ROUTINE_PROGRESS_KEY);
  } catch {
    // ignore
  }
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function parseTimer(v: unknown): PlayerTimer | null | undefined {
  if (v === null) return null;
  if (!v || typeof v !== 'object') return undefined;
  const t = v as Record<string, unknown>;
  if ((t.kind !== 'hold' && t.kind !== 'rest') || !isNum(t.totalMs) || !isNum(t.remainingMs)) return undefined;
  if (t.runningSince !== null && !isNum(t.runningSince)) return undefined;
  return { kind: t.kind, totalMs: t.totalMs, remainingMs: t.remainingMs, runningSince: t.runningSince as number | null };
}

/**
 * Restores saved progress for this routine (anything else, or anything malformed, returns null).
 * A running timer is frozen at its remaining time and the player comes back paused.
 */
export function restoreProgress(raw: string | null, plan: RoutinePlan, now: number): PlayerState | null {
  if (!raw) return null;
  let data: Record<string, unknown>;
  try {
    data = JSON.parse(raw) as Record<string, unknown>;
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || data.version !== VERSION || data.routineId !== plan.id) return null;
  if (typeof data.clientLogId !== 'string' || typeof data.startedAt !== 'string') return null;
  const phase = data.phase;
  if (phase !== 'work' && phase !== 'hold' && phase !== 'rest' && phase !== 'done') return null;
  if (!isNum(data.index) || data.index < 0 || data.index >= Math.max(1, plan.items.length)) return null;
  if (!Array.isArray(data.items) || data.items.length !== plan.items.length) return null;
  const items: PlayerItemProgress[] = [];
  for (let i = 0; i < plan.items.length; i++) {
    const p = data.items[i] as Record<string, unknown> | null;
    if (!p || p.exerciseId !== plan.items[i].exerciseId || !isNum(p.setsCompleted) || typeof p.skipped !== 'boolean') return null;
    items.push({ exerciseId: plan.items[i].exerciseId, setsCompleted: Math.max(0, Math.min(plan.items[i].sets, Math.floor(p.setsCompleted))), skipped: p.skipped });
  }
  const timer = parseTimer(data.timer);
  if (timer === undefined) return null;
  if ((phase === 'hold' || phase === 'rest') && !timer) return null;
  const announceRaw = data.announce as { cueId?: unknown; seq?: unknown } | null;
  const restored: PlayerState = {
    version: VERSION,
    routineId: plan.id,
    clientLogId: data.clientLogId,
    startedAt: data.startedAt,
    index: Math.floor(data.index),
    side: data.side === 1 ? 1 : 0,
    phase,
    timer: timer ? { ...timer, remainingMs: timerRemainingMs(timer, now), runningSince: null } : null,
    paused: phase !== 'done',
    items,
    finishedAt: typeof data.finishedAt === 'string' ? data.finishedAt : null,
    announce:
      announceRaw && typeof announceRaw.cueId === 'string' && isNum(announceRaw.seq) ? { cueId: announceRaw.cueId, seq: announceRaw.seq } : null,
  };
  return restored;
}

export function loadProgress(plan: RoutinePlan, now: number): PlayerState | null {
  try {
    return restoreProgress(storage()?.getItem(ROUTINE_PROGRESS_KEY) ?? null, plan, now);
  } catch {
    return null;
  }
}

/** Whether unfinished progress for this routine exists (for "Resume" on the routine page). */
export function hasProgressFor(plan: RoutinePlan): boolean {
  const s = loadProgress(plan, Date.now());
  if (!s) return false;
  return playerTotals(s, plan).setsDone > 0 || s.index > 0 || s.side === 1 || s.phase !== 'work';
}
