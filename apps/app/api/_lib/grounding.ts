/**
 * Server-side validation of model output (docs/ANALYSIS_SPEC.md §11). Output is rejected when it mentions a tag that
 * was not produced, a number that is not in the measurements (within rounding tolerance), an exercise outside the
 * library, banned diagnostic language, links, or breaks the length limits. The caller retries once, then falls back.
 */
import { EXERCISES } from './ai-data.generated.js';
import type { CoachAssessmentWire, SideWire } from './coach-input.js';
import { cleanText } from './coach-input.js';
import type { ErrorTagIdWire } from './catalog.js';

export const OUTPUT_LIMITS = {
  summaryChars: 600,
  observationChars: 280,
  observations: 6,
  nextStepChars: 240,
  nextSteps: 4,
  answerChars: 700,
} as const;

export type Problem =
  | 'schema'
  | 'length'
  | 'unknown_tag'
  | 'side_mismatch'
  | 'ungrounded_number'
  | 'banned_language'
  | 'foreign_exercise'
  | 'link';

export interface ExplanationOut {
  summary: string;
  observations: { tagId: ErrorTagIdWire; side?: SideWire; text: string }[];
  nextSteps: string[];
}

export interface AnswerOut {
  answer: string;
  declined: boolean;
  declineReason: 'none' | 'medical' | 'unrelated';
}

export type Checked<T> = { ok: true; value: T } | { ok: false; problems: Problem[] };

// ── Numbers ────────────────────────────────────────────────────────────────

/** Numbers the model may write: measured values (and ratios as percentages) and the screening score scale. */
export function allowedNumbers(a: CoachAssessmentWire): number[] {
  const out: number[] = [];
  for (const m of a.metrics) {
    if (m.value === null) continue;
    out.push(Math.abs(m.value));
    if (m.unit === 'ratio') out.push(Math.abs(m.value * 100));
  }
  if (a.risk.status === 'scored' && typeof a.risk.score === 'number') out.push(a.risk.score, 0, 100);
  return out;
}

/** Returns the digit strings in `text` that do not match an allowed number at the precision written. */
export function findUngroundedNumbers(text: string, allowed: readonly number[]): string[] {
  const bad: string[] = [];
  for (const match of text.matchAll(/\d+(?:\.\d+)?/g)) {
    const s = match[0];
    const n = Number(s);
    const decimals = s.includes('.') ? s.split('.')[1].length : 0;
    const tolerance = 0.5 * 10 ** -decimals + 1e-9;
    if (!allowed.some((v) => Math.abs(n - v) <= tolerance)) bad.push(s);
  }
  return bad;
}

// ── Language ───────────────────────────────────────────────────────────────

/** ANALYSIS_SPEC §11 list plus a few clinical terms that would read as a diagnosis or a prediction. */
const BANNED: readonly RegExp[] = [
  /\bdiagnos\w*/i,
  /\binjur\w*\s+risk\s+of\s+\d/i,
  /\btears?\b/i,
  /\btorn\b/i,
  /\bruptur\w*/i,
  /\bdiseases?\b/i,
  /\bguarantee\w*/i,
  /\bcur(e|es|ed|ing)\b/i,
  /\btreat\w*/i,
  /\bsprain\w*/i,
  /\bfractur\w*/i,
  /\bsyndrome\w*/i,
  /\btend[io]n(itis|osis|opathy)\b/i,
  /\btendinopathy\b/i,
  /\barthritis\b/i,
  /\b(acl|mcl|pcl)\b/i,
  /\bmenisc\w*/i,
  /\bprobabilit\w*/i,
  /\blikelihood of (an? )?injur\w*/i,
  /\bchance of (an? )?injur\w*/i,
  /\d\s*%\s*(chance|risk)/i,
  /\bprescri\w*/i,
  /\bmedication\w*/i,
];

export function findBannedLanguage(text: string): string[] {
  return BANNED.filter((re) => re.test(text)).map((re) => re.source);
}

// ── Exercises ──────────────────────────────────────────────────────────────

const LIBRARY_NAMES = EXERCISES.map((e) => e.name.toLowerCase()).sort((a, b) => b.length - a.length);

