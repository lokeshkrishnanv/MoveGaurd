import { describe, expect, it } from 'vitest';
import { SAFE_MESSAGES } from '../../services/api/errors';
import { ApiError, OfflineError } from '../../services/data/types';
import {
  accessEnded,
  accessProblemText,
  baselineItems,
  clinicianErrorText,
  draftFromReview,
  emptyReviewDraft,
  hasReviewErrors,
  isScoredAssessment,
  measurementGroups,
  overrideOptions,
  painAnswer,
  patternItems,
  retakeReasons,
  reviewInput,
  reviewOutcomeText,
  trackingFacts,
  validateReview,
} from './clinicianAssessmentModel';
import { review, sharedAssessment } from './testFixtures';

describe('a shared assessment in words', () => {
  it('lists every measurement with its side, flags what stood out and says why one is missing', () => {
    const rows = measurementGroups(sharedAssessment()).flatMap((g) => g.rows);
    const knee = rows.filter((r) => r.key.startsWith('knee_in_angle_peak'));
    expect(knee.map((r) => [r.side, r.value, r.flagged])).toEqual([
      ['Left', '14°', true],
      ['Right', '6°', false],
    ]);
    const missing = rows.find((r) => r.key === 'trunk_lateral_lean_peak-both')!;
    expect(missing).toMatchObject({ value: 'Not measured', note: 'Not measured: the body was not tracked clearly enough', flagged: false });
    // Third person throughout: nothing addressed to the athlete.
    expect(JSON.stringify(measurementGroups(sharedAssessment()))).not.toMatch(/\byour\b/i);
  });

  it('describes patterns with their side, severity and measurements', () => {
    expect(patternItems(sharedAssessment())).toEqual([
      {
        key: 'knee_valgus-left-0',
        label: 'Knee moving inward',
        sideText: 'Left side',
        severity: expect.stringMatching(/^(Mild|Clear|Strong)$/),
        measurements: [{ label: 'Knee-in angle (peak), left', value: '14°' }],
      },
    ]);
    const base = sharedAssessment();
    const retake = sharedAssessment({ status: 'retake_required', risk: { ...base.risk, status: 'retake_required', retakeReasons: ['view_mismatch'] } });
    expect(patternItems(retake)).toEqual([]);
  });

  it('states what tracking confidence rests on, without addressing the athlete', () => {
    expect(trackingFacts(sharedAssessment())).toEqual([
      'Whole body tracked in 96% of the recording.',
      '5 of 5 requested repetitions were complete enough to measure.',
    ]);
    const shaky = sharedAssessment();
    shaky.features.tracking = { ...shaky.features.tracking, longestGapMs: 900, viewScore: 0, jitter: 0.03, validReps: 2 };
    expect(trackingFacts(shaky)).toEqual([
      'Whole body tracked in 96% of the recording.',
      '2 of 5 requested repetitions were complete enough to measure.',
      'Tracking dropped out for up to 0.9 s at a time.',
      'The camera angle did not match the front view this assessment needs.',
      'The tracked points were unsteady.',
    ]);
  });

  it('explains a retake and treats only a scored result as reviewable', () => {
    expect(isScoredAssessment(sharedAssessment())).toBe(true);
    expect(retakeReasons(sharedAssessment())).toEqual([]);
    const retake = sharedAssessment({
      status: 'retake_required',
      risk: {
        status: 'retake_required',
        confidence: 0.3,
        confidenceLevel: 'low',
        tags: [],
        source: 'heuristic-dev',
        limitations: [],
        retakeReasons: ['low_confidence', 'no_valid_reps'],
      },
    });
    expect(isScoredAssessment(retake)).toBe(false);
    expect(retakeReasons(retake)).toEqual(['Tracking confidence was too low for a reliable result.', 'No complete repetitions were detected.']);
  });

  it('shows the baseline comparison only when the API sent one', () => {
    expect(baselineItems(sharedAssessment())).toEqual([]);
    const compared = sharedAssessment({
      baselineComparison: {
        baselineAssessmentId: 'a0',
        baselineDate: '2026-11-18T09:30:00.000Z',
        items: [{ metricId: 'knee_in_angle_peak', side: 'left', unit: 'deg', baseline: 18, current: 14.2, delta: -3.8, direction: 'improved' }],
        scoreDelta: -6,
      },
    });
    const [item] = baselineItems(compared);
    expect(item).toMatchObject({ id: 'knee_in_angle_peak-left', side: 'left', baseline: 18, current: 14.2, direction: 'improved' });
    expect(item!.formatValue!(14.2)).toBe('14°');
  });

  it('gives the pain answer only when the athlete shared it', () => {
    expect(painAnswer(sharedAssessment())).toEqual({ shared: false, text: 'The athlete did not share their answer about pain with this link.' });
    expect(painAnswer(sharedAssessment({ painReported: true }))).toMatchObject({ shared: true, text: expect.stringMatching(/^Yes\. /) });
    expect(painAnswer(sharedAssessment({ painReported: false }))).toMatchObject({ shared: true, text: expect.stringMatching(/^No\. /) });
  });
});

