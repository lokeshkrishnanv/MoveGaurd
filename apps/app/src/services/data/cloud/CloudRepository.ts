/**
 * Cloud repository: every method maps to the MoveGuard API (docs/API.md). The server recomputes features,
 * scores and plans; this class only transports and validates.
 */
import {
  toSubmission,
  type AdherenceSummary,
  type AssessmentRecord,
  type AssessmentSummary,
  type AssessmentType,
  type Baseline,
  type Capabilities,
  type ClinicianAssessment,
  type ClinicianAthlete,
  type ClinicianNote,
  type ClinicianReview,
  type Exercise,
  type FeatureSet,
  type MeResponse,
  type PassportCreate,
  type PassportGrant,
  type PassportReport,
  type RecordedSession,
  type RiskCategory,
  type RoutineLog,
  type RoutineLogInput,
  type RoutinePlan,
  type UserProfile,
} from '@moveguard/core';
import { seg, type ApiClient } from '../../api/client';
import {
  adherenceSchema,
  assessmentRecordSchema,
  assessmentSummarySchema,
  baselineSchema,
  capabilitiesSchema,
  claimSchema,
  clinicianAssessmentSchema,
  clinicianAthleteSchema,
  clinicianNoteSchema,
  clinicianReviewSchema,
  createdPassportSchema,
  deletedSchema,
  exerciseSchema,
  itemsSchema,
  meSchema,
  pageSchema,
  passportGrantSchema,
  passportReportSchema,
  profileSchema,
  revokedAllSchema,
  revokedPassportSchema,
  routineLogSchema,
  routinePlanSchema,
} from '../../api/schemas';
import { clearDeviceData } from '../deviceData';
import { SHARE_LIST_PAGE_MAX, passportCreateBody, withoutToken } from '../passportContract';
import { MAX_REPORT_ASSESSMENTS, assemblePassportReport } from '../report';
import { apiTimeZone, deviceTimeZone } from '../timeZone';
import { ApiError, type CreatedPassportGrant, type Page, type Repository } from '../types';

/** Server processing (NumPy features, optional AI explanation) can take longer than ordinary requests. */
const ASSESSMENT_TIMEOUT_MS = 45_000;
/** GET /v1/assessments accepts limit 1..50 (larger values are a 422 validation error). */
export const MAX_ASSESSMENT_PAGE = 50;
const REPORT_FETCH_CONCURRENCY = 4;
/** GET /v1/routines/logs: `limit` 1..200 and `days` 1..365 (docs/API.md "Routines and adherence"). */
export const ROUTINE_LOG_PAGE = 200;
const MAX_LOG_DAYS = 365;
/** Logs read for one listing at most, like the server's report (services/api/app/services/reports.py). */
export const MAX_ROUTINE_LOGS = 2000;
/** The server's report counts routine sessions of the last 365 days. */
export const REPORT_LOG_DAYS = 365;

const isStatus = (err: unknown, status: number) => err instanceof ApiError && err.status === status;

async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (next < items.length) {
      const index = next++;
      out[index] = await fn(items[index]);
    }
  });
  await Promise.all(workers);
  return out;
}

export class CloudRepository implements Repository {
  readonly mode = 'cloud' as const;
  private capabilities: Promise<Capabilities> | null = null;
  private exercises: Promise<Exercise[]> | null = null;

  constructor(
    private readonly api: ApiClient,
    private readonly now: () => Date = () => new Date(),
    /** The person's time zone for day-based summaries (the device's zone by default). */
    private readonly timeZone: () => string | undefined = deviceTimeZone,
  ) {}

  clearCache(): void {
    this.capabilities = null;
    this.exercises = null;
  }

  /** Caches a successful load; a failed load is forgotten so the next call retries. */
  private static remember<T>(load: () => Promise<T>, set: (p: Promise<T> | null) => void, get: () => Promise<T> | null): Promise<T> {
    const current = get();
    if (current) return current;
    const pending = load();
    set(pending);
    pending.catch(() => {
      if (get() === pending) set(null);
    });
    return pending;
  }

  // ───────────────────────────── public ─────────────────────────────

  getCapabilities(): Promise<Capabilities> {
    return CloudRepository.remember(
      () => this.api.get('/v1/capabilities', { auth: false, schema: capabilitiesSchema }),
      (p) => (this.capabilities = p),
      () => this.capabilities,
    );
  }

  listExercises(): Promise<Exercise[]> {
    return CloudRepository.remember(
      async () => (await this.api.get('/v1/exercises', { auth: false, schema: itemsSchema(exerciseSchema) })).items,
      (p) => (this.exercises = p),
      () => this.exercises,
    );
  }

  // ───────────────────────────── account ─────────────────────────────

  getMe(): Promise<MeResponse> {
    return this.api.get('/v1/me', { schema: meSchema });
  }

  saveProfile(profile: UserProfile): Promise<UserProfile> {
    return this.api.put('/v1/me/profile', profile, { schema: profileSchema });
  }

