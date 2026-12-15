import { describe, expect, it } from 'vitest';
import type { ErrorTagId, MovementTag, PlannerInput, RoutinePlan } from '../types';
import {
  CLINICIAN_ASSIGNED_LABEL,
  PLANNER_WARM_UP_ID,
  PLANNER_WITHHELD_REASON,
  RoutineInputError,
  buildAssignedRoutine,
  estimateRoutineItemSec,
  getExercise,
  listExercises,
  planRoutine,
  plannerCandidates,
} from './index';

const NOW = () => new Date('2026-12-15T08:30:00.000Z');
const ALL_TAGS: ErrorTagId[] = [
  'knee_valgus', 'stiff_landing', 'slow_stabilization', 'trunk_lean', 'asymmetry', 'limited_range',
  'form_drift', 'inconsistent_movement', 'pelvic_drop', 'overstride', 'low_cadence', 'vertical_oscillation',
];
const tag = (id: ErrorTagId, severity: number, side?: 'left' | 'right'): MovementTag => ({ id, severity, metricIds: [], ...(side ? { side } : {}) });
const plan = (input: Partial<PlannerInput>): RoutinePlan => {
  const r = planRoutine({ tags: [], painReported: false, now: NOW, seed: 'test', ...input });
  expect(r.status).toBe('planned');
  return r.plan!;
};
const libraryIds = new Set(listExercises().map((e) => e.id));