describe('reviewing a result', () => {
  it('needs a decision, a category for an override and a reason of at most 1000 characters', () => {
    expect(validateReview(emptyReviewDraft(), 'moderate')).toEqual({
      decision: 'Choose whether you agree with the result or change its category.',
      rationale: 'Write a short reason. The athlete sees it with the review.',
    });
    expect(validateReview({ decision: 'override', overrideCategory: null, rationale: 'Fine.' }, 'moderate')).toEqual({
      overrideCategory: 'Choose the category you would give this result.',
    });
    expect(validateReview({ decision: 'override', overrideCategory: 'moderate', rationale: 'Fine.' }, 'moderate').overrideCategory).toBeDefined();
    expect(validateReview({ decision: 'agree', overrideCategory: null, rationale: 'x'.repeat(1001) }, 'moderate')).toEqual({
      rationale: 'Use at most 1000 characters.',
    });
    // Counted like the API: an emoji is one character.
    expect(hasReviewErrors(validateReview({ decision: 'agree', overrideCategory: null, rationale: `${'x'.repeat(999)}😀` }, 'moderate'))).toBe(false);
  });

  it('offers only categories other than the current one', () => {
    expect(overrideOptions('moderate')).toEqual(['low', 'elevated']);
    expect(overrideOptions(undefined)).toEqual(['low', 'moderate', 'elevated']);
  });

  it('sends the category only for an override, with the reason trimmed', () => {
    expect(reviewInput({ decision: 'agree', overrideCategory: 'low', rationale: '  Looks fine.  ' })).toEqual({ decision: 'agree', rationale: 'Looks fine.' });
    expect(reviewInput({ decision: 'override', overrideCategory: 'low', rationale: 'Controlled.' })).toEqual({
      decision: 'override',
      overrideCategory: 'low',
      rationale: 'Controlled.',
    });
  });

  it('describes a saved review and restores it for changing', () => {
    expect(reviewOutcomeText(review())).toBe('You agreed with this result.');
    expect(reviewOutcomeText(review({ decision: 'override', overrideCategory: 'low' }))).toBe('You changed the category to Low.');
    expect(draftFromReview(review({ decision: 'override', overrideCategory: 'elevated' }))).toEqual({
      decision: 'override',
      overrideCategory: 'elevated',
      rationale: 'Knee control looked fine on the replay.',
    });
  });
});

describe('errors in plain words', () => {
  it('says what happened and that nothing was saved', () => {
    const what = 'The review was not saved.';
    expect(clinicianErrorText(new ApiError(410, 'gone', 'x'), what)).toBe(
      'The athlete revoked this link, or it expired, so you no longer have access. The review was not saved.',
    );
    expect(clinicianErrorText(new OfflineError(), what)).toBe('MoveGuard could not be reached. The review was not saved. Check your connection and try again.');
    expect(clinicianErrorText(new OfflineError(SAFE_MESSAGES.timeout), what)).toMatch(/^MoveGuard did not answer in time\./);
    expect(
      clinicianErrorText(new ApiError(422, 'validation_error', 'x', undefined, undefined, [{ path: 'rationale', issue: 'Must be plain text.' }]), what),
    ).toBe('The review was not saved. The server said: Must be plain text.');
    expect(clinicianErrorText(new Error('internal stack'), what)).toBe('The review was not saved. Something went wrong. Please try again.');
  });

  it('explains why a shared record cannot be opened, and when retrying cannot help', () => {
    expect(accessProblemText(new ApiError(410, 'gone', 'x'), 'fallback')).toMatch(/revoked this link, or it expired/);
    expect(accessProblemText(new ApiError(403, 'forbidden', 'x'), 'fallback')).toBe('This shared passport is not available to your account.');
    expect(accessProblemText(new Error('raw'), 'It could not be loaded.')).toBe('It could not be loaded.');
    expect(accessEnded(new ApiError(410, 'gone', 'x'))).toBe(true);
    expect(accessEnded(new OfflineError())).toBe(false);
  });
});
