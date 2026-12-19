/**
 * Device-only repository (local mode): IndexedDB via idb, processing with @moveguard/core on this device.
 * Stored data never leaves the browser (the optional AI coach, services/ai, sends only what the person asks it to).
 * Sharing, clinician access and server voices throw NotSupportedError.
 */
import {
  computeAdherence,
  listExercises as listLibraryExercises,
  planRoutine as planFromTags,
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
  type RoutineLog,
  type RoutineLogInput,
  type RoutinePlan,
  type UserProfile,
} from '@moveguard/core';
import { APP_VERSION } from '../../../config';
import { getSessionStore, type SessionStore } from '../../session';
import { clearDeviceData } from '../deviceData';
import { newId } from '../ids';
import { validateProfile } from '../profile';
import { assemblePassportReport, recordsInScope } from '../report';
import { ApiError, NotSupportedError, type CreatedPassportGrant, type Page, type Repository } from '../types';
import {
  CURRENT_ROUTINE_KEY,
  DEVICE_KEY,
  PROFILE_KEY,
  openLocalDb,
  type ConsentAcceptance,
  type DeviceRecord,
  type LocalDb,
} from './db';
import { processSessionOnDevice } from './pipeline';

/** What this device can do without a server. */
export const LOCAL_CAPABILITIES: Capabilities = {
  auth: { configured: false },
  riskModel: { available: false, version: null },
  explanations: { provider: 'template' },
  tts: { provider: null, voices: [] },
  limits: { maxAssessmentBytes: 1_572_864 },
};

const ASSESSMENT_TYPES: readonly AssessmentType[] = ['jump_landing', 'squat', 'single_leg_squat', 'running'];
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 86_400_000;

const notFound = (what: string) => new ApiError(404, 'not_found', `We could not find that ${what}.`);
const invalid = (message: string, path?: string) =>
  new ApiError(422, 'validation_error', message, undefined, undefined, path ? [{ path, issue: message }] : undefined);
const conflict = (message: string) => new ApiError(409, 'conflict', message);

const isConstraintError = (err: unknown) => (err as { name?: unknown } | null)?.name === 'ConstraintError';

export function summarizeRecord(r: AssessmentRecord): AssessmentSummary {
  const risk: AssessmentSummary['risk'] = {
    status: r.risk.status,
    confidenceLevel: r.risk.confidenceLevel,
    confidence: r.risk.confidence,
    source: r.risk.source,
  };
  if (r.risk.score !== undefined) risk.score = r.risk.score;
  if (r.risk.category !== undefined) risk.category = r.risk.category;
  return { id: r.id, type: r.type, view: r.view, createdAt: r.createdAt, status: r.status, risk, tagIds: r.risk.tags.map((t) => t.id) };
}

function encodeCursor(r: Pick<AssessmentRecord, 'createdAt' | 'id'>): string {
  return `${r.createdAt}|${r.id}`;
}
function decodeCursor(cursor: string | undefined): { createdAt: string; id: string } | null {
  if (!cursor) return null;
  const at = cursor.indexOf('|');
  if (at <= 0) throw invalid('The page cursor is not valid.', 'cursor');
  return { createdAt: cursor.slice(0, at), id: cursor.slice(at + 1) };
}

function assertSession(session: RecordedSession): void {
  if (!session || typeof session.clientSessionId !== 'string' || !session.clientSessionId.trim()) {
    throw invalid('The recording is missing its session id.', 'clientSessionId');
  }
  if (!ASSESSMENT_TYPES.includes(session.type)) throw invalid('Unknown assessment type.', 'type');
  if (!Array.isArray(session.frames)) throw invalid('The recording has no frames.', 'frames');
}

