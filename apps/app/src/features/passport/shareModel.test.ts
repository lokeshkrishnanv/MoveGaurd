import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@moveguard/core';
import { SAFE_MESSAGES } from '../../services/api/errors';
import { SHARE_MAX_ASSESSMENTS, passportCreateIssues } from '../../services/data/passportContract';
import { ApiError, OfflineError } from '../../services/data/types';
import { summary } from '../dashboard/testFixtures';
import {
  EXPIRY_OPTIONS,
  activeCount,
  assessmentExtras,
  classifyShareError,
  createProblemText,
  defaultShareDraft,
  extrasText,
  includedText,
  linkEnding,
  linkState,
  revokeProblemText,
  scopeText,
  shareLink,
  sharedDetails,
  toPassportCreate,
  toggleShared,
  validateShareDraft,
  waitText,
} from './shareModel';

const TOKEN = 'Zp0Q4n1mXc7yT2bV9kLw3sR8eJ5uH6gA0dF1iK4oP7a';

const profile: UserProfile = {
  displayName: 'Priya',
  activityContexts: ['running', 'gym'],
  experienceLevel: 'regular',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: '1', privacyVersion: '1', acceptedAt: '2026-12-01T12:00:00Z' },
};

const summaries = Array.from({ length: 12 }, (_, i) => summary({ id: `a${i}`, createdAt: new Date(Date.UTC(2026, 11, 19 - i)).toISOString() }));
const known = new Set(summaries.map((s) => s.id));

describe('share choices', () => {
  it('starts private: nothing chosen and no identifying details', () => {
    const draft = defaultShareDraft();
    expect(draft.assessmentIds).toEqual([]);
    expect(draft.include).toEqual({ displayName: false, activityContexts: false, experienceLevel: false, replay: false, painReported: false });
    expect(draft.label).toBe('');
    expect(EXPIRY_OPTIONS.map((o) => o.days)).toContain(draft.expiresInDays);
  });

  it('offers only expiries the API accepts (1 to 90 days)', () => {
    expect(EXPIRY_OPTIONS.length).toBeGreaterThan(1);
    for (const option of EXPIRY_OPTIONS) {
      expect(Number.isInteger(option.days)).toBe(true);
      expect(option.days).toBeGreaterThanOrEqual(1);
      expect(option.days).toBeLessThanOrEqual(90);
    }
  });

  it('never lets more than 10 assessments be chosen, and keeps the page order', () => {
    let selected: string[] = [];
    for (const s of summaries) selected = toggleShared(summaries, selected, s.id, true);
    expect(selected).toHaveLength(SHARE_MAX_ASSESSMENTS);
    expect(selected).toEqual(summaries.slice(0, 10).map((s) => s.id));
    selected = toggleShared(summaries, selected, 'a3', false);
    selected = toggleShared(summaries, selected, 'a11', true);
    expect(selected).toHaveLength(10);
    expect(selected.at(-1)).toBe('a11');
    expect(selected).not.toContain('a3');
  });

  it('asks for at least one assessment and a valid label before the confirmation', () => {
    expect(validateShareDraft(defaultShareDraft(), known)).toEqual({ assessmentIds: 'Choose at least one assessment to share.' });
    expect(validateShareDraft({ ...defaultShareDraft(), assessmentIds: ['gone'] }, known).assessmentIds).toBeDefined();
    expect(validateShareDraft({ ...defaultShareDraft(), assessmentIds: ['a1'], label: 'x'.repeat(61) }, known)).toEqual({
      label: 'Use at most 60 characters.',
    });
    expect(validateShareDraft({ ...defaultShareDraft(), assessmentIds: ['a1'], expiresInDays: 45 }, known)).toEqual({
      expiresInDays: 'Choose how long the link works.',
    });
    expect(validateShareDraft({ ...defaultShareDraft(), assessmentIds: ['a1'], label: '  Dr Lee  ' }, known)).toEqual({});
  });

  it('builds a request the API accepts: the chosen assessments only, never "all"', () => {
    const req = toPassportCreate({
      assessmentIds: ['a1', 'a2'],
      include: { displayName: true, activityContexts: false, experienceLevel: false },
      expiresInDays: 30,
      label: '  Dr Lee  ',
    });
    expect(req).toEqual({
      scope: 'selected',
      assessmentIds: ['a1', 'a2'],
      include: { displayName: true, activityContexts: false, experienceLevel: false, replay: false, painReported: false },
      expiresInDays: 30,
      label: 'Dr Lee',
    });
    const withExtras = toPassportCreate({ ...defaultShareDraft(), assessmentIds: ['a1'], include: { ...defaultShareDraft().include, replay: true } });
    expect(withExtras.include).toMatchObject({ replay: true, painReported: false });
    expect(passportCreateIssues(req)).toEqual([]);
    expect('label' in toPassportCreate({ ...defaultShareDraft(), assessmentIds: ['a1'], label: '   ' })).toBe(false);
  });
});

