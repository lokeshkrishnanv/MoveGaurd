import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { ANALYSIS_VERSION, extractFeatures, synthesizeSession, type RecordedSession, type UserProfile } from '@moveguard/core';
import { NotSupportedError } from '../types';
import { LocalRepository } from './LocalRepository';

const NOW = new Date('2026-12-15T08:00:00.000Z');

const PROFILE: UserProfile = {
  displayName: 'Test athlete',
  activityContexts: ['running'],
  experienceLevel: 'new',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: '2026-12-14', privacyVersion: '2026-12-14', acceptedAt: NOW.toISOString() },
  onboardingCompletedAt: NOW.toISOString(),
};

/** A squat with clear left knee valgus: scored by the heuristic and tagged, so the planner builds a routine. */
const valgusSquat = (seed = 1002): RecordedSession =>
  synthesizeSession({ type: 'squat', reps: 6, seed, leadOutSec: 0.5, params: { kneeValgusL: 12 } });

async function readBlob(blob: Blob): Promise<string> {
  if (typeof blob.text === 'function') return blob.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsText(blob);
  });
}

let repo: LocalRepository;

beforeEach(() => {
  // A fresh, empty IndexedDB for every test.
  globalThis.indexedDB = new IDBFactory();
  localStorage.clear();
  sessionStorage.clear();
  repo = new LocalRepository({ now: () => NOW });
});

afterEach(async () => {
  await repo.close();
});

