/**
 * Onboarding logic without JSX. Submission scope: a short, skippable introduction that saves a minimal profile
 * (default display name, conservative experience level) the person can change later in Settings.
 */
import type { UserProfile } from '@moveguard/core';
import { acceptanceNow } from '../../services/auth/consent';
import type { Attribution } from '../../services/data/attribution';
import { DEFAULT_REASSESSMENT_DAYS, displayNameError, normalizeDisplayName } from '../../services/data/profile';

/** Used until the person chooses a name (Settings → Profile). */
export const DEFAULT_DISPLAY_NAME = 'Athlete';

const DRAFT_KEY = 'mg-onboarding';

export interface OnboardingDraft {
  step: number;
  name: string;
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
}): UserProfile {
  const { existing, attribution, now } = input;
  const name = normalizeDisplayName(input.name);
  const profile: UserProfile = {
    displayName: name || existing?.displayName || DEFAULT_DISPLAY_NAME,
    activityContexts: existing?.activityContexts ?? [],
    // The routine planner treats an unknown level as "new" (beginner progressions); keep that explicit.
    experienceLevel: existing?.experienceLevel ?? 'new',
    units: existing?.units ?? 'metric',
    reassessmentIntervalDays: existing?.reassessmentIntervalDays ?? DEFAULT_REASSESSMENT_DAYS,
    consents: acceptanceNow(now),
    onboardingCompletedAt: now.toISOString(),
  };
  const attr = attribution ?? existing?.attribution;
  if (attr && Object.keys(attr).length) profile.attribution = { ...attr };
  return profile;
}

/** Resumable draft (this tab only). */
export function readDraft(): OnboardingDraft {
  try {
    const raw = sessionStorage.getItem(DRAFT_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === 'object') {
      const { step, name } = parsed as Record<string, unknown>;
      return {
        step: step === 1 ? 1 : 0,
        name: typeof name === 'string' ? name.slice(0, 200) : '',
      };
    }
  } catch {
    // ignore: start from the beginning
  }
  return { step: 0, name: '' };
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
