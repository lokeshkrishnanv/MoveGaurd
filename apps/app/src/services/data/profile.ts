/** Profile constraints shared by forms and both repositories (docs/API.md "Profile"). */
import type { ActivityContext, ExperienceLevel, UserProfile } from '@moveguard/core';
import type { ApiErrorDetail } from './types';

export const ACTIVITY_CONTEXTS: readonly ActivityContext[] = [
  'running',
  'team_sport',
  'court_sport',
  'gym',
  'dance',
  'general_fitness',
  'returning_to_activity',
];
export const EXPERIENCE_LEVELS: readonly ExperienceLevel[] = ['new', 'regular', 'competitive'];
export const DISPLAY_NAME_MAX = 60;
export const MAX_ACTIVITY_CONTEXTS = 5;
export const REASSESSMENT_MIN_DAYS = 7;
export const REASSESSMENT_MAX_DAYS = 90;
export const DEFAULT_REASSESSMENT_DAYS = 28;
export const UTM_KEYS = ['utm_source', 'utm_medium', 'utm_campaign', 'utm_term', 'utm_content'] as const;
export type UtmKey = (typeof UTM_KEYS)[number];

// Control characters and bidi overrides are removed from names (they can spoof how text is displayed).
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARS = /[\u0000-\u001f\u007f-\u009f‎‏‪-‮⁦-⁩]/g;

/** Trims, removes control characters and collapses internal whitespace. */
export function normalizeDisplayName(raw: string): string {
  return raw.replace(UNSAFE_CHARS, '').replace(/\s+/g, ' ').trim();
}

export function displayNameError(name: string): string | null {
  const value = normalizeDisplayName(name);
  if (!value) return 'Enter the name you would like us to use.';
  if (value.length > DISPLAY_NAME_MAX) return `Use ${DISPLAY_NAME_MAX} characters or fewer.`;
  return null;
}

const isIso = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));

/** Returns problems (empty when valid). Messages are safe to show. */
export function validateProfile(p: UserProfile): ApiErrorDetail[] {
  const issues: ApiErrorDetail[] = [];
  const nameIssue = typeof p.displayName === 'string' ? displayNameError(p.displayName) : 'A name is required.';
  if (nameIssue) issues.push({ path: 'displayName', issue: nameIssue });
  if (!Array.isArray(p.activityContexts) || p.activityContexts.length > MAX_ACTIVITY_CONTEXTS || p.activityContexts.some((c) => !ACTIVITY_CONTEXTS.includes(c))) {
    issues.push({ path: 'activityContexts', issue: `Choose up to ${MAX_ACTIVITY_CONTEXTS} activities from the list.` });
  } else if (new Set(p.activityContexts).size !== p.activityContexts.length) {
    issues.push({ path: 'activityContexts', issue: 'Each activity can be chosen once.' });
  }
  if (!EXPERIENCE_LEVELS.includes(p.experienceLevel)) issues.push({ path: 'experienceLevel', issue: 'Choose an experience level.' });
  if (p.units !== 'metric' && p.units !== 'imperial') issues.push({ path: 'units', issue: 'Choose metric or imperial units.' });
  if (!Number.isInteger(p.reassessmentIntervalDays) || p.reassessmentIntervalDays < REASSESSMENT_MIN_DAYS || p.reassessmentIntervalDays > REASSESSMENT_MAX_DAYS) {
    issues.push({ path: 'reassessmentIntervalDays', issue: `Choose between ${REASSESSMENT_MIN_DAYS} and ${REASSESSMENT_MAX_DAYS} days.` });
  }
  const c = p.consents;
  if (!c || !c.termsVersion || !c.privacyVersion || !isIso(c.acceptedAt)) issues.push({ path: 'consents', issue: 'Terms and privacy consent is missing.' });
  if (p.onboardingCompletedAt !== undefined && !isIso(p.onboardingCompletedAt)) issues.push({ path: 'onboardingCompletedAt', issue: 'Invalid date.' });
  if (p.attribution !== undefined) {
    const entries = Object.entries(p.attribution);
    if (entries.length > UTM_KEYS.length || entries.some(([k, v]) => !(UTM_KEYS as readonly string[]).includes(k) || typeof v !== 'string' || v.length > 100)) {
      issues.push({ path: 'attribution', issue: 'Attribution data is not valid.' });
    }
  }
  return issues;
}
