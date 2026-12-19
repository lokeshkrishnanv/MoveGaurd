/**
 * Runtime validation of important API responses (zod 4). Objects whose shape we only partly check are "loose",
 * so fields we do not validate are kept, never silently dropped. A mismatch fails closed (`invalid_response`).
 */
import { z, type ZodType } from 'zod';
import type {
  AdherenceSummary,
  AssessmentRecord,
  AssessmentSummary,
  Baseline,
  Capabilities,
  ClinicianAssessment,
  ClinicianAthlete,
  ClinicianNote,
  ClinicianReview,
  Exercise,
  MeResponse,
  PassportGrant,
  PassportReport,
  RoutineLog,
  RoutinePlan,
  UserProfile,
} from '@moveguard/core';
import { SHARE_TOKEN_PATTERN } from '../data/passportContract';
import type { CreatedPassportGrant, Page } from '../data/types';

/** The schema checks the important fields; the declared type describes the full contract. */
const as = <T>(schema: ZodType): ZodType<T> => schema as unknown as ZodType<T>;

const assessmentType = z.enum(['jump_landing', 'squat', 'single_leg_squat', 'running']);
const cameraView = z.enum(['frontal', 'sagittal']);
const confidenceLevel = z.enum(['high', 'medium', 'low']);
const riskCategory = z.enum(['low', 'moderate', 'elevated']);
const riskSource = z.enum(['model', 'heuristic-dev']);
const isoString = z.string().min(10).max(40);
// zod 4 numbers reject NaN and Infinity.
const finite = z.number();

export const capabilitiesSchema: ZodType<Capabilities> = z.object({
  auth: z.object({ configured: z.boolean() }),
  riskModel: z.object({ available: z.boolean(), version: z.string().nullable() }),
  explanations: z.object({ provider: z.enum(['gemini', 'template']) }),
  tts: z.object({
    provider: z.enum(['elevenlabs']).nullable(),
    voices: z.array(z.object({ id: z.string(), label: z.string() })),
  }),
  limits: z.object({ maxAssessmentBytes: finite }),
});

export const profileSchema = as<UserProfile>(
  z.looseObject({
    displayName: z.string().min(1).max(60),
    activityContexts: z.array(z.string()).max(5),
    experienceLevel: z.enum(['new', 'regular', 'competitive']),
    units: z.enum(['metric', 'imperial']),
    reassessmentIntervalDays: finite,
    consents: z.looseObject({ termsVersion: z.string(), privacyVersion: z.string(), acceptedAt: isoString }),
    onboardingCompletedAt: isoString.optional(),
  }),
);

export const meSchema = as<MeResponse>(
  z.looseObject({
    uid: z.string().min(1),
    email: z.string().nullable(),
    emailVerified: z.boolean(),
    role: z.enum(['athlete', 'clinician']),
    clinicianVerified: z.boolean(),
    profile: profileSchema.nullable(),
  }),
);

const riskSchema = z.looseObject({
  status: z.enum(['scored', 'retake_required', 'unavailable']),
  score: finite.min(0).max(100).optional(),
  category: riskCategory.optional(),
  confidence: finite.min(0).max(1),
  confidenceLevel,
  tags: z.array(z.looseObject({ id: z.string(), severity: finite })),
  source: riskSource,
  limitations: z.array(z.string()),
});

const featuresSchema = z.looseObject({
  analysisVersion: z.string(),
  metrics: z.array(z.looseObject({ id: z.string(), value: finite.nullable(), unit: z.string() })),
  tracking: z.looseObject({ confidenceLevel }),
});

const replaySchema = z.looseObject({ fps: finite, t: z.array(finite), landmarks: z.array(z.array(finite).nullable()) });

const explanationShape = {
  source: z.enum(['template', 'gemini']),
  summary: z.string(),
  observations: z.array(z.looseObject({ text: z.string() })),
  disclaimer: z.string(),
};

export const assessmentRecordSchema = as<AssessmentRecord>(
  z.looseObject({
    id: z.string().min(1),
    clientSessionId: z.string().min(1),
    type: assessmentType,
    view: cameraView,
    protocolVersion: z.string(),
    createdAt: isoString,
    startedAt: isoString,
    completedAt: isoString,
    status: z.enum(['completed', 'retake_required']),
    features: featuresSchema,
    risk: riskSchema,
    explanation: z.looseObject({ ...explanationShape, nextSteps: z.array(z.string()) }),
    replay: replaySchema,
    painReported: z.boolean(),
  }),
);

const reviewShape = {
  id: z.string(),
  assessmentId: z.string(),
  createdAt: isoString,
  decision: z.enum(['agree', 'override']),
  overrideCategory: riskCategory.optional(),
  rationale: z.string(),
  reviewerLabel: z.string(),
};

/**
 * GET /v1/clinician/athletes/{grantId}/assessments/{id}: the allow-listed view of a shared assessment. It never carries
 * the session id or exact recording times, and the replay and pain answer only when the share includes them, so it
 * has its own schema instead of `assessmentRecordSchema`.
 */
export const clinicianAssessmentSchema = as<ClinicianAssessment>(
  z.looseObject({
    id: z.string().min(1),
    type: assessmentType,
    view: cameraView,
    createdAt: isoString,
    status: z.enum(['completed', 'retake_required']),
    features: featuresSchema,
    risk: riskSchema,
    explanation: z.looseObject(explanationShape),
    replay: replaySchema.optional(),
    painReported: z.boolean().optional(),
    review: z.looseObject(reviewShape).optional(),
  }),
);

