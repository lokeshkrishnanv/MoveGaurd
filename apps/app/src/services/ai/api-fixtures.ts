/** Shared test fixtures for the AI function tests (not imported by app code). */
import type { CoachAssessmentWire } from '../../../api/_lib/coach-input';

export function sampleAssessment(overrides: Partial<CoachAssessmentWire> = {}): CoachAssessmentWire {
  return {
    type: 'squat',
    view: 'frontal',
    status: 'completed',
    risk: { status: 'scored', score: 42, category: 'moderate', confidenceLevel: 'medium', source: 'heuristic-dev' },
    tags: [
      { id: 'knee_valgus', side: 'left', severity: 0.6 },
      { id: 'trunk_lean', severity: 0.3 },
    ],
    metrics: [
      { id: 'knee_in_angle_peak', side: 'left', value: 14.27, unit: 'deg' },
      { id: 'knee_ankle_separation_ratio', value: 0.82, unit: 'ratio' },
      { id: 'time_to_stabilize', value: 0.4512, unit: 's' },
    ],
    painReported: false,
    routineExerciseIds: ['clamshell', 'glute_bridge'],
    ...overrides,
  };
}

export function groundedExplanation(): { summary: string; observations: { tagId: string; side?: string; text: string }[]; nextSteps: string[] } {
  return {
    summary: 'Your squat screening found two patterns to work on, and both often improve with regular practice.',
    observations: [
      {
        tagId: 'knee_valgus',
        side: 'left',
        text: 'Your left knee moved inward as you bent down (peak 14°). Keeping it in line with your toes spreads the effort more evenly.',
      },
      { tagId: 'trunk_lean', text: 'Your upper body leaned a little. A steadier trunk helps you control the movement.' },
    ],
    nextSteps: ['Start with the Clamshell to build hip strength.', 'Add the Glute bridge, then re-check your squat after some practice.'],
  };
}

export function geminiResponse(payload: unknown, finishReason = 'STOP'): Response {
  return new Response(
    JSON.stringify({
      candidates: [{ finishReason, content: { role: 'model', parts: [{ text: JSON.stringify(payload) }] } }],
      modelVersion: 'gemini-3.5-flash-lite',
    }),
    { status: 200, headers: { 'content-type': 'application/json' } },
  );
}