  async exportData(): Promise<Blob> {
    const blob = await this.api.get<Blob>('/v1/me/export', { responseType: 'blob' });
    return blob.type === 'application/json' ? blob : new Blob([blob], { type: 'application/json' });
  }

  async deleteAllData(): Promise<void> {
    await this.api.delete('/v1/me', { confirm: 'DELETE' }, { schema: deletedSchema });
    this.clearCache();
    // The account is gone; also remove what this browser kept (session checkpoints, audio cache, preferences).
    await clearDeviceData().catch(() => undefined);
  }

  // ───────────────────────────── assessments ─────────────────────────────

  createAssessment(session: RecordedSession, clientFeatures: FeatureSet): Promise<AssessmentRecord> {
    return this.api.post('/v1/assessments', toSubmission(session, { clientFeatures }), {
      schema: assessmentRecordSchema,
      timeoutMs: ASSESSMENT_TIMEOUT_MS,
    });
  }

  listAssessments(opts: { limit?: number; cursor?: string } = {}): Promise<Page<AssessmentSummary>> {
    const requested = Number.isFinite(opts.limit) ? Math.floor(opts.limit as number) : 20;
    return this.api.get('/v1/assessments', {
      query: { limit: Math.max(1, Math.min(MAX_ASSESSMENT_PAGE, requested)), cursor: opts.cursor },
      schema: pageSchema(assessmentSummarySchema),
    });
  }

  getAssessment(id: string): Promise<AssessmentRecord> {
    return this.api.get(`/v1/assessments/${seg(id)}`, { schema: assessmentRecordSchema });
  }

  deleteAssessment(id: string): Promise<void> {
    return this.api.delete(`/v1/assessments/${seg(id)}`, undefined, { responseType: 'none' });
  }

  // ───────────────────────────── baselines ─────────────────────────────

  async listBaselines(): Promise<Baseline[]> {
    return (await this.api.get('/v1/baselines', { schema: itemsSchema(baselineSchema) })).items;
  }

  setBaseline(type: AssessmentType, assessmentId: string): Promise<Baseline> {
    return this.api.put(`/v1/baselines/${seg(type)}`, { assessmentId }, { schema: baselineSchema });
  }

  clearBaseline(type: AssessmentType): Promise<void> {
    return this.api.delete(`/v1/baselines/${seg(type)}`, undefined, { responseType: 'none' });
  }

  // ───────────────────────────── routines ─────────────────────────────

  async getCurrentRoutine(): Promise<RoutinePlan | null> {
    try {
      return await this.api.get('/v1/routines/current', { schema: routinePlanSchema });
    } catch (err) {
      if (isStatus(err, 404)) return null;
      throw err;
    }
  }

  async planRoutine(assessmentId: string): Promise<RoutinePlan | null> {
    try {
      return await this.api.post('/v1/routines', { assessmentId }, { schema: routinePlanSchema });
    } catch (err) {
      // 409: withheld (pain reported) or the assessment needs a retake.
      if (isStatus(err, 409)) return null;
      throw err;
    }
  }

  logRoutine(routineId: string, log: RoutineLogInput): Promise<RoutineLog> {
    return this.api.post(`/v1/routines/${seg(routineId)}/logs`, log, { schema: routineLogSchema });
  }

  /**
   * GET /v1/routines/logs, page by page (newest first) until the API has no more or MAX_ROUTINE_LOGS were read.
   * `days` is sent as a whole number within the API's 1..365; without it, logs of any age are listed.
   */
  async listRoutineLogs(opts: { days?: number } = {}): Promise<RoutineLog[]> {
    const days = Number.isFinite(opts.days) ? Math.max(1, Math.min(MAX_LOG_DAYS, Math.ceil(opts.days as number))) : undefined;
    const logs: RoutineLog[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.api.get('/v1/routines/logs', {
        query: { days, limit: ROUTINE_LOG_PAGE, cursor },
        schema: pageSchema(routineLogSchema),
      });
      logs.push(...page.items);
      cursor = page.nextCursor ?? undefined;
    } while (cursor && logs.length < MAX_ROUTINE_LOGS);
    return logs.slice(0, MAX_ROUTINE_LOGS);
  }

  /** Days are the person's calendar days: the device's time zone is sent when the API can accept it (else UTC days). */
  getAdherence(days: number): Promise<AdherenceSummary> {
    return this.api.get('/v1/adherence', { query: { days, timeZone: apiTimeZone(this.timeZone()) }, schema: adherenceSchema });
  }

  // ───────────────────────────── Risk Passport ─────────────────────────────

  /** Sends only the documented fields; input the API would reject is refused here without a request. */
  async createPassport(input: PassportCreate): Promise<CreatedPassportGrant> {
    return this.api.post('/v1/passports', passportCreateBody(input), { schema: createdPassportSchema });
  }

