/**
 * Rule-based routine planner (PLANNER_RULES_VERSION "planner-v1"). Deterministic: the same input (and seed,
 * clock) always gives the same plan. It only ever selects exercises from the vetted library
 * (data/exercises.json) and never invents exercises or dosages. The Python API ports these rules exactly.
 *
 * planRoutine(input):
 *  1. Pain: `painReported` → `{ status: "withheld", withheldReason }` (see a qualified professional first).
 *  2. Warm-up: the plan always starts with `marching_warm_up` at its library dosage (1 × 35 s → 45 s).
 *  3. Targeted items. Tags are cleaned (unknown ids dropped; severity clamped to [0, 1], non-finite → 0;
 *     duplicates of the same id+side merged keeping the max severity) and sorted by severity (desc), then id
 *     (ascending string order), then side (none, left, right). For each tag in turn, while the plan has fewer
 *     than 5 items, the first candidate that is (a) not already in the plan, (b) not in `excludeExerciseIds`,
 *     (c) allowed for the experience level (`new` → beginner only; `regular`/`competitive` → all; missing level
 *     is treated as `new`, the conservative choice) and (d) still fits (sum of every item at 1 set, plus this one
 *     at 1 set, ≤ targetSec + 30) is added with `reason: tag.id`.
 *     Candidates for a tag: its `exerciseTargets` from data/error_tags.json (priority order, library ids only),
 *     followed by any other library exercise whose `targets` contains the tag (ordered by the tag's position in
 *     that exercise's `targets`, then library order).
 *  4. Fill. While the plan has fewer than 5 items and its total at library sets is below targetSec − 30, the
 *     foundation exercises (glute_bridge, single_leg_balance, dead_bug, calf_raise, in that order) are added
 *     with `reason: "general"` if they pass (a)–(d).
 *  5. Timing. Item seconds = sets × (reps × secPerRep, or holdSec) × (perSide ? 2 : 1) + (sets − 1) × restSec
 *     + 10 s transition (rounded half up; library values give whole seconds). The warm-up keeps its sets; every
 *     other item gets sets in 1..4, chosen by checking every combination (≤ 4^4) and keeping the best by, in
 *     order: total ≤ targetSec + 30 (required; never exceeded), total ≥ targetSec − 30, fewest sets changed
 *     from the library default (sum of |sets − default|), total closest to targetSec, then more sets on earlier
 *     items (lexicographic).
 *  6. Rationale: one entry per cleaned tag, in tag order, `{ tagId, side?, exerciseIds }` = the exercise added
 *     for that tag, or, when none could be added, the plan's non-warm-up exercises that are candidates for the
 *     tag (possibly empty). Then `{ tagId: "general", exerciseIds }` for fill items when any were added; with no
 *     tags at all the rationale is exactly `[{ tagId: "general", exerciseIds: <fill ids> }]`.
 *  7. Ids: `seededUuidV4(mulberry32(hashSeed(seed)))` (util/random) when `seed` is given, else a random UUID.
 *     `createdAt` comes from the injected `now()` (default: the current time).
 *
 * buildAssignedRoutine(ids, opts): clinician routine of exactly those library exercises (1–8 distinct known
 * ids, in the given order) at library dosage, `source: "clinician"`, `targetSec = totalSec`, note ≤ 500 chars.
 */
import type { ErrorTagId, Exercise, MovementTag, PlannerInput, PlannerResult, RoutineItem, RoutinePlan, Side } from '../types';
import errorTagsJson from '../../data/error_tags.json';
import { EXERCISE_LIBRARY, isErrorTagId, libraryExercise, libraryExercises } from './library';
import { hashSeed, mulberry32, seededUuidV4 } from '../util/random';

export const PLANNER_RULES_VERSION = 'planner-v1';
export const PLANNER_DEFAULT_TARGET_SEC = 360;
export const PLANNER_TOLERANCE_SEC = 30;
export const PLANNER_TRANSITION_SEC = 10;
export const PLANNER_MAX_ITEMS = 5;
export const PLANNER_MAX_SETS = 4;
export const PLANNER_WARM_UP_ID = 'marching_warm_up';
export const PLANNER_FOUNDATION_IDS: readonly string[] = ['glute_bridge', 'single_leg_balance', 'dead_bug', 'calf_raise'];
export const PLANNER_WITHHELD_REASON =
  'You reported pain, so no exercise routine was created. Please see a qualified healthcare professional, such as a physiotherapist or doctor, before starting new exercises.';