describe('LocalRepository (device-only mode)', () => {
  it('processes a synthesized session on the device, stores the record and plans a routine', async () => {
    await repo.setSignedIn(true);
    await repo.saveProfile(PROFILE);
    const session = valgusSquat();

    const record = await repo.createAssessment(session, extractFeatures(session));

    expect(record.clientSessionId).toBe(session.clientSessionId);
    expect(record.type).toBe('squat');
    expect(record.status).toBe('completed');
    expect(record.risk.status).toBe('scored');
    expect(record.risk.source).toBe('heuristic-dev');
    expect(record.risk.tags.some((t) => t.id === 'knee_valgus')).toBe(true);
    expect(record.features.analysisVersion).toBe(ANALYSIS_VERSION);
    expect(record.explanation.source).toBe('template');
    expect(record.replay).toBeTruthy();
    expect(record.painReported).toBe(false);

    expect(record.routineId).toBeTruthy();
    const routine = await repo.getCurrentRoutine();
    expect(routine?.id).toBe(record.routineId);
    expect(routine?.items.length).toBeGreaterThan(0);

    const page = await repo.listAssessments();
    expect(page.items.map((i) => i.id)).toEqual([record.id]);
    expect(page.items[0].risk.status).toBe('scored');
    expect(await repo.getAssessment(record.id)).toEqual(record);
  });

  it('is idempotent on clientSessionId, including concurrent submissions', async () => {
    const session = valgusSquat();
    const features = extractFeatures(session);
    const first = await repo.createAssessment(session, features);
    const replay = await repo.createAssessment(session, features);
    expect(replay.id).toBe(first.id);

    const other = valgusSquat(1003);
    const otherFeatures = extractFeatures(other);
    const [a, b] = await Promise.all([repo.createAssessment(other, otherFeatures), repo.createAssessment(other, otherFeatures)]);
    expect(a.id).toBe(b.id);

    const page = await repo.listAssessments();
    expect(page.items).toHaveLength(2);
  });

  it('recomputes features when the client used a different analysis version', async () => {
    const session = valgusSquat();
    const stale = { ...extractFeatures(session), analysisVersion: 'analysis-v0', metrics: [] };
    const record = await repo.createAssessment(session, stale);
    expect(record.features.analysisVersion).toBe(ANALYSIS_VERSION);
    expect(record.features.metrics.length).toBeGreaterThan(0);
  });

  it('withholds the routine when pain is reported', async () => {
    const session: RecordedSession = { ...valgusSquat(), painReported: true };
    const record = await repo.createAssessment(session, extractFeatures(session));
    expect(record.painReported).toBe(true);
    expect(record.routineId).toBeUndefined();
    expect(await repo.getCurrentRoutine()).toBeNull();
    expect(await repo.planRoutine(record.id)).toBeNull();
  });

  it('plans the current routine again for a new experience level, under a new routine id', async () => {
    await repo.setSignedIn(true);
    await repo.saveProfile(PROFILE);
    const session = valgusSquat();
    const record = await repo.createAssessment(session, extractFeatures(session));
    const first = await repo.getCurrentRoutine();
    expect(first?.sourceAssessmentId).toBe(record.id);

    await repo.saveProfile({ ...PROFILE, experienceLevel: 'regular' });
    const replanned = await repo.planRoutine(record.id);
    expect(replanned?.sourceAssessmentId).toBe(record.id);
    expect(replanned?.id).not.toBe(first?.id);
    expect((await repo.getCurrentRoutine())?.id).toBe(replanned?.id);
    // Deterministic per level: planning again for the same level gives the same routine.
    expect((await repo.planRoutine(record.id))?.id).toBe(replanned?.id);
  });

  it('deletes an assessment together with its capture session on this device', async () => {
    const removed: string[] = [];
    const local = new LocalRepository({ now: () => NOW, sessions: () => ({ remove: async (id: string) => void removed.push(id) }) });
    const session = valgusSquat();
    const record = await local.createAssessment(session, extractFeatures(session));
    await local.deleteAssessment(record.id);
    await expect(local.getAssessment(record.id)).rejects.toMatchObject({ status: 404 });
    expect(removed).toEqual([session.clientSessionId]);
    await local.close();
  });

  it('still deletes the assessment when the capture store cannot be reached', async () => {
    const local = new LocalRepository({ now: () => NOW, sessions: () => ({ remove: async () => Promise.reject(new Error('blocked')) }) });
    const session = valgusSquat();
    const record = await local.createAssessment(session, extractFeatures(session));
    await expect(local.deleteAssessment(record.id)).resolves.toBeUndefined();
    await expect(local.getAssessment(record.id)).rejects.toMatchObject({ status: 404 });
    await local.close();
  });

  it('compares with the baseline once one is set', async () => {
    const first = valgusSquat();
    const baseline = await repo.createAssessment(first, extractFeatures(first));
    await repo.setBaseline('squat', baseline.id);

    const second = synthesizeSession({ type: 'squat', reps: 6, seed: 1001, leadOutSec: 0.5 });
    const record = await repo.createAssessment(second, extractFeatures(second));
    expect(record.baselineComparison?.baselineAssessmentId).toBe(baseline.id);
    expect((await repo.listBaselines()).map((b) => b.assessmentId)).toEqual([baseline.id]);
  });

  it('exports everything as JSON, then deletes all MoveGuard data on the device', async () => {
    await repo.setSignedIn(true);
    await repo.saveProfile(PROFILE);
    const session = valgusSquat();
    await repo.createAssessment(session, extractFeatures(session));

    const exported = JSON.parse(await readBlob(await repo.exportData()));
    expect(exported.format).toBe('moveguard-export');
    expect(exported.storage).toBe('this-device-only');
    expect(exported.profile.displayName).toBe('Test athlete');
    expect(exported.assessments).toHaveLength(1);
    expect(exported.routines).toHaveLength(1);
    expect(exported.currentRoutineId).toBe(exported.routines[0].id);

    // Other agents' stores and preferences that must go (theme preference and foreign keys stay).
    const sessions = await openDB('moveguard-sessions', 1, { upgrade: (db) => void db.createObjectStore('sessions') });
    sessions.close();
    localStorage.setItem('mg-theme', 'dark');
    localStorage.setItem('mg-audio-settings', '{"muted":true}');
    localStorage.setItem('unrelated', 'keep');
    sessionStorage.setItem('mg-attribution', '{"utm_source":"x"}');

    await repo.deleteAllData();

    const names = (await indexedDB.databases()).map((d) => d.name);
    expect(names).not.toContain('moveguard-local');
    expect(names).not.toContain('moveguard-sessions');
    expect(localStorage.getItem('mg-theme')).toBe('dark');
    expect(localStorage.getItem('mg-audio-settings')).toBeNull();
    expect(localStorage.getItem('unrelated')).toBe('keep');
    expect(sessionStorage.getItem('mg-attribution')).toBeNull();
    expect(await repo.peek()).toEqual({ device: null, profile: null });

    // Starting again afterwards gives a fresh, empty profile.
    const me = await repo.getMe();
    expect(me.profile).toBeNull();
    expect((await repo.listAssessments()).items).toHaveLength(0);
  });

  it('reports local capabilities and refuses cloud-only features honestly', async () => {
    const caps = await repo.getCapabilities();
    expect(caps.riskModel.available).toBe(false);
    expect(caps.explanations.provider).toBe('template');
    expect(caps.tts.provider).toBeNull();
    await expect(repo.createPassport({} as never)).rejects.toBeInstanceOf(NotSupportedError);
    await expect(repo.listPassports()).rejects.toBeInstanceOf(NotSupportedError);
    await expect(repo.revokePassport('grant')).rejects.toBeInstanceOf(NotSupportedError);
    await expect(repo.revokeAllPassports()).rejects.toBeInstanceOf(NotSupportedError);
    await expect(repo.claimShared('token')).rejects.toBeInstanceOf(NotSupportedError);
    await expect(repo.synthesizeCue('cue', 'voice')).rejects.toBeInstanceOf(NotSupportedError);
  });

  it('rejects an invalid profile with a field-level validation error', async () => {
    await expect(repo.saveProfile({ ...PROFILE, displayName: '   ' })).rejects.toMatchObject({ status: 422, code: 'validation_error' });
  });
});
