import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { extractFeatures, synthesizeSession, type ExperienceLevel, type PlannerInput } from '@moveguard/core';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { LocalRepository } from '../../services/data/local/LocalRepository';
import { validateProfile } from '../../services/data/profile';
import { buildOnboardingProfile, DEFAULT_DISPLAY_NAME, optionalNameError, readDraft, writeDraft } from './onboardingProfile';

const NOW = new Date('2026-12-15T08:00:00.000Z');

// The real planner, with its input recorded.
const planner = vi.hoisted(() => ({ levels: [] as (string | undefined)[] }));
vi.mock('@moveguard/core', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@moveguard/core')>();
  return {
    ...actual,
    planRoutine: (input: PlannerInput) => {
      planner.levels.push(input.experienceLevel);
      return actual.planRoutine(input);
    },
  };
});

beforeEach(() => sessionStorage.clear());

describe('onboarding profile', () => {
  it('saves a valid minimal profile with the default name when skipped', () => {
    const profile = buildOnboardingProfile({ existing: null, name: '   ', attribution: null, now: NOW });
    expect(profile.displayName).toBe(DEFAULT_DISPLAY_NAME);
    expect(profile.experienceLevel).toBe('new');
    expect(profile.activityContexts).toEqual([]);
    expect(profile.onboardingCompletedAt).toBe(NOW.toISOString());
    expect(profile.consents).toEqual({ termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: NOW.toISOString() });
    expect(profile.attribution).toBeUndefined();
    expect(validateProfile(profile)).toEqual([]);
  });

  it('uses the typed name and includes attribution once', () => {
    const profile = buildOnboardingProfile({ existing: null, name: '  Sam   Lee ', attribution: { utm_source: 'landing' }, now: NOW });
    expect(profile.displayName).toBe('Sam Lee');
    expect(profile.attribution).toEqual({ utm_source: 'landing' });
    expect(validateProfile(profile)).toEqual([]);
  });

  it('keeps the choices from the activity screen, cleaned to the allowed values', () => {
    const profile = buildOnboardingProfile({
      existing: null,
      name: 'Sam',
      attribution: null,
      now: NOW,
      activities: ['gym', 'running', 'gym'],
      experience: 'competitive',
    });
    expect(profile.experienceLevel).toBe('competitive');
    expect(profile.activityContexts).toEqual(['running', 'gym']);
    expect(validateProfile(profile)).toEqual([]);
  });

  it('treats the name as optional but validates it when given', () => {
    expect(optionalNameError('')).toBeNull();
    expect(optionalNameError('Sam')).toBeNull();
    expect(optionalNameError('x'.repeat(61))).toMatch(/60 characters/);
  });
});

describe('onboarding draft', () => {
  it('resumes all three screens and the activity choices', () => {
    writeDraft({ step: 2, name: 'Sam', activities: ['dance'], experience: 'regular' });
    expect(readDraft()).toEqual({ step: 2, name: 'Sam', activities: ['dance'], experience: 'regular' });
  });

  it('falls back to safe values for anything unexpected', () => {
    sessionStorage.setItem('mg-onboarding', JSON.stringify({ step: 7, name: 5, activities: ['skydiving', 'running', 'running'], experience: 'pro' }));
    expect(readDraft()).toEqual({ step: 0, name: '', activities: ['running'], experience: 'new' });
    sessionStorage.setItem('mg-onboarding', JSON.stringify({ step: 1.5 }));
    expect(readDraft().step).toBe(0);
    sessionStorage.setItem('mg-onboarding', '{not json');
    expect(readDraft()).toEqual({ step: 0, name: '', activities: [], experience: 'new' });
  });
});

describe('the chosen experience level reaches the routine planner', () => {
  it('plans the first routine with the level chosen during onboarding', async () => {
    for (const experience of ['competitive', 'regular', 'new'] as ExperienceLevel[]) {
      globalThis.indexedDB = new IDBFactory();
      planner.levels.length = 0;
      const repo = new LocalRepository({ now: () => NOW });
      await repo.setSignedIn(true);
      await repo.saveProfile(buildOnboardingProfile({ existing: null, name: 'Sam', attribution: null, now: NOW, activities: ['running'], experience }));
      const session = synthesizeSession({ type: 'squat', reps: 6, seed: 1002, leadOutSec: 0.5, params: { kneeValgusL: 12 } });
      await repo.createAssessment(session, extractFeatures(session));
      expect(await repo.getCurrentRoutine()).not.toBeNull();
      expect(planner.levels).toEqual([experience]);
      await repo.close();
    }
  });
});
