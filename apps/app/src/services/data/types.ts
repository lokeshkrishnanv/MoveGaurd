/**
 * Repository contract used by every feature. Two implementations (owned by the app-foundation agent):
 *  - CloudRepository: FastAPI (docs/API.md) with Firebase ID tokens.
 *  - LocalRepository: IndexedDB on this device; processes sessions with @moveguard/core
 *    (extractFeatures → scoreHeuristic → buildTemplateExplanation → compareToBaseline → planRoutine → buildReplay).
 */
import type {
  AdherenceSummary,
  AssessmentRecord,
  AssessmentSummary,
  AssessmentType,
  Baseline,
  Capabilities,
  ClinicianAssessment,
  ClinicianAthlete,
  ClinicianNote,
  ClinicianReview,
  Exercise,
  FeatureSet,
  MeResponse,
  PassportCreate,
  PassportGrant,
  PassportReport,
  RecordedSession,
  RiskCategory,
  RoutineLog,
  RoutineLogInput,
  RoutinePlan,
  UserProfile,
} from '@moveguard/core';

export type RepositoryMode = 'cloud' | 'local';

export interface Page<T> {
  items: T[];
  nextCursor: string | null;
}

/** A share link as POST /v1/passports returns it: the only response that carries the token. */
export type CreatedPassportGrant = PassportGrant & { token: string };

export interface Repository {
  readonly mode: RepositoryMode;

  getCapabilities(): Promise<Capabilities>;

  // Account
  getMe(): Promise<MeResponse>;
  saveProfile(profile: UserProfile): Promise<UserProfile>;
  /** JSON export of everything stored for this user */
  exportData(): Promise<Blob>;
  /** Cloud: DELETE /v1/me (caller must re-authenticate first). Local: wipes this device's MoveGuard data. */
  deleteAllData(): Promise<void>;

  // Assessments
  /** Idempotent on session.clientSessionId. Cloud: server recomputes everything. Local: processed on device. */
  createAssessment(session: RecordedSession, clientFeatures: FeatureSet): Promise<AssessmentRecord>;
  listAssessments(opts?: { limit?: number; cursor?: string }): Promise<Page<AssessmentSummary>>;
  getAssessment(id: string): Promise<AssessmentRecord>;
  deleteAssessment(id: string): Promise<void>;

  // Baselines
  listBaselines(): Promise<Baseline[]>;
  setBaseline(type: AssessmentType, assessmentId: string): Promise<Baseline>;
  clearBaseline(type: AssessmentType): Promise<void>;

  // Routines
  getCurrentRoutine(): Promise<RoutinePlan | null>;
  /** null when the planner withholds a routine (e.g. pain reported) */
  planRoutine(assessmentId: string): Promise<RoutinePlan | null>;
  logRoutine(routineId: string, log: RoutineLogInput): Promise<RoutineLog>;
  /** Newest first. With `days`, only logs that started in the last `days` × 24 hours; otherwise logs of any age. */
  listRoutineLogs(opts?: { days?: number }): Promise<RoutineLog[]>;
  getAdherence(days: number): Promise<AdherenceSummary>;
  listExercises(): Promise<Exercise[]>;

  // Risk Passport (owner). Sharing is cloud only: LocalRepository throws NotSupportedError.
  /**
   * POST /v1/passports. Input the API would reject is refused before anything is sent (422 `validation_error`).
   * The result carries the one-time token: show it once and never store it.
   */
  createPassport(input: PassportCreate): Promise<CreatedPassportGrant>;
  /** One page of the owner's share links, newest first and without tokens (`limit` 1 to 50, default 50). */
  listPassports(opts?: { limit?: number; cursor?: string }): Promise<Page<PassportGrant>>;
  getPassportReport(id: string): Promise<PassportReport>;
  /** Report assembled from the user's own data for viewing/printing (works in both modes) */
  buildOwnReport(input: Pick<PassportCreate, 'scope' | 'assessmentIds' | 'include'>): Promise<PassportReport>;
  /** Resolves only once the API confirms the link is revoked. */
  revokePassport(id: string): Promise<PassportGrant>;
  /** Revokes every share link of the owner; resolves with the number that were still active. */
  revokeAllPassports(): Promise<{ revoked: number }>;

  // Clinician (cloud only; local throws NotSupportedError)
  claimShared(token: string): Promise<{ grantId: string }>;
  listClinicianAthletes(): Promise<ClinicianAthlete[]>;
  getClinicianReport(grantId: string): Promise<PassportReport>;
  /** The allow-listed view of one shared assessment (replay and pain answer only when the share includes them). */
  getClinicianAssessment(grantId: string, assessmentId: string): Promise<ClinicianAssessment>;
  listClinicianNotes(grantId: string): Promise<ClinicianNote[]>;
  addClinicianNote(grantId: string, text: string): Promise<ClinicianNote>;
  /** Replaces the athlete's current routine. Cloud: 503 `not_configured` while the server has no routine planner. */
  assignRoutine(grantId: string, exerciseIds: string[], note?: string): Promise<RoutinePlan>;
  reviewAssessment(
    grantId: string,
    assessmentId: string,
    input: { decision: 'agree' | 'override'; overrideCategory?: RiskCategory; rationale: string },
  ): Promise<ClinicianReview>;

  // Voice output (cloud only; local throws NotSupportedError)
  synthesizeCue(cueId: string, voiceId: string): Promise<Blob>;

  /** Drops in-memory caches (capabilities, exercise library). Called on sign-out. Optional for test doubles. */
  clearCache?(): void;
}

/** Thrown when a feature needs the cloud service (e.g. sharing) but the app runs in local mode. */
export class NotSupportedError extends Error {
  constructor(public feature: string, message?: string) {
    super(message ?? `${feature} needs a MoveGuard account and server.`);
    this.name = 'NotSupportedError';
  }
}

/** Field-level problem from a `validation_error` envelope (values are never echoed by the server). */
export interface ApiErrorDetail {
  path: string;
  issue: string;
}

/** Normalised API error (never contains tokens or raw server internals). */
export class ApiError extends Error {
  constructor(
    public status: number,
    public code: string,
    message: string,
    public requestId?: string,
    public retryAfterSec?: number,
    public details?: ApiErrorDetail[],
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

/** Thrown when the network is unavailable; callers can queue work (outbox) and retry. */
export class OfflineError extends Error {
  constructor(message = 'You appear to be offline.') {
    super(message);
    this.name = 'OfflineError';
  }
}