export const assessmentSummarySchema = as<AssessmentSummary>(
  z.looseObject({
    id: z.string().min(1),
    type: assessmentType,
    view: cameraView,
    createdAt: isoString,
    status: z.enum(['completed', 'retake_required']),
    risk: z.looseObject({
      status: z.enum(['scored', 'retake_required', 'unavailable']),
      score: finite.optional(),
      category: riskCategory.optional(),
      confidenceLevel,
      confidence: finite,
      source: riskSource,
    }),
    tagIds: z.array(z.string()),
  }),
);

export function pageSchema<T>(item: ZodType<T>): ZodType<Page<T>> {
  return z.object({ items: z.array(item), nextCursor: z.string().nullable() }) as unknown as ZodType<Page<T>>;
}

export function itemsSchema<T>(item: ZodType<T>): ZodType<{ items: T[] }> {
  return z.looseObject({ items: z.array(item) }) as unknown as ZodType<{ items: T[] }>;
}

export const baselineSchema = as<Baseline>(z.looseObject({ type: assessmentType, assessmentId: z.string(), setAt: isoString }));

export const routinePlanSchema = as<RoutinePlan>(
  z.looseObject({
    id: z.string().min(1),
    createdAt: isoString,
    source: z.enum(['planner', 'clinician']),
    totalSec: finite,
    items: z.array(z.looseObject({ exerciseId: z.string(), sets: finite })),
  }),
);

export const routineLogSchema = as<RoutineLog>(
  z.looseObject({
    id: z.string(),
    routineId: z.string(),
    clientLogId: z.string(),
    startedAt: isoString,
    status: z.enum(['completed', 'partial', 'skipped']),
  }),
);

export const adherenceSchema = as<AdherenceSummary>(
  z.looseObject({
    days: finite,
    plannedSessions: finite,
    completedSessions: finite,
    partialSessions: finite,
    streakDays: finite,
    byDay: z.array(z.looseObject({ date: z.string(), status: z.enum(['completed', 'partial', 'none']) })),
  }),
);

export const exerciseSchema = as<Exercise>(z.looseObject({ id: z.string(), name: z.string(), category: z.string() }));

/**
 * `PassportGrant` (services/api/app/services/passports.py `public_grant`); `label`, `claimedAt` and `lastViewedAt`
 * only when set. The API always lists all five include flags; the replay and pain flags are optional here only so a
 * missing one reads as off.
 */
const passportGrantShape = {
  id: z.string().min(1),
  createdAt: isoString,
  expiresAt: isoString,
  status: z.enum(['active', 'revoked', 'expired']),
  scope: z.enum(['selected', 'all']),
  assessmentIds: z.array(z.string()),
  include: z.looseObject({
    displayName: z.boolean(),
    activityContexts: z.boolean(),
    experienceLevel: z.boolean(),
    replay: z.boolean().optional(),
    painReported: z.boolean().optional(),
  }),
  label: z.string().optional(),
  claimed: z.boolean(),
  claimedAt: isoString.optional(),
  lastViewedAt: isoString.optional(),
};

export const passportGrantSchema = as<PassportGrant>(z.looseObject(passportGrantShape));

/** POST /v1/passports: the grant with its one-time token. A response without a usable token fails closed. */
export const createdPassportSchema = as<CreatedPassportGrant>(
  z.looseObject({ ...passportGrantShape, token: z.string().regex(SHARE_TOKEN_PATTERN) }),
);

/** POST /v1/passports/{id}/revoke: success means the API reports the link as revoked. */
export const revokedPassportSchema = as<PassportGrant>(z.looseObject({ ...passportGrantShape, status: z.literal('revoked') }));

/** POST /v1/passports/revoke-all: how many links were still active. */
export const revokedAllSchema: ZodType<{ revoked: number }> = z.looseObject({ revoked: z.number().int().min(0) }) as unknown as ZodType<{
  revoked: number;
}>;

export const passportReportSchema = as<PassportReport>(
  z.looseObject({
    generatedAt: isoString,
    subject: z.looseObject({}),
    assessments: z.array(z.looseObject({ id: z.string(), type: assessmentType, createdAt: isoString, risk: z.looseObject({}) })),
    progress: z.looseObject({ byType: z.array(z.looseObject({ type: assessmentType, count: finite })) }),
    routines: z.looseObject({ completedSessions: finite }),
    reviews: z.array(z.looseObject({})),
    notice: z.string(),
  }),
);

export const clinicianAthleteSchema = as<ClinicianAthlete>(
  z.looseObject({ grantId: z.string(), athleteLabel: z.string(), status: z.enum(['active', 'revoked', 'expired']), assessmentCount: finite }),
);

export const clinicianNoteSchema = as<ClinicianNote>(z.looseObject({ id: z.string(), createdAt: isoString, text: z.string() }));

export const clinicianReviewSchema = as<ClinicianReview>(z.looseObject(reviewShape));

export const claimSchema: ZodType<{ grantId: string }> = z.looseObject({ grantId: z.string().min(1) }) as unknown as ZodType<{
  grantId: string;
}>;

export const deletedSchema: ZodType<{ deleted: boolean }> = z.looseObject({ deleted: z.literal(true) }) as unknown as ZodType<{
  deleted: boolean;
}>;
