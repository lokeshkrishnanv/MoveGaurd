/**
 * Exercise library loader (data/exercises.json, shared with the Python API).
 *
 * The JSON is validated structurally once at module load and then deep-frozen, so a malformed edit fails
 * fast (in tests and at app start) instead of producing broken routines. The library is a development draft:
 * every item carries `reviewStatus: "pending_clinical_review"` until a qualified physiotherapist reviews it.
 */
import type { ErrorTagId, Exercise, ExerciseCategory, ExerciseDemo } from '../types';
import libraryJson from '../../data/exercises.json';

export interface ExerciseLibrary {
  version: string;
  reviewStatus: Exercise['reviewStatus'];
  exercises: Exercise[];
}

/** Every ErrorTagId, used to validate `targets` (kept in sync with the union by the type check below). */
const ERROR_TAG_IDS = [
  'knee_valgus',
  'stiff_landing',
  'slow_stabilization',
  'trunk_lean',
  'asymmetry',
  'limited_range',
  'form_drift',
  'inconsistent_movement',
  'pelvic_drop',
  'overstride',
  'low_cadence',
  'vertical_oscillation',
] as const satisfies readonly ErrorTagId[];
type MissingTagId = Exclude<ErrorTagId, (typeof ERROR_TAG_IDS)[number]>;
const ALL_TAGS_LISTED: [MissingTagId] extends [never] ? true : never = true;
void ALL_TAGS_LISTED;

export function isErrorTagId(value: unknown): value is ErrorTagId {
  return typeof value === 'string' && (ERROR_TAG_IDS as readonly string[]).includes(value);
}

const CATEGORIES: readonly ExerciseCategory[] = ['mobility', 'activation', 'strength', 'control', 'landing'];
const LEVELS: readonly Exercise['level'][] = ['beginner', 'intermediate'];
const REVIEW: readonly Exercise['reviewStatus'][] = ['pending_clinical_review', 'approved'];
const VIEWS: readonly ExerciseDemo['view'][] = ['frontal', 'sagittal'];

/** RigPose fields plus the whole-body fields the rig also understands (RigPoseExt). */
const POSE_KEYS = new Set([
  'pelvisDrop', 'pelvisShift', 'pelvisTilt', 'yaw', 'rootLift', 'rootForward',
  'trunkFlexion', 'trunkLateral', 'trunkRotation', 'neckFlexion',
  'hipFlexionL', 'hipFlexionR', 'hipAbductionL', 'hipAbductionR', 'hipRotationL', 'hipRotationR',
  'kneeFlexionL', 'kneeFlexionR', 'kneeValgusL', 'kneeValgusR', 'ankleFlexionL', 'ankleFlexionR',
  'shoulderFlexionL', 'shoulderFlexionR', 'shoulderAbductionL', 'shoulderAbductionR', 'elbowFlexionL', 'elbowFlexionR',
  'bodyPitch', 'bodyRoll', 'supportBias',
]);

