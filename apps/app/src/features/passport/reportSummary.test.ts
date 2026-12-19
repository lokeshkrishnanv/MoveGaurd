import { describe, expect, it } from 'vitest';
import type { UserProfile } from '@moveguard/core';
import { assemblePassportReport } from '../../services/data/report';
import { record } from '../dashboard/testFixtures';
import { NO_IDENTIFYING_FIELDS } from './passportOptions';
import { reportSummaryText } from './reportSummary';

const profile: UserProfile = {
  displayName: 'Priya',
  activityContexts: ['running', 'gym'],
  experienceLevel: 'regular',
  units: 'metric',
  reassessmentIntervalDays: 28,
  consents: { termsVersion: '1', privacyVersion: '1', acceptedAt: '2026-12-01T12:00:00Z' },
};

const records = [record({ id: 'rec-a1', createdAt: '2026-12-01T12:00:00Z', score: 40 }), record({ id: 'rec-a2', createdAt: '2026-12-05T12:00:00Z', score: 35 })];
const now = new Date('2026-12-19T09:00:00Z');

describe('Copy report summary', () => {
  it('lists the assessments with the score source and leaves out who the person is by default', () => {
    const text = reportSummaryText(assemblePassportReport({ records, profile, include: { ...NO_IDENTIFYING_FIELDS }, logs: [], now }));
    expect(text).toMatch(/^MoveGuard Risk Passport: movement screening summary, not a diagnosis/);
    expect(text).toContain('2 assessments, newest first:');
    expect(text).toContain('score 35, Moderate (Development heuristic (not validated)), confidence high');
    expect(text.indexOf('score 35')).toBeLessThan(text.indexOf('score 40'));
    expect(text).not.toContain('Priya');
    expect(text).not.toMatch(/Running|Trains regularly/);
    expect(text).not.toContain('rec-a1'); // no record ids
  });

  it('includes identifying details only when they were ticked', () => {
    const text = reportSummaryText(
      assemblePassportReport({ records, profile, include: { displayName: true, activityContexts: true, experienceLevel: false }, logs: [], now }),
    );
    expect(text).toContain('Name: Priya');
    expect(text).toContain('Activities: Running, Gym training');
    expect(text).not.toContain('Experience level');
  });
});
