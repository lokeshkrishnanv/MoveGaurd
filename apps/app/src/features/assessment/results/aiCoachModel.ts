/** Pure helpers for the AI coach panel (no JSX). */
import type { AssessmentRecord, AssessmentType } from '@moveguard/core';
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

const QUALITY_LABELS: Readonly<Record<string, string>> = {
  likely_correct: 'Your squat form looks consistent with the examples of good form the model learned from.',
  likely_incorrect: 'Your squat form looks closer to the examples the model learned as needing work.',
  uncertain: 'The model was not confident either way for this recording.',
};

export function qualityLabelText(label: string): string {
  return QUALITY_LABELS[label] ?? `Model result: ${label.replace(/_/g, ' ')}.`;
}

type QualityClassifier = (record: AssessmentRecord) => Promise<QualityModelResult | null> | QualityModelResult | null;

/** The Adaption helper may not exist yet in this build; a glob import resolves to nothing instead of failing. */
const adaptionModules = import.meta.glob<{ classifySquatQuality?: QualityClassifier }>('../../../services/ai/adaption.ts');

export async function loadQualityClassifier(): Promise<QualityClassifier | null> {
  const loader = Object.values(adaptionModules)[0];
  if (!loader) return null;
  try {
    const mod = await loader();
    return typeof mod.classifySquatQuality === 'function' ? mod.classifySquatQuality : null;
  } catch {
    return null;
  }
}