export class ExerciseLibraryError extends Error {
  constructor(message: string) {
    super(`Invalid exercise library: ${message}`);
    this.name = 'ExerciseLibraryError';
  }
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => typeof v === 'object' && v !== null && !Array.isArray(v);
const isText = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function fail(path: string, problem: string): never {
  throw new ExerciseLibraryError(`${path} ${problem}`);
}

function textList(v: unknown, path: string, min: number, max = Infinity): string[] {
  if (!Array.isArray(v) || v.length < min || v.length > max) fail(path, `must be a list of ${min}${max < Infinity ? `-${max}` : '+'} items`);
  v.forEach((s, i) => { if (!isText(s)) fail(`${path}[${i}]`, 'must be non-empty text'); });
  return [...(v as string[])];
}

function oneOf<T extends string>(v: unknown, allowed: readonly T[], path: string): T {
  if (typeof v !== 'string' || !(allowed as readonly string[]).includes(v)) fail(path, `must be one of ${allowed.join(', ')}`);
  return v as T;
}

function parseDemo(v: unknown, path: string): ExerciseDemo {
  if (!isObj(v)) fail(path, 'must be an object');
  const view = oneOf(v.view, VIEWS, `${path}.view`);
  if (!isNum(v.durationSec) || v.durationSec <= 0) fail(`${path}.durationSec`, 'must be a positive number');
  if (typeof v.loop !== 'boolean') fail(`${path}.loop`, 'must be a boolean');
  if (!Array.isArray(v.keyframes) || v.keyframes.length < 2) fail(`${path}.keyframes`, 'must have at least 2 keyframes');
  let lastT = -Infinity;
  v.keyframes.forEach((k: unknown, i: number) => {
    const kp = `${path}.keyframes[${i}]`;
    if (!isObj(k) || !isNum(k.t) || k.t < 0 || k.t > 1) fail(`${kp}.t`, 'must be a number in [0, 1]');
    if (k.t <= lastT) fail(`${kp}.t`, 'must be strictly increasing');
    lastT = k.t;
    if (!isObj(k.pose)) fail(`${kp}.pose`, 'must be an object');
    for (const [key, val] of Object.entries(k.pose)) {
      if (!POSE_KEYS.has(key)) fail(`${kp}.pose.${key}`, 'is not a rig pose field');
      if (!isNum(val)) fail(`${kp}.pose.${key}`, 'must be a finite number');
    }
  });
  const keyframes = (v.keyframes as ExerciseDemo['keyframes']).map((k) => ({ t: k.t, pose: { ...k.pose } }));
  return { view, durationSec: v.durationSec, loop: v.loop, keyframes };
}

function parseExercise(v: unknown, path: string): Exercise {
  if (!isObj(v)) fail(path, 'must be an object');
  if (typeof v.id !== 'string' || !/^[a-z][a-z0-9_]*$/.test(v.id)) fail(`${path}.id`, 'must be a snake_case id');
  const p = `${path}(${v.id})`;
  for (const key of ['name', 'summary', 'description'] as const) if (!isText(v[key])) fail(`${p}.${key}`, 'must be non-empty text');
  const targets = v.targets;
  if (!Array.isArray(targets) || !targets.every(isErrorTagId) || new Set(targets).size !== targets.length) {
    fail(`${p}.targets`, 'must be a list of distinct ErrorTagIds');
  }
  const d = v.dosage;
  if (!isObj(d)) fail(`${p}.dosage`, 'must be an object');
  if (!Number.isInteger(d.sets) || (d.sets as number) < 1) fail(`${p}.dosage.sets`, 'must be an integer >= 1');
  const hasReps = d.reps !== undefined, hasHold = d.holdSec !== undefined;
  if (hasReps === hasHold) fail(`${p}.dosage`, 'must have exactly one of reps or holdSec');
  if (hasReps && (!Number.isInteger(d.reps) || (d.reps as number) < 1)) fail(`${p}.dosage.reps`, 'must be an integer >= 1');
  if (hasHold && (!isNum(d.holdSec) || d.holdSec <= 0)) fail(`${p}.dosage.holdSec`, 'must be a positive number');
  if (typeof d.perSide !== 'boolean') fail(`${p}.dosage.perSide`, 'must be a boolean');
  if (!isNum(d.restSec) || d.restSec < 0) fail(`${p}.dosage.restSec`, 'must be a number >= 0');
  if (!isNum(d.secPerRep) || d.secPerRep <= 0) fail(`${p}.dosage.secPerRep`, 'must be a positive number');
  if (!Array.isArray(v.equipment) || !v.equipment.every(isText)) fail(`${p}.equipment`, 'must be a list of text (empty = none)');
  return {
    id: v.id,
    name: v.name as string,
    summary: v.summary as string,
    description: v.description as string,
    category: oneOf(v.category, CATEGORIES, `${p}.category`),
    targets: [...(targets as ErrorTagId[])],
    instructions: textList(v.instructions, `${p}.instructions`, 3, 6),
    precautions: textList(v.precautions, `${p}.precautions`, 1),
    equipment: [...(v.equipment as string[])],
    dosage: {
      sets: d.sets as number,
      ...(hasReps ? { reps: d.reps as number } : { holdSec: d.holdSec as number }),
      perSide: d.perSide,
      restSec: d.restSec,
      secPerRep: d.secPerRep,
    },
    level: oneOf(v.level, LEVELS, `${p}.level`),
    demo: parseDemo(v.demo, `${p}.demo`),
    reviewStatus: oneOf(v.reviewStatus, REVIEW, `${p}.reviewStatus`),
  };
}

/** Validate raw library JSON (throws ExerciseLibraryError with the offending path). */
export function parseExerciseLibrary(input: unknown): ExerciseLibrary {
  if (!isObj(input)) fail('library', 'must be an object');
  if (!isText(input.version)) fail('version', 'must be non-empty text');
  const reviewStatus = oneOf(input.reviewStatus, REVIEW, 'reviewStatus');
  if (!Array.isArray(input.exercises) || input.exercises.length === 0) fail('exercises', 'must be a non-empty list');
  const exercises = input.exercises.map((e: unknown, i: number) => parseExercise(e, `exercises[${i}]`));
  const seen = new Set<string>();
  for (const e of exercises) {
    if (seen.has(e.id)) fail(`exercises(${e.id})`, 'is duplicated');
    seen.add(e.id);
  }
  return { version: input.version, reviewStatus, exercises };
}

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

/** The validated, immutable library. */
export const EXERCISE_LIBRARY: Readonly<ExerciseLibrary> = deepFreeze(parseExerciseLibrary(libraryJson));

const BY_ID: ReadonlyMap<string, Exercise> = new Map(EXERCISE_LIBRARY.exercises.map((e) => [e.id, e]));

export function libraryExercises(): readonly Exercise[] {
  return EXERCISE_LIBRARY.exercises;
}

export function libraryExercise(id: string): Exercise | undefined {
  return BY_ID.get(id);
}
