/**
 * Strict validation of POST /api/coach bodies. The validated object is rebuilt from known fields only, so unknown
 * keys never reach the model. Error messages name the field, never echo the value.
 */
import {
  ASSESSMENT_TYPES,
  CAMERA_VIEWS,
  CONFIDENCE_LEVELS,
  ERROR_TAG_IDS,
  METRIC_IDS,
  METRIC_UNITS,
  RECORD_STATUSES,
  RISK_CATEGORIES,
  RISK_SOURCES,
  RISK_STATUSES,
  SIDES,
  UNIT_BOUNDS,
  includesValue,
  type AssessmentTypeWire,
  type ErrorTagIdWire,
  type MetricIdWire,
  type MetricUnitWire,
} from './catalog.js';
import { EXERCISES } from './ai-data.generated.js';

export const COACH_LIMITS = {
  bodyBytes: 20 * 1024,
  questionChars: 400,
  historyTurns: 6,
  historyTextChars: 900,
  sigChars: 200,
  tags: 12,
  metrics: 60,
  routineExercises: 30,
} as const;

export type SideWire = (typeof SIDES)[number];

export interface CoachAssessmentWire {
  type: AssessmentTypeWire;
  view: (typeof CAMERA_VIEWS)[number];
  status: (typeof RECORD_STATUSES)[number];
  risk: {
    status: (typeof RISK_STATUSES)[number];
    score?: number;
    category?: (typeof RISK_CATEGORIES)[number];
    confidenceLevel: (typeof CONFIDENCE_LEVELS)[number];
    source: (typeof RISK_SOURCES)[number];
  };
  tags: { id: ErrorTagIdWire; side?: SideWire; severity: number }[];
  metrics: { id: MetricIdWire; side?: SideWire; value: number | null; unit: MetricUnitWire }[];
  painReported: boolean;
  routineExerciseIds: string[];
}

export interface ChatTurn {
  role: 'user' | 'coach';
  text: string;
  /** coach turns: the coachSig /api/coach returned with this answer (checked by trustedHistory in history.ts) */
  sig?: string;
}

export type CoachRequest =
  | { mode: 'explain'; assessment: CoachAssessmentWire }
  | { mode: 'ask'; assessment: CoachAssessmentWire; question: string; history: ChatTurn[] };

export type Parsed<T> = { ok: true; value: T } | { ok: false; message: string };

const LIBRARY_IDS = new Set(EXERCISES.map((e) => e.id));

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const fail = (message: string): { ok: false; message: string } => ({ ok: false, message });

/**
 * Turns control characters and line separators into spaces, removes invisible format characters (soft hyphens,
 * zero-width characters, word joiners, direction marks and other default-ignorable code points, which could hide a
 * word from the keyword checks) and collapses whitespace.
 */
export function cleanText(s: string): string {
  return (
    s
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')
      .replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, '')
      .replace(/\s+/g, ' ')
      .trim()
  );
}