/** Common exercises that are NOT in the MoveGuard library (checked after library names are removed). */
const FOREIGN_EXERCISES: readonly RegExp[] = [
  /\blunges?\b/i,
  /\bdead ?lifts?\b/i,
  /\bburpees?\b/i,
  /\bpush[- ]?ups?\b/i,
  /\bpress[- ]?ups?\b/i,
  /\bsit[- ]?ups?\b/i,
  /\bcrunch(es)?\b/i,
  /\bplanks?\b/i,
  /\bbox jumps?\b/i,
  /\b(jump|pistol|goblet|sumo|wall|front|back|overhead|hack) squats?\b/i,
  /\bsquat jumps?\b/i,
  /\btuck jumps?\b/i,
  /\bbulgarian\b/i,
  /\bnordic\b/i,
  /\bcopenhagen\b/i,
  /\bleg (press|extensions?|curls?)\b/i,
  /\bhamstring curls?\b/i,
  /\bstep[- ]?ups?\b/i,
  /\bwall sits?\b/i,
  /\bhip thrusts?\b/i,
  /\bbird[- ]?dogs?\b/i,
  /\bmountain climbers?\b/i,
  /\bjumping jacks?\b/i,
  /\bhigh knees\b/i,
  /\bmonster walks?\b/i,
  /\bfoam roll\w*/i,
  /\b(kettlebell|barbell|dumbbell)s?\b/i,
  /\b(yoga|pilates)\b/i,
  /\b(hamstring|quad|quadriceps|calf|piriformis|pigeon|it band) stretch(es)?\b/i,
  /\bsupermans?\b/i,
  /\bbox jump\w*/i,
  /\bskater\w*/i,
  /\ba-skips?\b/i,
];

export function findForeignExercises(text: string): string[] {
  let rest = text.toLowerCase();
  for (const name of LIBRARY_NAMES) rest = rest.split(name).join(' ');
  return FOREIGN_EXERCISES.filter((re) => re.test(rest)).map((re) => re.source);
}

// ── Text checks ────────────────────────────────────────────────────────────

