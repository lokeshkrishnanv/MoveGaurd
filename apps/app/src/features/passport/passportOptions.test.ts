import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@moveguard/core';
import { clearMoveGuardStorage } from '../../services/data/deviceData';
import { assemblePassportReport } from '../../services/data/report';
import { record } from '../dashboard/testFixtures';
import {
  REPORT_OPTIONS_KEY,
  applyIncludeFlags,
  defaultReportRequest,
  isRequestReady,
  loadReportRequest,
  sanitizeReportRequest,
  saveReportRequest,
} from './passportOptions';

const profile: UserProfile = {
  displayName: 'Priya',
  activityContexts: ['running', 'gym'],
  experienceLevel: 'regular',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: '1', privacyVersion: '1', acceptedAt: '2026-12-01T12:00:00Z' },
};

const records = [record({ id: 'a1', createdAt: '2026-12-01T12:00:00Z', score: 40 }), record({ id: 'a2', createdAt: '2026-12-05T12:00:00Z', score: 35 })];

function memoryStorage() {
  const map = new Map<string, string>();
  return { getItem: (k: string) => map.get(k) ?? null, setItem: (k: string, v: string) => void map.set(k, v), map };
}

describe('passport include flags', () => {
  it('leaves every identifying field out by default', () => {
    const req = defaultReportRequest();
    expect(req).toEqual({ scope: 'all', assessmentIds: [], include: { displayName: false, activityContexts: false, experienceLevel: false } });
    const report = assemblePassportReport({ records, profile, include: req.include, logs: [], now: new Date('2026-12-15T12:00:00Z') });
    expect(report.subject).toEqual({});
    expect(JSON.stringify(applyIncludeFlags(report, req.include))).not.toContain('Priya');
  });

  it('includes only the fields that were ticked', () => {
    const include = { displayName: true, activityContexts: false, experienceLevel: true };
    const report = assemblePassportReport({ records, profile, include, logs: [], now: new Date('2026-12-15T12:00:00Z') });
    expect(applyIncludeFlags(report, include).subject).toEqual({ displayName: 'Priya', experienceLevel: 'regular' });
  });

  it('strips unticked fields even if a data source returned them', () => {
    const full = assemblePassportReport({
      records,
      profile,
      include: { displayName: true, activityContexts: true, experienceLevel: true },
      logs: [],
      now: new Date('2026-12-15T12:00:00Z'),
    });
    expect(applyIncludeFlags(full, { displayName: false, activityContexts: true, experienceLevel: false }).subject).toEqual({
      activityContexts: ['running', 'gym'],
    });
    expect(applyIncludeFlags(full, defaultReportRequest().include).subject).toEqual({});
  });

  it('only accepts an explicit true from untrusted input', () => {
    const req = sanitizeReportRequest({ scope: 'selected', assessmentIds: ['a1', 'a1', 'bad id!', 7], include: { displayName: 'yes', experienceLevel: 1, activityContexts: true } });
    expect(req).toEqual({ scope: 'selected', assessmentIds: ['a1'], include: { displayName: false, activityContexts: true, experienceLevel: false } });
    expect(sanitizeReportRequest({ scope: 'everything' })).toBeNull();
    expect(sanitizeReportRequest(null)).toBeNull();
    expect(sanitizeReportRequest({ scope: 'all', assessmentIds: ['a1'] })?.assessmentIds).toEqual([]);
  });

  it('needs at least one assessment for a selected report', () => {
    expect(isRequestReady({ ...defaultReportRequest(), scope: 'selected' })).toBe(false);
    expect(isRequestReady({ ...defaultReportRequest(), scope: 'selected', assessmentIds: ['a1'] })).toBe(true);
    expect(isRequestReady(defaultReportRequest())).toBe(true);
  });

  it('round-trips options through session storage without personal data', () => {
    const storage = memoryStorage();
    saveReportRequest({ scope: 'selected', assessmentIds: ['a2'], include: { displayName: true, activityContexts: false, experienceLevel: false } }, storage);
    expect(storage.map.get(REPORT_OPTIONS_KEY)).not.toContain('Priya');
    expect(loadReportRequest(storage)).toEqual({
      scope: 'selected',
      assessmentIds: ['a2'],
      include: { displayName: true, activityContexts: false, experienceLevel: false },
    });
    storage.setItem(REPORT_OPTIONS_KEY, '{not json');
    expect(loadReportRequest(storage)).toBeNull();
  });

  it('is removed by "Delete all my data" (an mg- key)', () => {
    saveReportRequest({ scope: 'selected', assessmentIds: ['a1'], include: { displayName: true, activityContexts: false, experienceLevel: false } }, sessionStorage);
    expect(sessionStorage.getItem(REPORT_OPTIONS_KEY)).not.toBeNull();
    clearMoveGuardStorage(sessionStorage);
    expect(sessionStorage.getItem(REPORT_OPTIONS_KEY)).toBeNull();
  });
});
