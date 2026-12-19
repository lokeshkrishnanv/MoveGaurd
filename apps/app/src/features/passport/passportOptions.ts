/**
 * Risk Passport report options: what goes into the report. Identifying fields are off by default and only an
 * explicit `true` turns them on. Options travel to /passport/report through route state or sessionStorage
 * (assessment ids and flags only, never personal data).
 */
import type { PassportCreate, PassportInclude, PassportReport } from '@moveguard/core';

export type ReportRequest = Pick<PassportCreate, 'scope' | 'assessmentIds' | 'include'>;

/** Starts with `mg-` so "Delete all my data" removes it with the rest (services/data/deviceData). */
export const REPORT_OPTIONS_KEY = 'mg-passport-report-options';
export const MAX_SELECTED_ASSESSMENTS = 100;
const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;

export const NO_IDENTIFYING_FIELDS: Readonly<PassportInclude> = Object.freeze({
  displayName: false,
  activityContexts: false,
  experienceLevel: false,
});

export function defaultReportRequest(): ReportRequest {
  return { scope: 'all', assessmentIds: [], include: { ...NO_IDENTIFYING_FIELDS } };
}

/** Validates untrusted input (route state, sessionStorage). Anything unexpected falls back to the safe default. */
export function sanitizeReportRequest(value: unknown): ReportRequest | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  if (v.scope !== 'all' && v.scope !== 'selected') return null;
  const include = (v.include && typeof v.include === 'object' ? v.include : {}) as Record<string, unknown>;
  const ids = Array.isArray(v.assessmentIds)
    ? [...new Set(v.assessmentIds.filter((id): id is string => typeof id === 'string' && ID_PATTERN.test(id)))].slice(0, MAX_SELECTED_ASSESSMENTS)
    : [];
  return {
    scope: v.scope,
    assessmentIds: v.scope === 'selected' ? ids : [],
    include: {
      displayName: include.displayName === true,
      activityContexts: include.activityContexts === true,
      experienceLevel: include.experienceLevel === true,
    },
  };
}

/** A selected-scope request needs at least one assessment. */
export function isRequestReady(req: ReportRequest): boolean {
  return req.scope === 'all' || req.assessmentIds.length > 0;
}

export function saveReportRequest(req: ReportRequest, storage: Pick<Storage, 'setItem'> | null = safeSession()): void {
  try {
    storage?.setItem(REPORT_OPTIONS_KEY, JSON.stringify(req));
  } catch {
    // Storage may be full or disabled; route state still carries the options.
  }
}

export function loadReportRequest(storage: Pick<Storage, 'getItem'> | null = safeSession()): ReportRequest | null {
  try {
    const raw = storage?.getItem(REPORT_OPTIONS_KEY);
    return raw ? sanitizeReportRequest(JSON.parse(raw)) : null;
  } catch {
    return null;
  }
}

function safeSession(): Storage | null {
  try {
    return typeof window !== 'undefined' ? window.sessionStorage : null;
  } catch {
    return null;
  }
}

/**
 * Defensive filter applied to every report before it is shown or downloaded: subject fields the person did not
 * tick are removed even if a data source returned them.
 */
export function applyIncludeFlags(report: PassportReport, include: PassportInclude): PassportReport {
  const subject: PassportReport['subject'] = {};
  if (include.displayName === true && report.subject.displayName) subject.displayName = report.subject.displayName;
  if (include.activityContexts === true && report.subject.activityContexts) subject.activityContexts = [...report.subject.activityContexts];
  if (include.experienceLevel === true && report.subject.experienceLevel) subject.experienceLevel = report.subject.experienceLevel;
  return { ...report, subject };
}

export function reportFileName(now: Date = new Date()): string {
  return `moveguard-passport-${now.toISOString().slice(0, 10)}.json`;
}

/** JSON download of exactly the report that is shown. */
export function reportBlob(report: PassportReport): Blob {
  return new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' });
}