describe('what the confirmation lists', () => {
  it('shows the values of exactly the ticked identifying details', () => {
    expect(sharedDetails({ displayName: false, activityContexts: false, experienceLevel: false }, profile)).toEqual([]);
    expect(sharedDetails({ displayName: true, activityContexts: true, experienceLevel: false }, profile)).toEqual([
      { label: 'Name', value: 'Priya' },
      { label: 'Activities', value: 'Running, Gym training' },
    ]);
    expect(sharedDetails({ displayName: true, activityContexts: true, experienceLevel: true }, null)).toEqual([]);
  });

  it('lists the replay and the pain answer with the owner\'s choice in words', () => {
    expect(assessmentExtras({ displayName: false, activityContexts: false, experienceLevel: false })).toEqual([
      { label: 'Movement replay', value: 'Not included' },
      { label: 'Your answer about pain', value: 'Not included' },
    ]);
    expect(assessmentExtras({ displayName: false, activityContexts: false, experienceLevel: false, replay: true, painReported: true })).toEqual([
      { label: 'Movement replay', value: 'Included. Your tracked skeleton, never video.' },
      { label: 'Your answer about pain', value: 'Included' },
    ]);
    const none = { displayName: false, activityContexts: false, experienceLevel: false };
    expect(extrasText(none)).toBe('No movement replay or pain answer');
    expect(extrasText({ ...none, replay: true })).toBe('Movement replay included, pain answer not included');
    expect(extrasText({ ...none, painReported: true })).toBe('Pain answer included, movement replay not included');
    expect(extrasText({ ...none, replay: true, painReported: true })).toBe('Movement replay and pain answer included');
    expect(extrasText(undefined)).toBe('No movement replay or pain answer');
  });

  it('describes a link in words', () => {
    expect(includedText({ displayName: false, activityContexts: false, experienceLevel: false })).toBe('No identifying details');
    expect(includedText({ displayName: true, activityContexts: false, experienceLevel: true })).toBe('Name, experience level');
    expect(scopeText({ scope: 'selected', assessmentIds: ['a1'] })).toBe('1 assessment');
    expect(scopeText({ scope: 'all', assessmentIds: [] })).toBe('All assessments, including new ones');
  });

  it('gives every status a written label and counts only active links', () => {
    expect(linkState({ status: 'active', claimed: false })).toBe('waiting');
    expect(linkState({ status: 'active', claimed: true })).toBe('opened');
    expect(linkState({ status: 'revoked', claimed: true })).toBe('revoked');
    expect(linkState({ status: 'expired', claimed: false })).toBe('expired');
    expect(activeCount([{ status: 'active' }, { status: 'revoked' }, { status: 'expired' }, { status: 'active' }])).toBe(2);
  });
});

describe('the one-time link', () => {
  it('keeps the token in the fragment of an app link', () => {
    expect(shareLink(TOKEN, 'https://app.example.test/')).toBe(`https://app.example.test/shared#${TOKEN}`);
    expect(new URL(shareLink(TOKEN, 'https://app.example.test')).hash).toBe(`#${TOKEN}`);
    expect(linkEnding(TOKEN)).toBe(TOKEN.slice(-6));
  });

  it('refuses anything that is not a token', () => {
    expect(() => shareLink('short')).toThrow();
    expect(() => shareLink(`${TOKEN.slice(0, 42)}/`)).toThrow();
  });
});

describe('errors in plain words', () => {
  it('recognises each case the page explains', () => {
    expect(classifyShareError(new ApiError(403, 'email_verification_required', 'x'))).toEqual({ kind: 'verify_email' });
    expect(classifyShareError(new ApiError(401, 'reauth_required', 'x'))).toEqual({ kind: 'reauth' });
    expect(classifyShareError(new ApiError(429, 'rate_limited', 'x', undefined, 3600))).toEqual({ kind: 'rate_limited', retryAfterSec: 3600 });
    expect(classifyShareError(new ApiError(409, 'conflict', 'x'))).toEqual({ kind: 'cap' });
    expect(classifyShareError(new OfflineError())).toEqual({ kind: 'offline' });
    expect(classifyShareError(new OfflineError(SAFE_MESSAGES.timeout))).toEqual({ kind: 'timeout' });
    expect(classifyShareError(new ApiError(404, 'not_found', 'x'))).toEqual({ kind: 'not_found' });
    expect(
      classifyShareError(new ApiError(422, 'validation_error', 'x', undefined, undefined, [{ path: 'assessmentIds.0', issue: 'Unknown assessment.' }])),
    ).toEqual({ kind: 'unknown_assessment' });
    expect(classifyShareError(new Error('raw internals'))).toEqual({ kind: 'other', message: 'Something went wrong. Please try again.' });
  });

  it('says plainly that nothing was created', () => {
    for (const problem of [
      { kind: 'verify_email' },
      { kind: 'rate_limited', retryAfterSec: 7200 },
      { kind: 'cap' },
      { kind: 'offline' },
      { kind: 'session' },
      { kind: 'other', message: 'Something went wrong on our side. Please try again.' },
    ] as const) {
      expect(createProblemText(problem).body).toMatch(/not created|No link was created/);
    }
    expect(createProblemText({ kind: 'rate_limited', retryAfterSec: 7200 }).body).toContain('20 share links a day');
    expect(createProblemText({ kind: 'rate_limited', retryAfterSec: 7200 }).body).toContain('in about 2 hours');
    expect(createProblemText({ kind: 'rate_limited', retryAfterSec: 30 }).body).toContain('Wait a minute');
    expect(createProblemText({ kind: 'cap' }).body).toContain('20 active share links');
  });

  it('says plainly that nothing was revoked', () => {
    expect(revokeProblemText({ kind: 'offline' })).toBe(
      'The link was not revoked because MoveGuard could not be reached. It still works. Check your connection and try again.',
    );
    expect(revokeProblemText({ kind: 'offline' }, true)).toContain('Your links were not revoked');
    expect(revokeProblemText({ kind: 'timeout' })).toContain('not certain');
  });

  it('rounds waiting times up to whole minutes or hours', () => {
    expect(waitText(undefined)).toBeNull();
    expect(waitText(30)).toBe('in about 1 minute');
    expect(waitText(600)).toBe('in about 10 minutes');
    expect(waitText(3601)).toBe('in about 2 hours');
  });
});
