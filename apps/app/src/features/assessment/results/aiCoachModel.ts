/** Pure helpers for the AI coach panel (no JSX). */
import type { AssessmentRecord, AssessmentType } from '@moveguard/core';
import { QUALITY_LABEL_TEXT, classifySquatQuality } from '../../../services/ai/adaption';
import { AiError, type QualityModelResult } from '../../../services/ai/types';

/** Questions the user can ask in one conversation. */
export const MAX_QUESTIONS = 6;
export const MAX_QUESTION_CHARS = 300;

export function suggestedQuestions(type: AssessmentType, hasRoutine: boolean): string[] {
  const first =
    type === 'running'
      ? 'Why does overstriding matter?'
      : type === 'jump_landing'
        ? 'What makes a landing softer?'
        : 'Why does knee alignment matter?';
  return [first, hasRoutine ? 'Which exercise should I start with?' : 'What should I practise first?', 'How often should I re-test?'];
}

export function aiErrorMessage(err: unknown): string {
  if (err instanceof AiError) {
    switch (err.kind) {
      case 'rate_limited':
        return 'The coach is busy right now. Please try again in a minute.';
      case 'network':
        return 'The coach could not be reached. Check your connection and try again.';
      case 'unavailable':
        return 'The AI coach is not available right now.';
      case 'too_large':
        return 'That question is too long. Please shorten it.';
      default:
        return 'The coach could not answer right now. Please try again.';
    }
  }
  return 'The coach could not answer right now. Please try again.';
}

/**
 * Text for an experimental-model label, from the single label map in services/ai/adaption.ts. "uncertain" means the
 * model did not recognise the recording as a deep squat (the model returns no confidence), so it is never worded as
 * "not confident". Kept as an export: AiCoachPanel renders it.
 */
export function qualityLabelText(label: string): string {
  const text = QUALITY_LABEL_TEXT[label];
  return text ? `${text}.` : `Model result: ${label.replace(/_/g, ' ')}.`;
}

type QualityClassifier = (record: AssessmentRecord) => Promise<QualityModelResult | null> | QualityModelResult | null;

/**
 * The Adaption classifier. It comes from the same small module as the label map above, which the panel needs as soon
 * as it renders, so it is imported directly: a lazy import of that module could not split it into another chunk.
 * Async, and allowed to resolve to null, so callers do not depend on how the helper is loaded.
 */
export function loadQualityClassifier(): Promise<QualityClassifier | null> {
  return Promise.resolve(classifySquatQuality);
}