/** The device's IANA time zone, so adherence days follow the person's own calendar, as on the routine pages. */
function deviceTimeZone(): string | undefined {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export interface LocalRepositoryOptions {
  now?: () => Date;
  newId?: () => string;
  /** The on-device capture store (default: the app's); deleting an assessment also removes its capture session. */
  sessions?: () => Pick<SessionStore, 'remove'>;
  /** IANA time zone for adherence calendar days (default: the device's). */
  timeZone?: () => string | undefined;
}

export class LocalRepository implements Repository {
  readonly mode = 'local' as const;
  private dbPromise: Promise<LocalDb> | null = null;
  /** true right after deleteAllData: reads report "nothing stored" without re-creating the database */
  private wiped = false;
  private readonly now: () => Date;
  private readonly makeId: () => string;
  private readonly sessions: () => Pick<SessionStore, 'remove'>;
  private readonly timeZone: () => string | undefined;

  constructor(options: LocalRepositoryOptions = {}) {
    this.now = options.now ?? (() => new Date());
    this.makeId = options.newId ?? newId;
    this.sessions = options.sessions ?? getSessionStore;
    this.timeZone = options.timeZone ?? deviceTimeZone;
  }

  // ───────────────────────────── connection ─────────────────────────────

  private db(): Promise<LocalDb> {
    this.wiped = false;
    if (!this.dbPromise) {
      const opening: Promise<LocalDb> = openLocalDb(() => {
        if (this.dbPromise === opening) this.dbPromise = null;
      });
      this.dbPromise = opening;
      opening.catch(() => {
        if (this.dbPromise === opening) this.dbPromise = null;
      });
    }
    return this.dbPromise;
  }

  /** Closes the connection (it reopens on the next call). */
  async close(): Promise<void> {
    const pending = this.dbPromise;
    this.dbPromise = null;
    if (!pending) return;
    try {
      (await pending).close();
    } catch {
      // never opened
    }
  }

  // ───────────────────────────── device identity (local auth) ─────────────────────────────

  /** The device profile and saved profile, without creating anything. */
  async peek(): Promise<{ device: DeviceRecord | null; profile: UserProfile | null }> {
    if (this.wiped) return { device: null, profile: null };
    const db = await this.db();
    const [device, profile] = await Promise.all([db.get('meta', DEVICE_KEY), db.get('profile', PROFILE_KEY)]);
    return { device: isDevice(device) ? device : null, profile: profile ?? null };
  }

  async ensureDevice(): Promise<DeviceRecord> {
    const db = await this.db();
    const tx = db.transaction('meta', 'readwrite');
    const existing = await tx.store.get(DEVICE_KEY);
    if (isDevice(existing)) {
      await tx.done;
      return existing;
    }
    const device: DeviceRecord = { uid: `device-${this.makeId()}`, createdAt: this.now().toISOString(), signedIn: false };
    await Promise.all([tx.store.put(device, DEVICE_KEY), tx.done]);
    return device;
  }

  /** Ends the device session without deleting data. Does nothing when no data is stored. */
  async signOutDevice(): Promise<void> {
    if (this.wiped) return;
    const db = await this.db();
    const device = await db.get('meta', DEVICE_KEY);
    if (isDevice(device) && device.signedIn) await db.put('meta', { ...device, signedIn: false }, DEVICE_KEY);
  }

  /** Marks the device profile as in use (or not). Records consent the first time it is given. */
  async setSignedIn(signedIn: boolean, consent?: ConsentAcceptance): Promise<DeviceRecord> {
    const device = await this.ensureDevice();
    const next: DeviceRecord = { ...device, signedIn, ...(consent && !device.consent ? { consent } : {}) };
    const db = await this.db();
    await db.put('meta', next, DEVICE_KEY);
    return next;
  }

  // ───────────────────────────── account ─────────────────────────────

  async getCapabilities(): Promise<Capabilities> {
    return structuredClone(LOCAL_CAPABILITIES);
  }

  async getMe(): Promise<MeResponse> {
    const device = await this.ensureDevice();
    const db = await this.db();
    const profile = (await db.get('profile', PROFILE_KEY)) ?? null;
    return { uid: device.uid, email: null, emailVerified: false, role: 'athlete', clinicianVerified: false, profile };
  }

  async saveProfile(profile: UserProfile): Promise<UserProfile> {
    const issues = validateProfile(profile);
    if (issues.length) {
      throw new ApiError(422, 'validation_error', issues[0].issue, undefined, undefined, issues);
    }
    // Campaign parameters are kept for the browser session only unless saved to a cloud profile (Privacy Policy), so
    // a device profile never stores them; this also removes values saved by earlier versions.
    const { attribution: _sessionOnly, ...kept } = profile;
    const stored = structuredClone(kept);
    const db = await this.db();
    await db.put('profile', stored, PROFILE_KEY);
    return stored;
  }

  async exportData(): Promise<Blob> {
    const db = await this.db();
    const tx = db.transaction(['meta', 'profile', 'assessments', 'baselines', 'routines', 'routineLogs']);
    const [device, currentRoutineId, profile, assessments, baselines, routines, routineLogs] = await Promise.all([
      tx.objectStore('meta').get(DEVICE_KEY),
      tx.objectStore('meta').get(CURRENT_ROUTINE_KEY),
      tx.objectStore('profile').get(PROFILE_KEY),
      tx.objectStore('assessments').getAll(),
      tx.objectStore('baselines').getAll(),
      tx.objectStore('routines').getAll(),
      tx.objectStore('routineLogs').getAll(),
    ]);
    await tx.done;
    const data = {
      format: 'moveguard-export',
      formatVersion: 1,
      exportedAt: this.now().toISOString(),
      storage: 'this-device-only',
      appVersion: APP_VERSION,
      device: isDevice(device) ? { id: device.uid, createdAt: device.createdAt, consent: device.consent ?? null } : null,
      profile: profile ?? null,
      assessments,
      baselines,
      routines,
      currentRoutineId: typeof currentRoutineId === 'string' ? currentRoutineId : null,
      routineLogs,
    };
    return new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  }

  async deleteAllData(): Promise<void> {
    await this.close();
    await clearDeviceData();
    this.wiped = true;
  }

  // ───────────────────────────── assessments ─────────────────────────────

  async createAssessment(session: RecordedSession, clientFeatures: FeatureSet): Promise<AssessmentRecord> {
    assertSession(session);
    const db = await this.db();
    const existing = await db.getFromIndex('assessments', 'clientSessionId', session.clientSessionId);
    if (existing) return existing;

    const id = this.makeId();
    const [baselineRef, profile] = await Promise.all([db.get('baselines', session.type), db.get('profile', PROFILE_KEY)]);
    const baseline = baselineRef ? ((await db.get('assessments', baselineRef.assessmentId)) ?? null) : null;
    const { record, routine } = processSessionOnDevice(session, clientFeatures, {
      id,
      now: this.now(),
      baseline,
      experienceLevel: profile?.experienceLevel,
    });

    const tx = db.transaction(['assessments', 'routines', 'meta'], 'readwrite');
    const writes: Promise<unknown>[] = [tx.objectStore('assessments').add(record)];
    if (routine) {
      writes.push(tx.objectStore('routines').put(routine), tx.objectStore('meta').put(routine.id, CURRENT_ROUTINE_KEY));
    }
    try {
      await Promise.all([...writes, tx.done]);
    } catch (err) {
      // Another submission of the same session won the race: return the stored record (idempotent).
      if (isConstraintError(err)) {
        const stored = await db.getFromIndex('assessments', 'clientSessionId', session.clientSessionId);
        if (stored) return stored;
      }
      throw err;
    }
    return record;
  }

  async listAssessments(opts: { limit?: number; cursor?: string } = {}): Promise<Page<AssessmentSummary>> {
    const limit = Math.max(1, Math.min(100, Math.floor(opts.limit ?? 20)));
    const after = decodeCursor(opts.cursor);
    const db = await this.db();
    const tx = db.transaction('assessments');
    const range = after ? IDBKeyRange.upperBound(after.createdAt) : null;
    let cursor = await tx.store.index('createdAt').openCursor(range, 'prev');
    const items: AssessmentSummary[] = [];
    let last: AssessmentRecord | null = null;
    let more = false;
    while (cursor) {
      const r = cursor.value;
      if (after && r.createdAt === after.createdAt && r.id >= after.id) {
        cursor = await cursor.continue();
        continue;
      }
      if (items.length === limit) {
        more = true;
        break;
      }
      items.push(summarizeRecord(r));
      last = r;
      cursor = await cursor.continue();
    }
    await tx.done;
    return { items, nextCursor: more && last ? encodeCursor(last) : null };
  }

  async getAssessment(id: string): Promise<AssessmentRecord> {
    const db = await this.db();
    const record = await db.get('assessments', id);
    if (!record) throw notFound('assessment');
    return record;
  }

  async deleteAssessment(id: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(['assessments', 'baselines'], 'readwrite');
    const record = await tx.objectStore('assessments').get(id);
    if (!record) {
      await tx.done;
      throw notFound('assessment');
    }
    const baselines = await tx.objectStore('baselines').getAll();
    const writes: Promise<unknown>[] = [tx.objectStore('assessments').delete(id)];
    for (const b of baselines) if (b.assessmentId === id) writes.push(tx.objectStore('baselines').delete(b.type));
    await Promise.all([...writes, tx.done]);
    // The capture store (moveguard-sessions) keeps a record of the recording it came from; it goes too, so nothing of
    // this assessment, its replay included, stays on the device. Best effort: the assessment itself is already gone.
    try {
      await this.sessions().remove(record.clientSessionId);
    } catch {
      // The capture store is unavailable; "Delete all my data" still removes it.
    }
  }

  // ───────────────────────────── baselines ─────────────────────────────

  async listBaselines(): Promise<Baseline[]> {
    const db = await this.db();
    return db.getAll('baselines');
  }

  async setBaseline(type: AssessmentType, assessmentId: string): Promise<Baseline> {
    const record = await this.getAssessment(assessmentId);
    if (record.type !== type) throw conflict('A baseline must be an assessment of the same type.');
    if (record.status !== 'completed' || record.risk.status !== 'scored') {
      throw conflict('Only a scored assessment can be used as your baseline.');
    }
    const baseline: Baseline = { type, assessmentId, setAt: this.now().toISOString() };
    const db = await this.db();
    await db.put('baselines', baseline);
    return baseline;
  }

  async clearBaseline(type: AssessmentType): Promise<void> {
    const db = await this.db();
    await db.delete('baselines', type);
  }

  // ───────────────────────────── routines ─────────────────────────────

  async getCurrentRoutine(): Promise<RoutinePlan | null> {
    const db = await this.db();
    const id = await db.get('meta', CURRENT_ROUTINE_KEY);
    if (typeof id !== 'string') return null;
    return (await db.get('routines', id)) ?? null;
  }

  async planRoutine(assessmentId: string): Promise<RoutinePlan | null> {
    const record = await this.getAssessment(assessmentId);
    // Withheld when pain was reported or the assessment was not scored (same rule as the server).
    if (record.painReported || record.status !== 'completed' || record.risk.status !== 'scored') return null;
    const db = await this.db();
    const profile = await db.get('profile', PROFILE_KEY);
    const level = profile?.experienceLevel ?? 'new';
    const result = planFromTags({
      tags: record.risk.tags,
      painReported: false,
      experienceLevel: level,
      sourceAssessmentId: record.id,
      // Planning again for another experience level gives a new routine id, so progress saved for the previous
      // routine (mg-routine-progress) is not restored into the new one.
      seed: `${record.id}:${level}`,
      now: this.now,
    });
    if (result.status !== 'planned' || !result.plan) return null;
    const plan = result.plan;
    const tx = db.transaction(['routines', 'meta'], 'readwrite');
    await Promise.all([tx.objectStore('routines').put(plan), tx.objectStore('meta').put(plan.id, CURRENT_ROUTINE_KEY), tx.done]);
    return plan;
  }

  async logRoutine(routineId: string, log: RoutineLogInput): Promise<RoutineLog> {
    if (!log || typeof log.clientLogId !== 'string' || !UUID_PATTERN.test(log.clientLogId)) {
      throw invalid('The routine log needs a valid id.', 'clientLogId');
    }
    if (!['completed', 'partial', 'skipped'].includes(log.status)) throw invalid('Unknown routine status.', 'status');
    const db = await this.db();
    const routine = await db.get('routines', routineId);
    if (!routine) throw notFound('routine');
    const clientLogId = log.clientLogId.toLowerCase();
    const existing = await db.getFromIndex('routineLogs', 'clientLogId', clientLogId);
    if (existing) return existing;
    const known = new Set(routine.items.map((i) => i.exerciseId));
    log.items.forEach((item, index) => {
      if (!known.has(item.exerciseId)) throw invalid('This exercise is not part of the routine.', `items.${index}.exerciseId`);
    });
    const entry: RoutineLog = { ...structuredClone(log), clientLogId, id: `log-${clientLogId}`, routineId };
    try {
      await db.add('routineLogs', entry);
    } catch (err) {
      if (isConstraintError(err)) {
        const stored = await db.getFromIndex('routineLogs', 'clientLogId', clientLogId);
        if (stored) return stored;
      }
      throw err;
    }
    return entry;
  }

  async listRoutineLogs(opts: { days?: number } = {}): Promise<RoutineLog[]> {
    const db = await this.db();
    const logs = await db.getAllFromIndex('routineLogs', 'startedAt');
    const since = opts.days !== undefined ? new Date(this.now().getTime() - opts.days * DAY_MS).toISOString() : null;
    return logs.filter((l) => !since || l.startedAt >= since).reverse();
  }

  async getAdherence(days: number): Promise<AdherenceSummary> {
    const window = Math.max(1, Math.min(365, Math.floor(days)));
    const logs = await this.listRoutineLogs({ days: window + 1 });
    return computeAdherence(logs, window, this.now(), this.timeZone());
  }

  async listExercises(): Promise<Exercise[]> {
    return listLibraryExercises();
  }

  // ───────────────────────────── reports ─────────────────────────────

  async buildOwnReport(input: Pick<PassportCreate, 'scope' | 'assessmentIds' | 'include'>): Promise<PassportReport> {
    const db = await this.db();
    const [all, profile, logs] = await Promise.all([db.getAll('assessments'), db.get('profile', PROFILE_KEY), db.getAll('routineLogs')]);
    return assemblePassportReport({
      records: recordsInScope(all, input),
      profile: profile ?? null,
      include: input.include,
      logs,
      now: this.now(),
    });
  }

  // ───────────────────────────── cloud-only features ─────────────────────────────

  async createPassport(_input: PassportCreate): Promise<CreatedPassportGrant> {
    throw sharingUnavailable();
  }
  async listPassports(_opts?: { limit?: number; cursor?: string }): Promise<Page<PassportGrant>> {
    throw sharingUnavailable();
  }
  async getPassportReport(_id: string): Promise<PassportReport> {
    throw sharingUnavailable();
  }
  async revokePassport(_id: string): Promise<PassportGrant> {
    throw sharingUnavailable();
  }
  async revokeAllPassports(): Promise<{ revoked: number }> {
    throw sharingUnavailable();
  }
  async claimShared(_token: string): Promise<{ grantId: string }> {
    throw clinicianUnavailable();
  }
  async listClinicianAthletes(): Promise<ClinicianAthlete[]> {
    throw clinicianUnavailable();
  }
  async getClinicianReport(_grantId: string): Promise<PassportReport> {
    throw clinicianUnavailable();
  }
  async getClinicianAssessment(_grantId: string, _assessmentId: string): Promise<ClinicianAssessment> {
    throw clinicianUnavailable();
  }
  async listClinicianNotes(_grantId: string): Promise<ClinicianNote[]> {
    throw clinicianUnavailable();
  }
  async addClinicianNote(_grantId: string, _text: string): Promise<ClinicianNote> {
    throw clinicianUnavailable();
  }
  async assignRoutine(_grantId: string, _exerciseIds: string[], _note?: string): Promise<RoutinePlan> {
    throw clinicianUnavailable();
  }
  async reviewAssessment(
    _grantId: string,
    _assessmentId: string,
    _input: { decision: 'agree' | 'override'; rationale: string },
  ): Promise<ClinicianReview> {
    throw clinicianUnavailable();
  }
  async synthesizeCue(_cueId: string, _voiceId: string): Promise<Blob> {
    throw new NotSupportedError('Server voices', 'Server voices need a MoveGuard account. Coaching uses your device voice instead.');
  }

  clearCache(): void {
    // Nothing cached in memory beyond the connection.
  }
}

function isDevice(value: unknown): value is DeviceRecord {
  return !!value && typeof value === 'object' && typeof (value as DeviceRecord).uid === 'string';
}

const sharingUnavailable = () =>
  new NotSupportedError('Risk Passport sharing', 'Sharing a Risk Passport needs a MoveGuard account and server. You can still view and print your own report.');
const clinicianUnavailable = () =>
  new NotSupportedError('Clinician access', 'Clinician access needs a MoveGuard account and server. It is not available in device-only mode.');

export function isLocalRepository(repo: Repository): repo is LocalRepository {
  return repo instanceof LocalRepository;
}
