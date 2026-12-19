/** Test-only builders for the clinician pages. Not imported by production code. */
import type { ClinicianAssessment, ClinicianReview, MeResponse, PassportReport } from '@moveguard/core';
import { PRIVACY_VERSION, TERMS_VERSION } from '../../config';
import { createSnapshotStore, type AuthController } from '../../services/auth';

export const GRANT_ID = 'f'.repeat(64);

/** A shared squat as the API returns it to a clinician by default (no replay, no pain answer). */
export function sharedAssessment(overrides: Partial<ClinicianAssessment> = {}): ClinicianAssessment {
  return {
    id: 'a1',
    type: 'squat',
    view: 'frontal',
    createdAt: '2026-12-18T09:30:00.000Z',
    status: 'completed',
    features: {
      analysisVersion: 'analysis-v1',
      assessmentType: 'squat',
      view: 'frontal',
      metrics: [
        { id: 'knee_in_angle_peak', side: 'left', value: 14.2, unit: 'deg' },
        { id: 'knee_in_angle_peak', side: 'right', value: 6.1, unit: 'deg' },
        { id: 'squat_depth', value: 0.31, unit: 'll' },
        { id: 'trunk_lateral_lean_peak', value: null, unit: 'deg', reason: 'insufficient_tracking' },
      ],
      tracking: {
        frameCount: 300,
        durationMs: 10_000,
        validFrameRatio: 0.96,
        meanVisibility: 0.9,
        lowerLimbVisibility: 0.92,
        longestGapMs: 120,
        jitter: 0.008,
        detectedView: 'frontal',
        viewScore: 1,
        validReps: 5,
        requiredReps: 5,
        confidence: 0.86,
        confidenceLevel: 'high',
      },
    },
    risk: {
      status: 'scored',
      score: 46,
      category: 'moderate',
      confidence: 0.86,
      confidenceLevel: 'high',
      tags: [{ id: 'knee_valgus', side: 'left', severity: 0.55, metricIds: ['knee_in_angle_peak'] }],
      source: 'heuristic-dev',
      limitations: ['Development heuristic, not clinically validated.'],
    },
    explanation: {
      source: 'template',
      summary: 'Your squat assessment scored 46 out of 100 on the development screening scale, in the moderate range.',
      observations: [{ tagId: 'knee_valgus', side: 'left', text: 'Your left knee moved inward at the bottom of the squat (14°).' }],
      disclaimer: 'Screening indicator only. Not a diagnosis.',
    },
    ...overrides,
  };
}

export function review(overrides: Partial<ClinicianReview> = {}): ClinicianReview {
  return {
    id: 'r1',
    assessmentId: 'a1',
    createdAt: '2026-12-19T10:00:00.000Z',
    decision: 'agree',
    rationale: 'Knee control looked fine on the replay.',
    reviewerLabel: 'Your physiotherapist',
    ...overrides,
  };
}

/** The report of a share with two squats and a jump landing. */
export function sharedReport(overrides: Partial<PassportReport> = {}): PassportReport {
  const item = (id: string, createdAt: string, score: number, left: number): PassportReport['assessments'][number] => ({
    id,
    type: 'squat',
    view: 'frontal',
    createdAt,
    risk: { status: 'scored', score, category: 'moderate', confidence: 0.86, confidenceLevel: 'high', source: 'heuristic-dev', limitations: [] },
    keyMeasurements: [
      { id: 'knee_in_angle_peak', side: 'left', value: left, unit: 'deg' },
      { id: 'knee_in_angle_peak', side: 'right', value: 6, unit: 'deg' },
    ],
    tags: [{ id: 'knee_valgus', label: 'Knee moving inward', side: 'left' }],
    explanationSummary: 'One movement pattern stood out.',
  });
  return {
    generatedAt: '2026-12-19T10:00:00.000Z',
    subject: { displayName: 'Sam Runner' },
    assessments: [
      item('a2', '2026-12-18T09:30:00.000Z', 38, 9),
      item('a1', '2026-12-04T09:30:00.000Z', 52, 15),
      {
        id: 'j1',
        type: 'jump_landing',
        view: 'frontal',
        createdAt: '2026-12-10T09:30:00.000Z',
        risk: { status: 'scored', score: 30, category: 'low', confidence: 0.8, confidenceLevel: 'high', source: 'heuristic-dev', limitations: [] },
        keyMeasurements: [],
        tags: [],
        explanationSummary: '',
      },
    ],
    progress: { byType: [] },
    routines: { completedSessions: 4, lastCompletedAt: '2026-12-17T08:00:00.000Z' },
    reviews: [],
    notice: 'Screening summary. Not a diagnosis.',
    ...overrides,
  };
}

/** Auth controller for a signed-in clinician (verified or not) or a device-only person. */
export function authFor(kind: 'verified' | 'unverified' | 'athlete' | 'local'): AuthController {
  const clinician = kind === 'verified' || kind === 'unverified';
  const me: MeResponse = {
    uid: 'user-1',
    email: kind === 'local' ? null : 'person@example.test',
    emailVerified: kind !== 'local',
    role: clinician ? 'clinician' : 'athlete',
    clinicianVerified: kind === 'verified',
    profile: {
      displayName: 'Person',
      activityContexts: [],
      experienceLevel: 'new',
      units: 'metric',
      reassessmentIntervalDays: 28,
      consents: { termsVersion: TERMS_VERSION, privacyVersion: PRIVACY_VERSION, acceptedAt: '2026-12-01T00:00:00.000Z' },
      onboardingCompletedAt: '2026-12-01T00:00:00.000Z',
    },
  };
  const store = createSnapshotStore({
    status: 'signed_in',
    me,
    user: {
      uid: me.uid,
      email: me.email,
      displayName: 'Person',
      emailVerified: me.emailVerified,
      isLocal: kind === 'local',
      role: me.role,
      clinicianVerified: me.clinicianVerified,
    },
    meError: null,
    initError: null,
    consent: null,
  });
  const noop = async () => undefined;
  return {
    mode: kind === 'local' ? 'local' : 'cloud',
    getSnapshot: store.get,
    subscribe: store.subscribe,
    start: () => () => undefined,
    refreshMe: noop,
    applyProfile: () => undefined,
    signIn: noop,
    signUp: noop,
    startLocalProfile: noop,
    signOut: noop,
    sendPasswordReset: noop,
    reauthenticate: noop,
    getIdToken: async () => 'id-token',
    sendVerificationEmail: noop,
  };
}
