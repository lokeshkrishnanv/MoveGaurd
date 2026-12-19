// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { EXERCISES } from '../../../api/_lib/ai-data.generated';
import {
  PAIN_STEP,
  checkAnswer,
  checkExplanation,
  findBannedLanguage,
  findDosage,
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
    expect(checkExplanation(e, sampleAssessment())).toMatchObject({ ok: false, problems: expect.arrayContaining(['foreign_exercise', 'dosage']) });
  });

  // p9-no-gemini-inventions: exercise mentions must come from the library, without a list of every foreign exercise.
  it.each([
    'Try cossack squats to open your hips.',
    'Add glute kickbacks for hip strength.',
    'Lateral hops will train your landing.',
    'Finish with a short jog.',
    'Heel drops help your calves.',
    'Jump squats build power.',
    'Add box jumps once a landing feels easy.',
    'A calf stretch after practice helps.',
    'Agility drills can help your footwork.',
    'Go for a walk after your routine.',
    'Single-leg deadlifts improve balance.',
    'Nordic curls strengthen the hamstrings.',
    'Some yoga or foam rolling may help.',
    'Use a kettlebell for extra load.',
    'Mountain climbers and bird dogs work the trunk.',
    'Swimming is a good way to stay active.',
  ])('rejects an exercise, sport or equipment outside the library: %s', (text) => {
    expect(findForeignExercises(text).length).toBeGreaterThan(0);
    expect(checkAnswer({ answer: text, declined: false, declineReason: 'none' }, sampleAssessment())).toMatchObject({ ok: false, problems: expect.arrayContaining(['foreign_exercise']) });
  });

  it('accepts every library exercise by its exact name, plural and natural short form', () => {
    for (const e of EXERCISES) {
      expect(findForeignExercises(`Try the ${e.name} today.`), e.name).toEqual([]);
      expect(findForeignExercises(`A few ${e.name}s will help.`.toLowerCase()), e.name).toEqual([]);
    }
    for (const short of ['the side plank', 'a supported split squat', 'your hip flexor stretch', 'the cadence drill', 'calf raises', 'glute bridges', 'lateral step-downs']) {
      expect(findForeignExercises(`Keep practising ${short}.`), short).toEqual([]);
    }
  });

  it.each([
    'Do three sets of fifteen glute bridges every day for six weeks.',
    'Hold the Side plank on knees for thirty seconds.',
    'Practise the A-march twice a week.',
    'Do the Clamshell daily.',
    'Repeat the Dead bug three times a day.',
    'Add two rounds of the Calf raise.',
    'Keep going for two weeks, then re-check your squat.',
    'Do 42 repetitions of the Clamshell.',
  ])('rejects amounts and schedules (dosage): %s', (text) => {
    expect(findDosage(text, [42])).not.toEqual([]);
    expect(checkAnswer({ answer: text, declined: false, declineReason: 'none' }, sampleAssessment())).toMatchObject({ ok: false, problems: expect.arrayContaining(['dosage']) });
  });

  it.each([
    'Ice your knee after training and wear a knee brace.',
    'A massage or a heat pack can ease tight muscles.',
    'Taping your knee may help it feel supported.',
    'Supportive insoles or orthotics could help your feet.',
    'Some people take supplements for their joints.',
    'An injection or surgery is sometimes needed.',
  ])('rejects treatment advice: %s', (text) => {
    expect(findBannedLanguage(text).length).toBeGreaterThan(0);
    expect(checkAnswer({ answer: text, declined: false, declineReason: 'none' }, sampleAssessment())).toMatchObject({ ok: false, problems: expect.arrayContaining(['banned_language']) });
  });

  it('keeps accepting realistic, grounded coach wording for every assessment type', () => {
    const squat = sampleAssessment();
    const squatOut = {
      summary:
        'Your squat screening found two movement patterns to work on: your left knee moved inward, and your upper body leaned a little. Both are common and often improve with regular practice.',
      observations: [
        { tagId: 'knee_valgus', side: 'left', text: 'Your left knee drifted inward as you bent down, with a peak of 14°. Keeping your knee in line with your toes spreads the effort more evenly.' },
        { tagId: 'trunk_lean', text: 'Your upper body leaned slightly during the squat. A steadier trunk helps your legs move in a controlled way.' },
      ],
      nextSteps: [
        'Start with the Clamshell to build the muscles on the outside of your hip.',
        'Add the Glute bridge, and practise slow, controlled squats in front of a mirror with your knees over your toes.',
        'Hold the stretch gently when you do the Kneeling hip flexor stretch, and brace your core a little in the Dead bug.',
        'Re-check your squat after some practice to see how things change.',
      ],
    };
    expect(checkExplanation(squatOut, squat)).toMatchObject({ ok: true });

    const landing = sampleAssessment({
      type: 'jump_landing',
      tags: [{ id: 'stiff_landing', severity: 0.6 }, { id: 'slow_stabilization', severity: 0.4 }],
      metrics: [{ id: 'time_to_stabilize', value: 0.4512, unit: 's' }],
      routineExerciseIds: ['snap_down_soft_landing', 'drop_landing_stick'],
    });
    const landingOut = {
      summary: 'Your landings looked a little stiff, and you took a moment to settle afterwards. Both often improve with regular landing practice.',
      observations: [
        { tagId: 'stiff_landing', text: 'Bend your hips and knees as you land, sinking into a slight squat to soften the landing. Soft-landing drills can make this feel more natural.' },
        { tagId: 'slow_stabilization', text: 'You took 0.45 s to settle, or about 0.45 seconds. Single-leg balance practice helps you settle faster.' },
      ],
      nextSteps: ['Practise the Snap-down to soft landing and the Drop landing and stick.', 'Step off the box and land softly on both feet, then re-check after some practice.'],
    };
    expect(checkExplanation(landingOut, landing)).toMatchObject({ ok: true });

    const running = sampleAssessment({
      type: 'running',
      view: 'sagittal',
      tags: [{ id: 'overstride', severity: 0.5 }, { id: 'low_cadence', severity: 0.4 }],
      metrics: [{ id: 'cadence', value: 168, unit: 'spm' }],
      routineExerciseIds: ['quick_step_cadence_drill', 'a_march_posture'],
    });
    const runningOut = {
      summary: 'Your running showed some overstriding and a slightly low step rate of 168 spm. Slightly quicker, lighter steps are something many runners find comfortable to practise.',
      observations: [
        { tagId: 'overstride', text: 'Your foot landed a little ahead of your hips on each step. Landing closer to under your hips is often easier with quicker steps.' },
        { tagId: 'low_cadence', text: 'Your cadence was 168 spm. Cadence and posture drills can help you find a lighter rhythm.' },
      ],
      nextSteps: ['Try the Quick-step cadence drill and the A-march to practise a quicker step rate.', 'Start with the Marching warm-up, and re-check your running after some practice.'],
    };
    expect(checkExplanation(runningOut, running)).toMatchObject({ ok: true });

    for (const answer of [
      'Knee-in angle measures how far your knee moves inward as you bend. Yours peaked at 14°, which the Clamshell can help with.',
      'A good time to re-test is after a few weeks of regular practice with your routine.',
      'Keep your knees in line with your toes; this helps with daily activities like climbing stairs.',
      'Start with the Clamshell; it builds the hip muscles that guide your knee.',
    ]) {
      expect(checkAnswer({ answer, declined: false, declineReason: 'none' }, squat), answer).toMatchObject({ ok: true });
    }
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