/** Generic default; the API names a verified profession (e.g. "Assigned by your physiotherapist") only when recorded. */
export const CLINICIAN_ASSIGNED_LABEL = 'Assigned by your clinician';
export const MAX_ASSIGNED_EXERCISES = 8;
export const MAX_ASSIGNED_NOTE_CHARS = 500;

/** Allowed planner targets (seconds) — a guard against nonsensical inputs. */
const MIN_TARGET_SEC = 120;
const MAX_TARGET_SEC = 1800;

export type RoutineInputErrorCode = 'empty' | 'too_many' | 'duplicate' | 'unknown_exercise' | 'note_too_long' | 'invalid_target' | 'invalid_days';

/** Invalid planner / assignment input (maps to a 422-style error at the API). */
export class RoutineInputError extends Error {
  readonly code: RoutineInputErrorCode;
  constructor(code: RoutineInputErrorCode, message: string) {
    super(message);
    this.name = 'RoutineInputError';
    this.code = code;
  }
}

type Dosage = Pick<Exercise['dosage'], 'reps' | 'holdSec' | 'secPerRep' | 'perSide' | 'restSec'>;

/** Rule 5 item duration in whole seconds (half up) for `sets` sets, including the 10 s transition. */
export function estimateRoutineItemSec(dosage: Dosage, sets: number): number {
  const work = dosage.reps !== undefined ? dosage.reps * dosage.secPerRep : (dosage.holdSec ?? 0);
  const raw = sets * work * (dosage.perSide ? 2 : 1) + (sets - 1) * dosage.restSec + PLANNER_TRANSITION_SEC;
  return Math.floor(raw + 0.5);
}

// ── Candidates per tag ──────────────────────────────────────────────────────────────────────────────

const PRIORITY: ReadonlyMap<ErrorTagId, readonly string[]> = (() => {
  const out = new Map<ErrorTagId, string[]>();
  const tags: unknown = (errorTagsJson as { tags?: unknown }).tags;
  if (Array.isArray(tags)) {
    for (const t of tags as { id?: unknown; exerciseTargets?: unknown }[]) {
      if (!isErrorTagId(t.id) || !Array.isArray(t.exerciseTargets)) continue;
      const ids = t.exerciseTargets.filter((id): id is string => typeof id === 'string' && libraryExercise(id) !== undefined);
      out.set(t.id, [...new Set(ids)]);
    }
  }
  return out;
})();

const candidateCache = new Map<ErrorTagId, readonly Exercise[]>();

/** Ordered candidate exercises for a tag (rule 3). */
export function plannerCandidates(tagId: ErrorTagId): readonly Exercise[] {
  const cached = candidateCache.get(tagId);
  if (cached) return cached;
  const primary = PRIORITY.get(tagId) ?? [];
  const lib = libraryExercises();
  const extra = lib
    .map((ex, index) => ({ ex, index, rank: ex.targets.indexOf(tagId) }))
    .filter((c) => c.rank >= 0 && !primary.includes(c.ex.id))
    .sort((a, b) => a.rank - b.rank || a.index - b.index)
    .map((c) => c.ex);
  const list = [...primary.map((id) => libraryExercise(id)!), ...extra];
  candidateCache.set(tagId, list);
  return list;
}

// ── Helpers ─────────────────────────────────────────────────────────────────────────────────────────

const SIDE_RANK = (side: Side | undefined): number => (side === 'left' ? 1 : side === 'right' ? 2 : 0);

interface CleanTag {
  id: ErrorTagId;
  side?: Side;
  severity: number;
}

function cleanTags(tags: readonly MovementTag[] | undefined): CleanTag[] {
  const merged = new Map<string, CleanTag>();
  for (const t of Array.isArray(tags) ? tags : []) {
    if (!t || !isErrorTagId(t.id)) continue;
    const side = t.side === 'left' || t.side === 'right' ? t.side : undefined;
    const sev = Number.isFinite(t.severity) ? Math.min(1, Math.max(0, t.severity)) : 0;
    const key = `${t.id}|${side ?? ''}`;
    const prev = merged.get(key);
    if (!prev || sev > prev.severity) merged.set(key, { id: t.id, ...(side ? { side } : {}), severity: sev });
  }
  return [...merged.values()].sort(
    (a, b) => b.severity - a.severity || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || SIDE_RANK(a.side) - SIDE_RANK(b.side),
  );
}