describe('planRoutine', () => {
  it('withholds the routine when pain is reported', () => {
    const r = planRoutine({ tags: [tag('knee_valgus', 0.9, 'left')], painReported: true, now: NOW });
    expect(r).toEqual({ status: 'withheld', withheldReason: PLANNER_WITHHELD_REASON });
    expect(r.withheldReason).toMatch(/qualified healthcare professional/);
  });

  it('is deterministic for a seed and uses a random UUID without one', () => {
    const input: PlannerInput = { tags: [tag('knee_valgus', 0.8, 'left'), tag('stiff_landing', 0.6)], painReported: false, seed: 'a-1', now: NOW };
    const a = planRoutine(input), b = planRoutine(input);
    expect(a).toEqual(b);
    expect(a.plan!.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(planRoutine({ ...input, seed: 'a-2' }).plan!.id).not.toBe(a.plan!.id);
    const r1 = planRoutine({ ...input, seed: undefined }).plan!, r2 = planRoutine({ ...input, seed: undefined }).plan!;
    expect(r1.id).not.toBe(r2.id);
    expect({ ...r1, id: '' }).toEqual({ ...r2, id: '' });
    expect(a.plan!.createdAt).toBe('2026-12-15T08:30:00.000Z');
  });

  it('starts with the ≈45 s warm-up and fills the plan header', () => {
    const p = plan({ tags: [tag('pelvic_drop', 0.7, 'right')], sourceAssessmentId: 'asm-1' });
    expect(p.items[0]).toMatchObject({ exerciseId: PLANNER_WARM_UP_ID, reason: 'warm_up', sets: 1, estimatedSec: 45 });
    expect(p).toMatchObject({ source: 'planner', rulesVersion: 'planner-v1', libraryVersion: 'library-2026-12-dev', targetSec: 360, sourceAssessmentId: 'asm-1' });
    expect(p.assignedByLabel).toBeUndefined();
  });

  it('picks the first eligible priority exercise per tag, in severity order, with sides in the rationale', () => {
    const p = plan({ tags: [tag('stiff_landing', 0.6), tag('knee_valgus', 0.9, 'left'), tag('knee_valgus', 0.7, 'right')], experienceLevel: 'regular' });
    const [kvL, kvR] = plannerCandidates('knee_valgus');
    expect(p.items.slice(1, 4).map((i) => [i.exerciseId, i.reason])).toEqual([
      [kvL!.id, 'knee_valgus'],
      [kvR!.id, 'knee_valgus'],
      [plannerCandidates('stiff_landing')[0]!.id, 'stiff_landing'],
    ]);
    expect(p.rationale.slice(0, 3)).toEqual([
      { tagId: 'knee_valgus', side: 'left', exerciseIds: [kvL!.id] },
      { tagId: 'knee_valgus', side: 'right', exerciseIds: [kvR!.id] },
      { tagId: 'stiff_landing', exerciseIds: [plannerCandidates('stiff_landing')[0]!.id] },
    ]);
  });

  it('builds a general maintenance routine from the foundation exercises when there are no tags', () => {
    const p = plan({ tags: [] });
    // Fill stops once the routine reaches targetSec − 30 at library sets (45 + 100 + 105 + 102 = 352 s).
    expect(p.items.map((i) => i.exerciseId)).toEqual([PLANNER_WARM_UP_ID, 'glute_bridge', 'single_leg_balance', 'dead_bug']);
    expect(p.totalSec).toBe(352);
    expect(p.items.slice(1).every((i) => i.reason === 'general')).toBe(true);
    expect(p.rationale).toEqual([{ tagId: 'general', exerciseIds: ['glute_bridge', 'single_leg_balance', 'dead_bug'] }]);
    // calf_raise fills in when an earlier foundation exercise is excluded.
    expect(plan({ tags: [], excludeExerciseIds: ['dead_bug'] }).items.map((i) => i.exerciseId)).toContain('calf_raise');
  });

  it('keeps total time within targetSec ± 30 (never above) for many tag combinations, with library ids only', () => {
    const combos: MovementTag[][] = [];
    ALL_TAGS.forEach((a, i) => {
      combos.push([tag(a, 0.7)], [tag(a, 0.9, 'left'), tag(a, 0.6, 'right')]);
      ALL_TAGS.slice(i + 1).forEach((b, j) => combos.push([tag(a, 0.5 + (i % 5) / 10), tag(b, 0.55 + (j % 4) / 10, j % 2 ? 'left' : undefined)]));
    });
    for (let i = 0; i + 5 < ALL_TAGS.length; i++) combos.push(ALL_TAGS.slice(i, i + 6).map((id, k) => tag(id, 1 - k * 0.1)));
    let count = 0;
    for (const tags of combos) {
      for (const experienceLevel of ['new', 'regular', 'competitive'] as const) {
        for (const targetSec of [360, 300, 480]) {
          const p = plan({ tags, experienceLevel, targetSec });
          expect(p.totalSec).toBeLessThanOrEqual(targetSec + 30);
          expect(p.totalSec).toBeGreaterThanOrEqual(targetSec - 30);
          expect(p.totalSec).toBe(p.items.reduce((s, it) => s + it.estimatedSec, 0));
          expect(p.items.length).toBeLessThanOrEqual(5);
          expect(new Set(p.items.map((it) => it.exerciseId)).size).toBe(p.items.length);
          for (const it of p.items) {
            expect(libraryIds.has(it.exerciseId)).toBe(true);
            expect(it.sets).toBeGreaterThanOrEqual(1);
            expect(it.sets).toBeLessThanOrEqual(4);
          }
          for (const r of p.rationale) for (const id of r.exerciseIds) expect(p.items.some((it) => it.exerciseId === id)).toBe(true);
          count++;
        }
      }
    }
    expect(count).toBeGreaterThan(700);
  });

  it('times items as sets × work × sides + rests + 10 s transition', () => {
    const clam = getExercise('clamshell')!; // 10 reps × 2 s, per side, 20 s rest
    expect(estimateRoutineItemSec(clam.dosage, 1)).toBe(1 * 10 * 2 * 2 + 0 + 10);
    expect(estimateRoutineItemSec(clam.dosage, 2)).toBe(2 * 10 * 2 * 2 + 20 + 10);
    const plank = getExercise('side_plank_knees')!; // 20 s hold, per side, 20 s rest
    expect(estimateRoutineItemSec(plank.dosage, 3)).toBe(3 * 20 * 2 + 2 * 20 + 10);
    const bridge = getExercise('glute_bridge')!; // both sides together
    expect(estimateRoutineItemSec(bridge.dosage, 2)).toBe(2 * 10 * 3 + 30 + 10);
    const p = plan({ tags: [tag('knee_valgus', 0.8, 'left')] });
    for (const it of p.items) expect(it.estimatedSec).toBe(estimateRoutineItemSec(getExercise(it.exerciseId)!.dosage, it.sets));
  });

  it('gives beginners (new or unknown level) beginner exercises only', () => {
    const tags = [tag('stiff_landing', 0.9), tag('knee_valgus', 0.8, 'right'), tag('asymmetry', 0.7)];
    const exclude = ['snap_down_soft_landing']; // next stiff_landing candidate is the intermediate drop landing
    for (const experienceLevel of ['new', undefined] as const) {
      const p = plan({ tags, experienceLevel, excludeExerciseIds: exclude });
      expect(p.items.every((it) => getExercise(it.exerciseId)!.level === 'beginner')).toBe(true);
    }
    const regular = plan({ tags, experienceLevel: 'regular', excludeExerciseIds: exclude });
    expect(regular.items.map((i) => i.exerciseId)).toContain('drop_landing_stick');
    expect(regular.items.map((i) => i.exerciseId)).not.toContain('snap_down_soft_landing');
  });

  it('lists already-chosen candidates when a tag cannot add a new exercise, and ignores unknown tags', () => {
    const tags = ALL_TAGS.map((id, k) => tag(id, 1 - k * 0.05));
    const p = plan({ tags: [...tags, { id: 'not_a_tag' as ErrorTagId, severity: 1, metricIds: [] }], experienceLevel: 'regular' });
    expect(p.items).toHaveLength(5);
    expect(p.rationale.map((r) => r.tagId)).toEqual(ALL_TAGS);
    const last = p.rationale[p.rationale.length - 1]!;
    expect(last.exerciseIds.every((id) => plannerCandidates('vertical_oscillation').some((e) => e.id === id))).toBe(true);
  });

  it('rejects an invalid target duration', () => {
    expect(() => planRoutine({ tags: [], painReported: false, targetSec: 30 })).toThrow(RoutineInputError);
    expect(() => planRoutine({ tags: [], painReported: false, targetSec: Number.NaN })).toThrow(RoutineInputError);
  });
});

describe('buildAssignedRoutine', () => {
  it('builds a clinician routine at library dosage', () => {
    const r = buildAssignedRoutine(['clamshell', 'glute_bridge'], { note: '  Twice a day.  ', now: NOW, id: 'r-1' });
    expect(r).toMatchObject({ id: 'r-1', source: 'clinician', assignedByLabel: CLINICIAN_ASSIGNED_LABEL, note: 'Twice a day.', createdAt: NOW().toISOString() });
    expect(r.items.map((i) => [i.exerciseId, i.sets, i.reason])).toEqual([['clamshell', 2, 'general'], ['glute_bridge', 2, 'general']]);
    expect(r.totalSec).toBe(110 + 100);
    expect(r.targetSec).toBe(r.totalSec);
    expect(r.rationale).toEqual([{ tagId: 'general', exerciseIds: ['clamshell', 'glute_bridge'] }]);
    expect(buildAssignedRoutine(['calf_raise'], { note: '   ' }).note).toBeUndefined();
  });

  it('rejects unknown, duplicate, empty or too many ids and long notes', () => {
    const code = (fn: () => unknown) => {
      try { fn(); } catch (e) { return e instanceof RoutineInputError ? e.code : 'other'; }
      return 'none';
    };
    expect(code(() => buildAssignedRoutine(['clamshell', 'made_up_stretch'], {}))).toBe('unknown_exercise');
    expect(code(() => buildAssignedRoutine(['clamshell', 'clamshell'], {}))).toBe('duplicate');
    expect(code(() => buildAssignedRoutine([], {}))).toBe('empty');
    expect(code(() => buildAssignedRoutine(listExercises().slice(0, 9).map((e) => e.id), {}))).toBe('too_many');
    expect(code(() => buildAssignedRoutine(['clamshell'], { note: 'x'.repeat(501) }))).toBe('note_too_long');
  });
});
