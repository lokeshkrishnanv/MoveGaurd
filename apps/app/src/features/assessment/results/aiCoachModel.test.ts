import { describe, expect, it } from 'vitest';
import { AiError } from '../../../services/ai/types';
import { MAX_QUESTIONS, aiErrorMessage, loadQualityClassifier, qualityLabelText, suggestedQuestions } from './aiCoachModel';

describe('AI coach helpers', () => {
  it('suggests questions that fit the assessment and whether a routine exists', () => {
    expect(suggestedQuestions('squat', true)).toContain('Why does knee alignment matter?');
    expect(suggestedQuestions('squat', true)).toContain('Which exercise should I start with?');
    expect(suggestedQuestions('running', false)[0]).toMatch(/overstriding/);
    expect(suggestedQuestions('jump_landing', false)).not.toContain('Which exercise should I start with?');
    expect(MAX_QUESTIONS).toBeLessThanOrEqual(6);
  });

  it('turns AI errors into short, non-alarming messages without leaking details', () => {
    expect(aiErrorMessage(new AiError('rate_limited', 'HTTP 429 from upstream'))).toMatch(/busy/);
    expect(aiErrorMessage(new AiError('network', 'fetch failed'))).toMatch(/could not be reached/);
    const generic = aiErrorMessage(new Error('stack trace with secrets'));
    expect(generic).not.toMatch(/secret|stack/);
  });

  it('describes model labels in plain words, including unknown ones', () => {
    // "uncertain" means the input was not recognised as a deep squat; the model gives no confidence
    expect(qualityLabelText('uncertain')).toBe('Not recognised as a deep squat, so no form label is given.');
    expect(qualityLabelText('uncertain')).not.toMatch(/confident/);
    expect(qualityLabelText('likely_correct')).toBe('Resembles the correctly performed deep squats the model learned from.');
    expect(qualityLabelText('needs_more_depth')).toBe('Model result: needs more depth.');
  });

  it('finds the Adaption classifier when the helper exists', async () => {
    const classify = await loadQualityClassifier();
    expect(typeof classify).toBe('function');
  });
});