  async listPassports(opts: { limit?: number; cursor?: string } = {}): Promise<Page<PassportGrant>> {
    const requested = Number.isFinite(opts.limit) ? Math.floor(opts.limit as number) : SHARE_LIST_PAGE_MAX;
    const page = await this.api.get('/v1/passports', {
      query: { limit: Math.max(1, Math.min(SHARE_LIST_PAGE_MAX, requested)), cursor: opts.cursor },
      schema: pageSchema(passportGrantSchema),
    });
    return { items: page.items.map(withoutToken), nextCursor: page.nextCursor };
  }

  getPassportReport(id: string): Promise<PassportReport> {
    return this.api.get(`/v1/passports/${seg(id)}/report`, { schema: passportReportSchema });
  }

  revokePassport(id: string): Promise<PassportGrant> {
    return this.api.post(`/v1/passports/${seg(id)}/revoke`, undefined, { schema: revokedPassportSchema });
  }

  /** Needs no recent sign-in on the server: it only removes access. */
  revokeAllPassports(): Promise<{ revoked: number }> {
    return this.api.post('/v1/passports/revoke-all', undefined, { schema: revokedAllSchema });
  }

  /**
   * Assembled in the browser from the person's own records, with the server report's rules: the assessments in
   * scope and the routine sessions of the last REPORT_LOG_DAYS days.
   */
  async buildOwnReport(input: Pick<PassportCreate, 'scope' | 'assessmentIds' | 'include'>): Promise<PassportReport> {
    const ids = input.scope === 'all' ? await this.allAssessmentIds() : input.assessmentIds.slice(0, MAX_REPORT_ASSESSMENTS);
    const [me, logs, records] = await Promise.all([
      this.getMe(),
      this.listRoutineLogs({ days: REPORT_LOG_DAYS }),
      mapLimit(ids, REPORT_FETCH_CONCURRENCY, (id) => this.getAssessment(id)),
    ]);
    return assemblePassportReport({ records, profile: me.profile, include: input.include, logs, now: this.now() });
  }

  private async allAssessmentIds(): Promise<string[]> {
    const ids: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await this.listAssessments({ limit: MAX_ASSESSMENT_PAGE, cursor });
      ids.push(...page.items.map((s) => s.id));
      cursor = page.nextCursor ?? undefined;
    } while (cursor && ids.length < MAX_REPORT_ASSESSMENTS);
    return ids.slice(0, MAX_REPORT_ASSESSMENTS);
  }

  // ───────────────────────────── clinician ─────────────────────────────

  claimShared(token: string): Promise<{ grantId: string }> {
    return this.api.post('/v1/shared/claim', { token }, { schema: claimSchema });
  }

  async listClinicianAthletes(): Promise<ClinicianAthlete[]> {
    return (await this.api.get('/v1/clinician/athletes', { schema: itemsSchema(clinicianAthleteSchema) })).items;
  }

  getClinicianReport(grantId: string): Promise<PassportReport> {
    return this.api.get(`/v1/clinician/athletes/${seg(grantId)}/report`, { schema: passportReportSchema });
  }

  getClinicianAssessment(grantId: string, assessmentId: string): Promise<ClinicianAssessment> {
    return this.api.get(`/v1/clinician/athletes/${seg(grantId)}/assessments/${seg(assessmentId)}`, { schema: clinicianAssessmentSchema });
  }

  async listClinicianNotes(grantId: string): Promise<ClinicianNote[]> {
    return (await this.api.get(`/v1/clinician/athletes/${seg(grantId)}/notes`, { schema: itemsSchema(clinicianNoteSchema) })).items;
  }

  addClinicianNote(grantId: string, text: string): Promise<ClinicianNote> {
    return this.api.post(`/v1/clinician/athletes/${seg(grantId)}/notes`, { text }, { schema: clinicianNoteSchema });
  }

  /** The note is trimmed and left out when empty (the API refuses a blank note). */
  assignRoutine(grantId: string, exerciseIds: string[], note?: string): Promise<RoutinePlan> {
    const trimmed = note?.trim();
    const body = trimmed ? { exerciseIds, note: trimmed } : { exerciseIds };
    return this.api.post(`/v1/clinician/athletes/${seg(grantId)}/routine`, body, { schema: routinePlanSchema });
  }

  reviewAssessment(
    grantId: string,
    assessmentId: string,
    input: { decision: 'agree' | 'override'; overrideCategory?: RiskCategory; rationale: string },
  ): Promise<ClinicianReview> {
    return this.api.post(`/v1/clinician/athletes/${seg(grantId)}/assessments/${seg(assessmentId)}/review`, input, {
      schema: clinicianReviewSchema,
    });
  }

  // ───────────────────────────── voice ─────────────────────────────

  synthesizeCue(cueId: string, voiceId: string): Promise<Blob> {
    return this.api.post('/v1/tts', { cueId, voiceId }, { responseType: 'blob' });
  }
}