/** Strips simple markdown the model may add and normalises whitespace. */
export function tidy(s: string): string {
  return cleanText(s.replace(/\*\*|__|`+/g, '').replace(/^\s*(#+|[-*•]|\d+[.)])\s+/, ''));
}

function textProblems(text: string, allowed: readonly number[]): Problem[] {
  const problems: Problem[] = [];
  if (/https?:\/\/|www\.|\.(com|org|net|io)\b/i.test(text)) problems.push('link');
  if (findUngroundedNumbers(text, allowed).length > 0) problems.push('ungrounded_number');
  if (findBannedLanguage(text).length > 0) problems.push('banned_language');
  if (findForeignExercises(text).length > 0) problems.push('foreign_exercise');
  return problems;
}

const unique = (ps: Problem[]): Problem[] => [...new Set(ps)];
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

// ── Explanation ────────────────────────────────────────────────────────────

export function checkExplanation(raw: unknown, a: CoachAssessmentWire): Checked<ExplanationOut> {
  if (!isObj(raw) || typeof raw.summary !== 'string' || !Array.isArray(raw.observations) || !Array.isArray(raw.nextSteps)) {
    return { ok: false, problems: ['schema'] };
  }
  const problems: Problem[] = [];
  const allowed = allowedNumbers(a);

  const summary = tidy(raw.summary);
  if (summary.length < 1 || summary.length > OUTPUT_LIMITS.summaryChars) problems.push('length');
  problems.push(...textProblems(summary, allowed));

  if (raw.observations.length > OUTPUT_LIMITS.observations) problems.push('length');
  const observations: ExplanationOut['observations'] = [];
  for (const o of raw.observations.slice(0, OUTPUT_LIMITS.observations)) {
    if (!isObj(o) || typeof o.tagId !== 'string' || typeof o.text !== 'string') {
      problems.push('schema');
      continue;
    }
    const produced = a.tags.filter((t) => t.id === o.tagId);
    if (produced.length === 0) {
      problems.push('unknown_tag');
      continue;
    }
    let side: SideWire | undefined;
    if (o.side === 'left' || o.side === 'right') {
      const sided = produced.filter((t) => t.side);
      if (sided.length > 0 && !sided.some((t) => t.side === o.side)) problems.push('side_mismatch');
      // A side on a side-less tag is dropped rather than shown.
      side = sided.length > 0 ? o.side : undefined;
    } else if (o.side !== undefined && o.side !== null && o.side !== '') {
      problems.push('schema');
    }
    const text = tidy(o.text);
    if (text.length < 1 || text.length > OUTPUT_LIMITS.observationChars) problems.push('length');
    problems.push(...textProblems(text, allowed));
    const tagId = produced[0].id;
    if (!observations.some((x) => x.tagId === tagId && x.side === side)) observations.push({ tagId, ...(side ? { side } : {}), text });
  }

  if (raw.nextSteps.length < 1 || raw.nextSteps.length > OUTPUT_LIMITS.nextSteps) problems.push('length');
  const nextSteps: string[] = [];
  for (const s of raw.nextSteps.slice(0, OUTPUT_LIMITS.nextSteps)) {
    if (typeof s !== 'string') {
      problems.push('schema');
      continue;
    }
    const text = tidy(s);
    if (text.length < 1 || text.length > OUTPUT_LIMITS.nextStepChars) problems.push('length');
    problems.push(...textProblems(text, allowed));
    nextSteps.push(text);
  }

  if (problems.length > 0) return { ok: false, problems: unique(problems) };
  return { ok: true, value: { summary, observations, nextSteps: applyPainRule(nextSteps, a.painReported) } };
}

export const PAIN_STEP =
  'Because you reported pain, please see a qualified healthcare professional, such as a physiotherapist or doctor, before continuing with these exercises.';

const PROFESSIONAL_RE = /\b(qualified|healthcare|health care|physiotherap\w*|physical therap\w*|doctor|clinician|medical professional)\b/i;

/** ANALYSIS_SPEC §11: when pain was reported, next steps always lead with seeing a qualified professional. */
export function applyPainRule(steps: string[], painReported: boolean): string[] {
  if (!painReported) return steps;
  const rest = steps.filter((s) => !PROFESSIONAL_RE.test(s));
  return [PAIN_STEP, ...rest].slice(0, OUTPUT_LIMITS.nextSteps);
}

// ── Answer (ask mode) ──────────────────────────────────────────────────────

export function checkAnswer(raw: unknown, a: CoachAssessmentWire): Checked<AnswerOut> {
  if (!isObj(raw) || typeof raw.answer !== 'string' || typeof raw.declined !== 'boolean') return { ok: false, problems: ['schema'] };
  const reason = raw.declineReason === 'medical' || raw.declineReason === 'unrelated' ? raw.declineReason : 'none';
  if (raw.declined) return { ok: true, value: { answer: '', declined: true, declineReason: reason === 'none' ? 'unrelated' : reason } };
  const answer = tidy(raw.answer);
  const problems: Problem[] = [];
  if (answer.length < 1 || answer.length > OUTPUT_LIMITS.answerChars) problems.push('length');
  problems.push(...textProblems(answer, allowedNumbers(a)));
  if (problems.length > 0) return { ok: false, problems: unique(problems) };
  return { ok: true, value: { answer, declined: false, declineReason: 'none' } };
}

// ── Question pre-screen (ask mode) ─────────────────────────────────────────

const MEDICAL_QUESTION =
  /\b(diagnos\w*|injur\w*|pain\w*|hurts?|hurting|aches?|aching|sore(ness)?|swell\w*|swollen|sprain\w*|tears?|torn|ruptur\w*|fractur\w*|broken|surger\w*|surgeon|mri|x-?rays?|doctors?|physicians?|medication\w*|medicines?|painkillers?|ibuprofen|paracetamol|acetaminophen|acl|mcl|pcl|menisc\w*|tendin\w*|tendon\w*|arthritis|diseases?|symptoms?|treat\w*|cure|prescri\w*|pregnan\w*)\b/i;

/** Questions about pain, injuries, diagnosis or treatment are declined without calling the model. */
export function isMedicalQuestion(question: string): boolean {
  return MEDICAL_QUESTION.test(question);
}

export const DECLINE_MEDICAL =
  "I can't give medical advice, diagnose problems or predict injuries. MoveGuard is a movement screening and practice tool, not a medical assessment. If you have pain or a concern about an injury, please stop and see a qualified healthcare professional, such as a physiotherapist or doctor.";

export const DECLINE_UNRELATED =
  'I can only help with questions about this movement assessment and the MoveGuard exercises. Try asking what one of your results means, or which exercise to start with.';
