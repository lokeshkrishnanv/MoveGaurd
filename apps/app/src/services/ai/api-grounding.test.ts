// @vitest-environment node
import { describe, expect, it } from 'vitest';
import {
  PAIN_STEP,
  checkAnswer,
  checkExplanation,
  findBannedLanguage,
  findForeignExercises,
  findUngroundedNumbers,
  isMedicalQuestion,
} from '../../../api/_lib/grounding';
import { groundedExplanation, sampleAssessment } from './api-fixtures';

describe('output grounding (ANALYSIS_SPEC §11)', () => {
  it('accepts a grounded explanation', () => {
    const res = checkExplanation(groundedExplanation(), sampleAssessment());
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.observations.map((o) => o.tagId)).toEqual(['knee_valgus', 'trunk_lean']);
      expect(res.value.observations[0].side).toBe('left');
    }
  });

  it('accepts numbers within rounding tolerance, including ratios as percentages', () => {
    const allowed = [14.27, 0.82, 82, 0.4512];
    expect(findUngroundedNumbers('peak 14°, ratio 0.82 (82%), settled in 0.45 s or 0.5 s', allowed)).toEqual([]);
    expect(findUngroundedNumbers('peak 15° and 3 sets of 10', allowed)).toEqual(['15', '3', '10']);
  });

  it('rejects invented numbers', () => {
    const e = groundedExplanation();
    e.observations[0].text = 'Your left knee moved inward by 25°.';
    expect(checkExplanation(e, sampleAssessment())).toEqual({ ok: false, problems: ['ungrounded_number'] });
  });

  it('rejects tags that were not produced and wrong sides', () => {
    const e = groundedExplanation();
    e.observations.push({ tagId: 'pelvic_drop', text: 'Your hips dropped.' });
    expect(checkExplanation(e, sampleAssessment())).toMatchObject({ ok: false, problems: ['unknown_tag'] });
    const s = groundedExplanation();
    s.observations[0].side = 'right';
    expect(checkExplanation(s, sampleAssessment())).toMatchObject({ ok: false, problems: ['side_mismatch'] });
  });

  it.each([
    'This is not a diagnosis.',
    'It could lead to a tear in the knee.',
    'There is an injury risk of 40 points.',
    'This will cure your knee problem.',
    'These exercises treat the issue.',
    'We guarantee results.',
    'It may point to a disease.',
    'You have a high probability of getting hurt.',
  ])('rejects banned diagnostic wording: %s', (text) => {
    expect(findBannedLanguage(text).length).toBeGreaterThan(0);
    const e = groundedExplanation();
    e.summary = text;
    expect(checkExplanation(e, sampleAssessment())).toMatchObject({ ok: false });
  });

  it('rejects exercises outside the library but allows exact library names', () => {
    expect(findForeignExercises('Try walking lunges and a few burpees.').length).toBe(2);
    expect(findForeignExercises('Try the Side plank on knees and the Box squat.')).toEqual([]);
    expect(findForeignExercises('Hold a plank.').length).toBe(1);
    const e = groundedExplanation();
    e.nextSteps = ['Do Bulgarian split squats daily.'];
    expect(checkExplanation(e, sampleAssessment())).toMatchObject({ ok: false, problems: ['foreign_exercise'] });
  });

  it('enforces length limits and the schema', () => {
    const long = groundedExplanation();
    long.summary = 'Calm words. '.repeat(80);
    expect(checkExplanation(long, sampleAssessment())).toMatchObject({ ok: false, problems: ['length'] });
    expect(checkExplanation({ summary: 1 }, sampleAssessment())).toEqual({ ok: false, problems: ['schema'] });
    expect(checkExplanation({ ...groundedExplanation(), nextSteps: [] }, sampleAssessment())).toMatchObject({ ok: false });
  });

  it('leads next steps with seeing a professional when pain was reported', () => {
    const res = checkExplanation(groundedExplanation(), sampleAssessment({ painReported: true }));
    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.value.nextSteps[0]).toBe(PAIN_STEP);
      expect(res.value.nextSteps.length).toBeLessThanOrEqual(4);
    }
  });

  it('validates ask answers and passes declines through', () => {
    const a = sampleAssessment();
    expect(checkAnswer({ answer: 'Keeping your knee over your toes spreads effort evenly.', declined: false, declineReason: 'none' }, a).ok).toBe(true);
    expect(checkAnswer({ answer: 'Do 4 sets of lunges.', declined: false, declineReason: 'none' }, a)).toMatchObject({ ok: false });
    expect(checkAnswer({ answer: '', declined: true, declineReason: 'medical' }, a)).toMatchObject({ ok: true, value: { declined: true, declineReason: 'medical' } });
  });

  it('pre-screens medical questions', () => {
    expect(isMedicalQuestion('My knee hurts when I squat, what is wrong?')).toBe(true);
    expect(isMedicalQuestion('Do I have an ACL injury?')).toBe(true);
    expect(isMedicalQuestion('Why does knee alignment matter?')).toBe(false);
    expect(isMedicalQuestion('Which exercise should I start with?')).toBe(false);
  });
});