function randomUuid(): string {
  const c = (globalThis as { crypto?: { randomUUID?: () => string; getRandomValues?: (a: Uint8Array) => Uint8Array } }).crypto;
  if (c && typeof c.randomUUID === 'function') return c.randomUUID();
  // Insecure browser contexts lack randomUUID but still provide getRandomValues.
  const bytes = new Uint8Array(16);
  if (c && typeof c.getRandomValues === 'function') c.getRandomValues(bytes);
  else for (let i = 0; i < 16; i++) bytes[i] = Math.floor(Math.random() * 256);
  bytes[6] = (bytes[6]! & 0x0f) | 0x40;
  bytes[8] = (bytes[8]! & 0x3f) | 0x80;
  const hex = [...bytes].map((b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

function planId(seed: string | undefined): string {
  return seed !== undefined ? seededUuidV4(mulberry32(hashSeed(seed))) : randomUuid();
}

function toItem(ex: Exercise, sets: number, reason: RoutineItem['reason']): RoutineItem {
  const d = ex.dosage;
  return {
    exerciseId: ex.id,
    sets,
    ...(d.reps !== undefined ? { reps: d.reps } : {}),
    ...(d.holdSec !== undefined ? { holdSec: d.holdSec } : {}),
    perSide: d.perSide,
    restSec: d.restSec,
    estimatedSec: estimateRoutineItemSec(d, sets),
    reason,
  };
}

interface Pick_ {
  ex: Exercise;
  reason: RoutineItem['reason'];
}

/** Rule 5: sets for the non-warm-up items (exhaustive search over 1..PLANNER_MAX_SETS each). */
function chooseSets(adjustable: readonly Exercise[], fixedSec: number, target: number): number[] {
  const upper = target + PLANNER_TOLERANCE_SEC, lower = target - PLANNER_TOLERANCE_SEC;
  const n = adjustable.length;
  const secs = adjustable.map((ex) => Array.from({ length: PLANNER_MAX_SETS }, (_, i) => estimateRoutineItemSec(ex.dosage, i + 1)));
  const state: { best: { sets: number[]; key: number[] } | null } = { best: null };
  const sets = new Array<number>(n).fill(1);
  const visit = (i: number): void => {
    if (i === n) {
      let total = fixedSec, deviation = 0;
      for (let j = 0; j < n; j++) {
        total += secs[j]![sets[j]! - 1]!;
        deviation += Math.abs(sets[j]! - adjustable[j]!.dosage.sets);
      }
      if (total > upper) return;
      const key = [total >= lower ? 0 : 1, deviation, Math.abs(total - target), ...sets.map((s) => -s)];
      if (!state.best || compareKeys(key, state.best.key) < 0) state.best = { sets: [...sets], key };
      return;
    }
    for (let s = 1; s <= PLANNER_MAX_SETS; s++) {
      sets[i] = s;
      visit(i + 1);
    }
  };
  visit(0);
  // Selection guarantees the all-ones combination fits, so `best` is always found.
  return state.best ? state.best.sets : new Array<number>(n).fill(1);
}

function compareKeys(a: readonly number[], b: readonly number[]): number {
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i]! - b[i]!;
  return 0;
}

// ── Public API ──────────────────────────────────────────────────────────────────────────────────────

export function planRoutine(input: PlannerInput): PlannerResult {
  if (input.painReported) return { status: 'withheld', withheldReason: PLANNER_WITHHELD_REASON };

  const target = input.targetSec ?? PLANNER_DEFAULT_TARGET_SEC;
  if (!Number.isFinite(target) || target < MIN_TARGET_SEC || target > MAX_TARGET_SEC) {
    throw new RoutineInputError('invalid_target', `targetSec must be between ${MIN_TARGET_SEC} and ${MAX_TARGET_SEC} seconds.`);
  }
  const upper = target + PLANNER_TOLERANCE_SEC, lower = target - PLANNER_TOLERANCE_SEC;
  const beginnerOnly = (input.experienceLevel ?? 'new') === 'new';
  const excluded = new Set(Array.isArray(input.excludeExerciseIds) ? input.excludeExerciseIds : []);
  const warmUp = libraryExercise(PLANNER_WARM_UP_ID)!;

  const picks: Pick_[] = [{ ex: warmUp, reason: 'warm_up' }];
  const chosen = new Set<string>([warmUp.id]);
  const minTotal = () => picks.reduce((s, p) => s + estimateRoutineItemSec(p.ex.dosage, p.ex.id === warmUp.id ? p.ex.dosage.sets : 1), 0);
  const defaultTotal = () => picks.reduce((s, p) => s + estimateRoutineItemSec(p.ex.dosage, p.ex.dosage.sets), 0);
  const allowed = (ex: Exercise) =>
    !chosen.has(ex.id) && !excluded.has(ex.id) && (!beginnerOnly || ex.level === 'beginner') &&
    minTotal() + estimateRoutineItemSec(ex.dosage, 1) <= upper;

  // Rule 3: one exercise per tag, in severity order.
  const tags = cleanTags(input.tags);
  const addedFor = new Map<CleanTag, string>();
  for (const tag of tags) {
    if (picks.length >= PLANNER_MAX_ITEMS) break;
    const ex = plannerCandidates(tag.id).find(allowed);
    if (!ex) continue;
    picks.push({ ex, reason: tag.id });
    chosen.add(ex.id);
    addedFor.set(tag, ex.id);
  }

  // Rule 4: foundation fill while the routine is still short.
  const generalIds: string[] = [];
  for (const id of PLANNER_FOUNDATION_IDS) {
    if (picks.length >= PLANNER_MAX_ITEMS || defaultTotal() >= lower) break;
    const ex = libraryExercise(id);
    if (!ex || !allowed(ex)) continue;
    picks.push({ ex, reason: 'general' });
    chosen.add(ex.id);
    generalIds.push(ex.id);
  }

  // Rule 5: sets.
  const adjustable = picks.slice(1).map((p) => p.ex);
  const warmSec = estimateRoutineItemSec(warmUp.dosage, warmUp.dosage.sets);
  const sets = chooseSets(adjustable, warmSec, target);
  const items = [toItem(warmUp, warmUp.dosage.sets, 'warm_up'), ...picks.slice(1).map((p, i) => toItem(p.ex, sets[i]!, p.reason))];

  // Rule 6: rationale.
  const planIds = picks.slice(1).map((p) => p.ex.id);
  const rationale: RoutinePlan['rationale'] = tags.map((tag) => {
    const added = addedFor.get(tag);
    const candidateIds = new Set(plannerCandidates(tag.id).map((e) => e.id));
    const exerciseIds = added ? [added] : planIds.filter((id) => candidateIds.has(id));
    return { tagId: tag.id, ...(tag.side ? { side: tag.side } : {}), exerciseIds };
  });
  if (tags.length === 0 || generalIds.length > 0) rationale.push({ tagId: 'general', exerciseIds: generalIds });

  const now = (input.now ?? (() => new Date()))();
  const plan: RoutinePlan = {
    id: planId(input.seed),
    createdAt: now.toISOString(),
    source: 'planner',
    ...(input.sourceAssessmentId !== undefined ? { sourceAssessmentId: input.sourceAssessmentId } : {}),
    rulesVersion: PLANNER_RULES_VERSION,
    libraryVersion: EXERCISE_LIBRARY.version,
    totalSec: items.reduce((s, it) => s + it.estimatedSec, 0),
    targetSec: target,
    items,
    rationale,
  };
  return { status: 'planned', plan };
}

export function buildAssignedRoutine(exerciseIds: string[], opts: { note?: string; now?: () => Date; id?: string } = {}): RoutinePlan {
  if (!Array.isArray(exerciseIds) || exerciseIds.length === 0) throw new RoutineInputError('empty', 'Choose at least one exercise.');
  if (exerciseIds.length > MAX_ASSIGNED_EXERCISES) {
    throw new RoutineInputError('too_many', `Choose at most ${MAX_ASSIGNED_EXERCISES} exercises.`);
  }
  if (new Set(exerciseIds).size !== exerciseIds.length) throw new RoutineInputError('duplicate', 'Each exercise can only be added once.');
  const exercises = exerciseIds.map((id) => {
    const ex = typeof id === 'string' ? libraryExercise(id) : undefined;
    if (!ex) throw new RoutineInputError('unknown_exercise', `Unknown exercise id: ${String(id)}`);
    return ex;
  });
  const note = typeof opts.note === 'string' ? opts.note.trim() : '';
  if (note.length > MAX_ASSIGNED_NOTE_CHARS) {
    throw new RoutineInputError('note_too_long', `The note must be at most ${MAX_ASSIGNED_NOTE_CHARS} characters.`);
  }
  const items = exercises.map((ex) => toItem(ex, ex.dosage.sets, ex.id === PLANNER_WARM_UP_ID ? 'warm_up' : 'general'));
  const totalSec = items.reduce((s, it) => s + it.estimatedSec, 0);
  return {
    id: opts.id ?? randomUuid(),
    createdAt: (opts.now ?? (() => new Date()))().toISOString(),
    source: 'clinician',
    rulesVersion: PLANNER_RULES_VERSION,
    libraryVersion: EXERCISE_LIBRARY.version,
    totalSec,
    targetSec: totalSec,
    items,
    rationale: [{ tagId: 'general', exerciseIds: [...exerciseIds] }],
    ...(note ? { note } : {}),
    assignedByLabel: CLINICIAN_ASSIGNED_LABEL,
  };
}
