/**
 * Risk Passport sharing: the API's limits (docs/API.md "Risk Passport (owner)", services/api/app/schemas/requests.py
 * and config.py) and the exact request body the app sends. The cloud repository checks every share request here
 * first, so the app never sends one the API would reject.
 */
import type { PassportCreate, PassportGrant } from '@moveguard/core';
import { ApiError, type ApiErrorDetail } from './types';

/** `assessmentIds`: 1 to 10 when `scope` is "selected". */
export const SHARE_MAX_ASSESSMENTS = 10;
/** `expiresInDays`: a whole number of days from 1 to 90. */
export const SHARE_MIN_DAYS = 1;
export const SHARE_MAX_DAYS = 90;
/** `label`: optional, one line of plain text, at most 60 characters once surrounding spaces are removed. */
export const SHARE_LABEL_MAX = 60;
/** Server defaults: active links per owner (`PASSPORT_MAX_ACTIVE`; beyond it 409 `conflict`). */
export const SHARE_MAX_ACTIVE = 20;
/** Links kept per owner (`PASSPORT_MAX_STORED`), and how long ended ones are kept (`PASSPORT_RETENTION_DAYS`). */
export const SHARE_MAX_KEPT = 50;
export const SHARE_RETENTION_DAYS = 30;
/** POST /v1/passports: at most 20 a day per user (429 `rate_limited` with Retry-After). */
export const SHARE_DAILY_LIMIT = 20;
/** GET /v1/passports: `limit` 1 to 50, default 50. */
export const SHARE_LIST_PAGE_MAX = 50;
/** One-time tokens: 32 random bytes in base64url, 43 characters. */
export const SHARE_TOKEN_PATTERN = /^[A-Za-z0-9_-]{43}$/;

const ID_PATTERN = /^[A-Za-z0-9_-]{1,64}$/;
/**
 * Characters the API refuses in single-line text (control characters, U+2028 and U+2029). C1 controls are refused
 * here too: the server would strip a trailing U+0085 as whitespace and could then find the label empty.
 */
const NOT_PLAIN_LINE = /[\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/** Counts characters the way the API does (code points, so an emoji counts once). */
export function characterCount(text: string): number {
  return Array.from(text).length;
}

/** What is wrong with a share label, in plain words (null when it is fine; an empty label is left out). */
export function labelIssue(label: string): string | null {
  const trimmed = label.trim();
  if (NOT_PLAIN_LINE.test(trimmed)) return 'Use one line of plain text.';
  if (characterCount(trimmed) > SHARE_LABEL_MAX) return `Use at most ${SHARE_LABEL_MAX} characters.`;
  return null;
}

const isBoolean = (value: unknown): value is boolean => typeof value === 'boolean';
const isOptionalBoolean = (value: unknown): boolean => value === undefined || typeof value === 'boolean';

/** Field problems the API would report for this share request (empty when it would accept it). */
export function passportCreateIssues(input: PassportCreate): ApiErrorDetail[] {
  const issues: ApiErrorDetail[] = [];
  if (input.scope !== 'selected' && input.scope !== 'all') {
    issues.push({ path: 'scope', issue: 'Choose what to share.' });
  }
  if (input.scope === 'selected') {
    const ids: unknown[] = Array.isArray(input.assessmentIds) ? input.assessmentIds : [];
    if (ids.length < 1 || ids.length > SHARE_MAX_ASSESSMENTS) {
      issues.push({ path: 'assessmentIds', issue: `Choose between 1 and ${SHARE_MAX_ASSESSMENTS} assessments to share.` });
    } else if (new Set(ids).size !== ids.length) {
      issues.push({ path: 'assessmentIds', issue: 'Choose each assessment only once.' });
    } else {
      ids.forEach((id, index) => {
        if (typeof id !== 'string' || !ID_PATTERN.test(id)) issues.push({ path: `assessmentIds.${index}`, issue: 'Unknown assessment.' });
      });
    }
  }
  const days = input.expiresInDays;
  if (!Number.isInteger(days) || days < SHARE_MIN_DAYS || days > SHARE_MAX_DAYS) {
    issues.push({ path: 'expiresInDays', issue: `Choose between ${SHARE_MIN_DAYS} and ${SHARE_MAX_DAYS} days.` });
  }
  const include = input.include as Partial<Record<keyof PassportCreate['include'], unknown>> | undefined;
  if (!include || !isBoolean(include.displayName) || !isBoolean(include.activityContexts) || !isBoolean(include.experienceLevel)) {
    issues.push({ path: 'include', issue: 'Choose which identifying details to include.' });
  } else if (!isOptionalBoolean(include.replay) || !isOptionalBoolean(include.painReported)) {
    issues.push({ path: 'include', issue: 'Choose whether the movement replay and the pain answer are shared.' });
  }
  if (input.label !== undefined) {
    const problem = typeof input.label === 'string' ? labelIssue(input.label) : 'Use one line of plain text.';
    if (problem) issues.push({ path: 'label', issue: problem });
  }
  return issues;
}

/**
 * The body for POST /v1/passports: only the documented fields (the API refuses unknown ones), the selection only
 * for scope "selected", every include flag as an explicit boolean (the movement replay and the pain answer are off
 * unless they are `true`), and the label trimmed or left out when empty. Input the API would reject throws a 422
 * `validation_error` ApiError here, before anything is sent.
 */
export function passportCreateBody(input: PassportCreate): PassportCreate {
  const issues = passportCreateIssues(input);
  if (issues.length > 0) throw new ApiError(422, 'validation_error', issues[0].issue, undefined, undefined, issues);
  const label = input.label?.trim();
  return {
    scope: input.scope,
    assessmentIds: input.scope === 'selected' ? [...input.assessmentIds] : [],
    include: {
      displayName: input.include.displayName,
      activityContexts: input.include.activityContexts,
      experienceLevel: input.include.experienceLevel,
      replay: input.include.replay === true,
      painReported: input.include.painReported === true,
    },
    expiresInDays: input.expiresInDays,
    ...(label ? { label } : {}),
  };
}

/** Listings never carry a token; one is dropped anyway, so a list can never show a link a second time. */
export function withoutToken(grant: PassportGrant): PassportGrant {
  if (!('token' in grant)) return grant;
  const copy: PassportGrant = { ...grant };
  delete copy.token;
  return copy;
}