function parseAssessment(a: unknown): Parsed<CoachAssessmentWire> {
  if (!isObj(a)) return fail('assessment is required.');
  if (!includesValue(ASSESSMENT_TYPES, a.type)) return fail('assessment.type is not a supported assessment.');
  if (!includesValue(CAMERA_VIEWS, a.view)) return fail('assessment.view must be frontal or sagittal.');
  if (!includesValue(RECORD_STATUSES, a.status)) return fail('assessment.status is invalid.');
  if (typeof a.painReported !== 'boolean') return fail('assessment.painReported must be true or false.');

  const r = a.risk;
  if (!isObj(r)) return fail('assessment.risk is required.');
  if (!includesValue(RISK_STATUSES, r.status)) return fail('assessment.risk.status is invalid.');
  if (!includesValue(CONFIDENCE_LEVELS, r.confidenceLevel)) return fail('assessment.risk.confidenceLevel is invalid.');
  if (!includesValue(RISK_SOURCES, r.source)) return fail('assessment.risk.source is invalid.');
  const risk: CoachAssessmentWire['risk'] = { status: r.status, confidenceLevel: r.confidenceLevel, source: r.source };
  if (r.score !== undefined && r.score !== null) {
    if (typeof r.score !== 'number' || !Number.isFinite(r.score) || r.score < 0 || r.score > 100) {
      return fail('assessment.risk.score must be between 0 and 100.');
    }
    risk.score = Math.round(r.score);
  }
  if (r.category !== undefined && r.category !== null) {
    if (!includesValue(RISK_CATEGORIES, r.category)) return fail('assessment.risk.category is invalid.');
    risk.category = r.category;
  }

  if (!Array.isArray(a.tags) || a.tags.length > COACH_LIMITS.tags) return fail(`assessment.tags must be a list of at most ${COACH_LIMITS.tags}.`);
  const tags: CoachAssessmentWire['tags'] = [];
  for (const [i, t] of a.tags.entries()) {
    if (!isObj(t) || !includesValue(ERROR_TAG_IDS, t.id)) return fail(`assessment.tags[${i}].id is not a known movement pattern.`);
    if (t.side !== undefined && t.side !== null && !includesValue(SIDES, t.side)) return fail(`assessment.tags[${i}].side is invalid.`);
    if (typeof t.severity !== 'number' || !Number.isFinite(t.severity) || t.severity < 0 || t.severity > 1) {
      return fail(`assessment.tags[${i}].severity must be between 0 and 1.`);
    }
    tags.push({ id: t.id, ...(t.side ? { side: t.side as SideWire } : {}), severity: t.severity });
  }

  if (!Array.isArray(a.metrics) || a.metrics.length > COACH_LIMITS.metrics) {
    return fail(`assessment.metrics must be a list of at most ${COACH_LIMITS.metrics}.`);
  }
  const metrics: CoachAssessmentWire['metrics'] = [];
  for (const [i, m] of a.metrics.entries()) {
    if (!isObj(m) || !includesValue(METRIC_IDS, m.id)) return fail(`assessment.metrics[${i}].id is not a known measurement.`);
    if (!includesValue(METRIC_UNITS, m.unit)) return fail(`assessment.metrics[${i}].unit is invalid.`);
    if (m.side !== undefined && m.side !== null && !includesValue(SIDES, m.side)) return fail(`assessment.metrics[${i}].side is invalid.`);
    let value: number | null = null;
    if (m.value !== null && m.value !== undefined) {
      const [lo, hi] = UNIT_BOUNDS[m.unit];
      if (typeof m.value !== 'number' || !Number.isFinite(m.value) || m.value < lo || m.value > hi) {
        return fail(`assessment.metrics[${i}].value is out of range.`);
      }
      value = m.value;
    }
    metrics.push({ id: m.id, ...(m.side ? { side: m.side as SideWire } : {}), value, unit: m.unit });
  }

  const ids = a.routineExerciseIds ?? [];
  if (!Array.isArray(ids) || ids.length > COACH_LIMITS.routineExercises) {
    return fail(`assessment.routineExerciseIds must be a list of at most ${COACH_LIMITS.routineExercises}.`);
  }
  const routineExerciseIds: string[] = [];
  for (const [i, id] of ids.entries()) {
    if (typeof id !== 'string' || !/^[a-z0-9_]{1,64}$/.test(id)) return fail(`assessment.routineExerciseIds[${i}] is invalid.`);
    // Unknown (e.g. newer) ids are ignored: the coach may only name exercises from its embedded library.
    if (LIBRARY_IDS.has(id) && !routineExerciseIds.includes(id)) routineExerciseIds.push(id);
  }

  return {
    ok: true,
    value: { type: a.type, view: a.view, status: a.status, risk, tags, metrics, painReported: a.painReported, routineExerciseIds },
  };
}

export function parseCoachRequest(body: unknown): Parsed<CoachRequest> {
  if (!isObj(body)) return fail('Request body must be a JSON object.');
  if (body.mode !== 'explain' && body.mode !== 'ask') return fail('mode must be "explain" or "ask".');
  const assessment = parseAssessment(body.assessment);
  if (!assessment.ok) return assessment;
  if (body.mode === 'explain') return { ok: true, value: { mode: 'explain', assessment: assessment.value } };

  if (typeof body.question !== 'string') return fail('question is required.');
  const question = cleanText(body.question);
  if (question.length === 0) return fail('question is required.');
  if (question.length > COACH_LIMITS.questionChars) return fail(`question must be at most ${COACH_LIMITS.questionChars} characters.`);

  const rawHistory = body.history ?? [];
  if (!Array.isArray(rawHistory) || rawHistory.length > COACH_LIMITS.historyTurns) {
    return fail(`history must be a list of at most ${COACH_LIMITS.historyTurns} turns.`);
  }
  const history: ChatTurn[] = [];
  for (const [i, t] of rawHistory.entries()) {
    if (!isObj(t) || (t.role !== 'user' && t.role !== 'coach') || typeof t.text !== 'string') return fail(`history[${i}] is invalid.`);
    const text = cleanText(t.text);
    if (text.length === 0 || text.length > COACH_LIMITS.historyTextChars) return fail(`history[${i}].text has an invalid length.`);
    if (t.sig !== undefined && t.sig !== null && (typeof t.sig !== 'string' || t.sig.length > COACH_LIMITS.sigChars)) {
      return fail(`history[${i}].sig is invalid.`);
    }
    history.push(t.role === 'coach' && typeof t.sig === 'string' ? { role: 'coach', text, sig: t.sig } : { role: t.role, text });
  }
  return { ok: true, value: { mode: 'ask', assessment: assessment.value, question, history } };
}
