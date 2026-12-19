/**
 * Onboarding logic without JSX: a short, skippable introduction in three screens (about, your activity, camera and
 * privacy) that saves a minimal profile the person can change later in Settings. The optional activity screen sets
 * the fields the routine planner uses (experience level) and the activities shown in a Risk Passport report.
 */
import type { ActivityContext, ExperienceLevel, UserProfile } from '@moveguard/core';
import { acceptanceNow } from '../../services/auth/consent';
import type { Attribution } from '../../services/data/attribution';
import {
  ACTIVITY_CONTEXTS,
  DEFAULT_REASSESSMENT_DAYS,
  EXPERIENCE_LEVELS,
  MAX_ACTIVITY_CONTEXTS,
  displayNameError,
  normalizeDisplayName,
} from '../../services/data/profile';

/** Used until the person chooses a name (Settings → Profile). */
export const DEFAULT_DISPLAY_NAME = 'Athlete';

/** The routine planner treats an unknown level as "new" (beginner progressions); onboarding keeps that explicit. */
export const DEFAULT_EXPERIENCE: ExperienceLevel = 'new';

/** Screens: 0 about MoveGuard, 1 your activity (optional), 2 camera and privacy. */
export const ONBOARDING_STEP_COUNT = 3;

const DRAFT_KEY = 'mg-onboarding';

export interface OnboardingDraft {
  step: number;
  name: string;
  activities: ActivityContext[];
  experience: ExperienceLevel;
}

export const EMPTY_DRAFT: Readonly<OnboardingDraft> = Object.freeze({ step: 0, name: '', activities: [], experience: DEFAULT_EXPERIENCE });

/** Known activities only, each once, in list order, at most MAX_ACTIVITY_CONTEXTS. */
export function cleanActivities(value: unknown): ActivityContext[] {
  if (!Array.isArray(value)) return [];
  return ACTIVITY_CONTEXTS.filter((a) => value.includes(a)).slice(0, MAX_ACTIVITY_CONTEXTS);
}

export function isExperienceLevel(value: unknown): value is ExperienceLevel {
  return typeof value === 'string' && (EXPERIENCE_LEVELS as readonly string[]).includes(value);
}

/** The typed name is optional: empty is fine, anything else must be a valid display name. */
export function optionalNameError(name: string): string | null {
  return normalizeDisplayName(name) ? displayNameError(name) : null;
}

/**
 * The profile saved when the person presses Start or Skip. Terms/Privacy acceptance is recorded now because the
 * notice and links are shown on every onboarding screen next to those buttons.
 */
export function buildOnboardingProfile(input: {
  existing: UserProfile | null;
  name: string;
  attribution: Attribution | null;
  now: Date;
  /** From the optional activity screen; when left out, the existing value or the default is kept. */
  activities?: readonly ActivityContext[];
  experience?: ExperienceLevel;
}): UserProfile {
  const { existing, attribution, now } = input;
  const name = normalizeDisplayName(input.name);
  const profile: UserProfile = {
    displayName: name || existing?.displayName || DEFAULT_DISPLAY_NAME,
    activityContexts: input.activities ? cleanActivities(input.activities) : (existing?.activityContexts ?? []),
    experienceLevel: input.experience ?? existing?.experienceLevel ?? DEFAULT_EXPERIENCE,
    units: existing?.units ?? 'metric',
    reassessmentIntervalDays: existing?.reassessmentIntervalDays ?? DEFAULT_REASSESSMENT_DAYS,
    consents: acceptanceNow(now),
    onboardingCompletedAt: now.toISOString(),
  };
  const attr = attribution ?? existing?.attribution;
  if (attr && Object.keys(attr).length) profile.attribution = { ...attr };
  return profile;
}

/** Resumable draft (this tab only). Anything unexpected falls back to the start and the defaults. */
export function readDraft(): OnboardingDraft {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      const { step, name, activities, experience } = parsed as Record<string, unknown>;
      return {
        step: typeof step === 'number' && Number.isInteger(step) && step >= 0 && step < ONBOARDING_STEP_COUNT ? step : 0,
        name: typeof name === 'string' ? name.slice(0, 200) : '',
        activities: cleanActivities(activities),
        experience: isExperienceLevel(experience) ? experience : DEFAULT_EXPERIENCE,
      };
    }
  } catch {
    // ignore: start from the beginning
  }
  return { ...EMPTY_DRAFT, activities: [] };
}

export function writeDraft(draft: OnboardingDraft): void {
  try {
    sessionStorage.setItem(DRAFT_KEY, JSON.stringify(draft));
  } catch {
    // Storage unavailable: the introduction simply starts again after a reload.
  }
}

export function clearDraft(): void {
  try {
    sessionStorage.removeItem(DRAFT_KEY);
  } catch {
    // ignore
  }
}
