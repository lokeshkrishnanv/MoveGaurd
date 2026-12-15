/**
 * AI services contract (owned by the app-ai agent; the Adaption helper by the adaption-train agent).
 * All provider keys live ONLY in Vercel serverless functions under apps/app/api/ (never in the client bundle).
 *  - Gemini: grounded movement-coach explanations and Q&A (POST /api/coach).
 *  - ElevenLabs: pre-generated voice-cue pack (static MP3s in /voice/) + runtime speech for coach text (POST /api/tts).
 *  - Adaption: MoveGuard's own movement-quality model, trained with Adaption AutoScientist (POST /api/quality-model).
 * Every feature degrades gracefully: when an endpoint is unreachable (local preview, offline, not configured),
 * the UI shows the on-device template explanation / device voice and an honest "not available here" note.
 */
import type { AssessmentRecord, AssessmentType, ErrorTagId, MetricId, MetricUnit, RiskCategory, Side } from '@moveguard/core';

export interface AiStatus {
  gemini: { available: boolean; model: string | null };
  elevenlabs: { available: boolean; voices: { id: string; label: string }[]; cuePack: boolean };
  adaption: { available: boolean; modelLabel: string | null };
  /** true when the status endpoint could not be reached (e.g. local preview without functions) */
  unreachable: boolean;
}

/** Minimal, non-identifying assessment summary sent to the coach (no names, no ids, no raw landmarks). */
export interface CoachAssessmentInput {
  type: AssessmentType;
  view: 'frontal' | 'sagittal';
  status: 'completed' | 'retake_required';
  risk: { status: string; score?: number; category?: RiskCategory; confidenceLevel: string; source: string };
  tags: { id: ErrorTagId; side?: Side; severity: number }[];
  metrics: { id: MetricId; side?: Side; value: number | null; unit: MetricUnit }[];
  painReported: boolean;
  /** library exercise ids in the user's current routine, so the coach can refer to them by name */
  routineExerciseIds: string[];
}

export interface CoachExplanation {
  summary: string;
  observations: { tagId: ErrorTagId; side?: Side; text: string }[];
  nextSteps: string[];
  /** model that produced the text, e.g. "gemini-3.5-flash-lite" */
  model: string;
  /** HMAC signature over the spoken text, required by /api/tts (prevents arbitrary text-to-speech abuse) */
  speechText: string;
  speechSig: string;
}

export interface CoachAnswer {
  answer: string;
  model: string;
  speechSig: string;
  /** true when the coach declined (out of scope, medical question, etc.) */
  declined: boolean;
}

export interface QualityModelResult {
  /** e.g. "likely_correct" | "likely_incorrect" | "uncertain" */
  label: string;
  modelLabel: string;
  /** plain-language caveat shown with the result */
  caveat: string;
}

export type AiErrorKind = 'unavailable' | 'rate_limited' | 'invalid_output' | 'network' | 'too_large';

export class AiError extends Error {
  constructor(public kind: AiErrorKind, message: string) {
    super(message);
    this.name = 'AiError';
  }
}

export interface AiService {
  getStatus(): Promise<AiStatus>;
  /** builds CoachAssessmentInput from the record (exported helper below) and asks Gemini for a grounded explanation */
  explain(record: AssessmentRecord, routineExerciseIds?: string[]): Promise<CoachExplanation>;
  ask(record: AssessmentRecord, question: string, history: { role: 'user' | 'coach'; text: string }[]): Promise<CoachAnswer>;
  /** ElevenLabs speech for coach text previously returned with its signature */
  speak(text: string, sig: string, voiceId?: string): Promise<Blob>;
}
