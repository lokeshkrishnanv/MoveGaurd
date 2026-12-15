import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync } from 'node:fs';
import rawLibrary from '../../data/exercises.json';
import { ExerciseLibraryError, getExercise, getLibraryReviewStatus, getLibraryVersion, listExercises, parseExerciseLibrary } from './index';

const CANONICAL_IDS = [
  'marching_warm_up', 'ankle_knee_to_wall', 'hip_flexor_kneeling_stretch', 'glute_bridge', 'side_lying_hip_abduction',
  'clamshell', 'banded_lateral_walk', 'dead_bug', 'side_plank_knees', 'bodyweight_box_squat', 'tempo_squat_pause',
  'split_squat_supported', 'lateral_step_down', 'single_leg_balance', 'snap_down_soft_landing', 'drop_landing_stick',
  'calf_raise', 'a_march_posture', 'quick_step_cadence_drill',
];
const MAY_BE_INTERMEDIATE = new Set(['drop_landing_stick', 'snap_down_soft_landing', 'lateral_step_down']);
/** Medical claims or promises the copy must never make. */
const BANNED = /\b(diagnos\w*|cure\w*|treat\w*|heal\w*|guarantee\w*|prevent\w*|rehab\w*|therap\w*|injury-free)\b/i;

describe('exercise library', () => {
  const exercises = listExercises();

  it('contains exactly the canonical ids, marked as pending clinical review', () => {
    expect(exercises.map((e) => e.id)).toEqual(CANONICAL_IDS);
    expect(getLibraryVersion()).toBe('library-2026-12-dev');
    expect(getLibraryReviewStatus()).toBe('pending_clinical_review');
    expect(exercises.every((e) => e.reviewStatus === 'pending_clinical_review')).toBe(true);
    expect(getExercise('glute_bridge')?.name).toBe('Glute bridge');
    expect(getExercise('nope')).toBeUndefined();
    expect(Object.isFrozen(getExercise('clamshell')!.dosage)).toBe(true);
  });

  it('meets the content standards', () => {
    for (const e of exercises) {
      const text = [e.name, e.summary, e.description, ...e.instructions, ...e.precautions, ...e.equipment].join(' ');
      expect(text, e.id).not.toMatch(BANNED);
      expect(e.instructions.length, e.id).toBeGreaterThanOrEqual(3);
      expect(e.instructions.length, e.id).toBeLessThanOrEqual(6);
      expect(e.precautions.some((p) => /stop if you feel sharp pain/i.test(p)), e.id).toBe(true);
      if (!MAY_BE_INTERMEDIATE.has(e.id)) expect(e.level, e.id).toBe('beginner');
      if (e.equipment.some((q) => /band/i.test(q))) {
        expect(e.equipment.find((q) => /band/i.test(q)), e.id).toMatch(/\(optional\)/);
        expect(e.description, e.id).toMatch(/without a band/i);
      }
      const d = e.dosage;
      expect(d.sets, e.id).toBeGreaterThanOrEqual(1);
      expect(d.sets, e.id).toBeLessThanOrEqual(3);
      expect(d.restSec, e.id).toBeLessThanOrEqual(45);
      if (d.reps !== undefined) {
        expect(d.reps, e.id).toBeGreaterThanOrEqual(5);
        expect(d.reps, e.id).toBeLessThanOrEqual(15);
        expect(d.secPerRep, e.id).toBeLessThanOrEqual(6);
        expect(Number.isInteger(d.reps * d.secPerRep), e.id).toBe(true); // whole-second timing (no rounding parity issues)
      } else {
        expect(d.holdSec, e.id).toBeGreaterThanOrEqual(15);
        expect(d.holdSec, e.id).toBeLessThanOrEqual(45);
        expect(d.secPerRep, e.id).toBe(d.holdSec); // one "rep" is one hold
      }
    }
  });

  it('is consistent with data/error_tags.json exerciseTargets', () => {
    const path = new URL('../../data/error_tags.json', import.meta.url);
    if (!existsSync(path)) return; // written by another module; checked whenever present
    const defs = JSON.parse(readFileSync(path, 'utf8')) as { tags: { id: string; exerciseTargets: string[] }[] };
    expect(defs.tags.length).toBe(12);
    for (const def of defs.tags) {
      for (const id of def.exerciseTargets) {
        const ex = getExercise(id);
        expect(ex, `${def.id} → ${id} is not a library exercise`).toBeDefined();
        expect(ex!.targets, `${id} should list ${def.id} in its targets`).toContain(def.id);
      }
    }
  });

  it('rejects malformed library data with the offending path', () => {
    const clone = () => JSON.parse(JSON.stringify(rawLibrary)) as { exercises: Record<string, unknown>[] };
    const breakIt = (mutate: (e: Record<string, unknown>) => void, message: RegExp) => {
      const lib = clone();
      mutate(lib.exercises[3]!);
      expect(() => parseExerciseLibrary(lib)).toThrow(ExerciseLibraryError);
      expect(() => parseExerciseLibrary(lib)).toThrow(message);
    };
    breakIt((e) => { e.name = ' '; }, /glute_bridge\)\.name/);
    breakIt((e) => { e.targets = ['knee_valgus', 'bad_tag']; }, /targets/);
    breakIt((e) => { (e.dosage as Record<string, unknown>).holdSec = 10; }, /exactly one of reps or holdSec/);
    breakIt((e) => { (e.demo as { keyframes: { pose: Record<string, number> }[] }).keyframes[0]!.pose.hipFlex = 3; }, /not a rig pose field/);
    breakIt((e) => { (e.demo as { keyframes: { t: number }[] }).keyframes[1]!.t = 0; }, /strictly increasing/);
    breakIt((e) => { e.instructions = ['Only one step.']; }, /instructions/);
    const dup = clone();
    dup.exercises[1] = dup.exercises[0]!;
    expect(() => parseExerciseLibrary(dup)).toThrow(/duplicated/);
  });
});
