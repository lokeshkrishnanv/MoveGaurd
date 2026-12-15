/**
 * Developer simulation scenarios (QA only; this module is reachable only from /dev/simulate, which exists only in
 * builds with VITE_DEV_TOOLS=true). Fixed seeds match the parity fixtures in packages/core/src/fixtures.gen.test.ts,
 * so each scenario's outcome is known in advance.
 */
import { synthesizeSession, type RecordedSession, type SessionCheckpoint, type SyntheticSessionSpec } from '@moveguard/core';

export interface SimScenario {
  id: string;
  label: string;
  expectation: string;
  spec: SyntheticSessionSpec;
}

export const SIM_SCENARIOS: readonly SimScenario[] = [
  {
    id: 'squat-valgus-left',
    label: 'Squat: left knee moves inward',
    expectation: 'Scored, knee-in pattern on the left side.',
    spec: { type: 'squat', reps: 6, seed: 1002, leadOutSec: 0.5, params: { kneeValgusL: 12 } },
  },
  {
    id: 'squat-clean',
    label: 'Squat: even, controlled reps',
    expectation: 'Scored, no patterns above the thresholds.',
    spec: { type: 'squat', reps: 6, seed: 1001, leadOutSec: 0.5 },
  },
  {
    id: 'jump-stiff-valgus-right',
    label: 'Jump landing: stiff, right knee inward',
    expectation: 'Scored, stiff landing and knee-in patterns.',
    spec: { type: 'jump_landing', reps: 3, seed: 1005, leadOutSec: 0.5, params: { landingFlexion: 30, kneeValgusR: 14 } },
  },
  {
    id: 'jump-soft',
    label: 'Jump landing: soft landings',
    expectation: 'Scored, few or no patterns.',
    spec: { type: 'jump_landing', reps: 3, seed: 1004, leadOutSec: 0.5, params: { landingFlexion: 70 } },
  },
  {
    id: 'single-leg-valgus-left',
    label: 'Single-leg squat: left knee inward',
    expectation: 'Scored, knee-in pattern on the left side.',
    spec: { type: 'single_leg_squat', reps: 4, seed: 1006, leadOutSec: 0.5, params: { kneeValgusL: 15 } },
  },
  {
    id: 'running-overstride',
    label: 'Running: overstriding',
    expectation: 'Scored, overstride pattern on both sides.',
    spec: { type: 'running', reps: 16, seed: 1007, params: { overstride: 0.3 } },
  },
  {
    id: 'squat-low-confidence',
    label: 'Squat: poor tracking (dropouts and noise)',
    expectation: 'Retake required because tracking confidence is low.',
    spec: { type: 'squat', reps: 6, seed: 1008, leadOutSec: 0.5, dropoutRate: 0.35, noise: 0.006 },
  },
];

export const SIM_PREFIX = 'sim-';

/** Builds a checkpoint ready for processing from a scenario (synthetic data, clearly marked by the `sim-` id). */
export function buildSimCheckpoint(scenario: SimScenario, opts: { painReported: boolean; now?: Date }): SessionCheckpoint {
  const now = opts.now ?? new Date();
  const synthetic = synthesizeSession(scenario.spec);
  const lastT = synthetic.frames.length ? synthetic.frames[synthetic.frames.length - 1]!.t : 0;
  const startedAt = new Date(now.getTime() - Math.round(lastT)).toISOString();
  const clientSessionId = `${SIM_PREFIX}${scenario.id}-${now.getTime().toString(36)}`;
  const session: RecordedSession = {
    ...synthetic,
    clientSessionId,
    startedAt,
    completedAt: now.toISOString(),
    painReported: opts.painReported,
  };
  return {
    clientSessionId,
    type: session.type,
    protocolVersion: session.protocolVersion,
    status: 'processing',
    startedAt,
    updatedAt: now.toISOString(),
    completedRepCount: session.reps.filter((r) => r.valid).length,
    session,
  };
}
