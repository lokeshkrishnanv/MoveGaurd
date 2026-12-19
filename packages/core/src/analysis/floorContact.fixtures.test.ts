/**
 * Parity fixtures for the floor-contact rules of analysis v3 (ANALYSIS_SPEC §6, §14, §15 notes 11–12), in the same
 * format as src/fixtures.gen.test.ts, which cannot express these recordings as one rig spec (jumps in place are
 * spliced from a jump session; squats with jumps are a jump session recorded as a squat).
 * `MG_WRITE_FIXTURES=1 npx vitest run packages/core/src/analysis/floorContact.fixtures.test.ts` rewrites them;
 * otherwise this test checks the TypeScript implementation still reproduces them exactly (6 decimals). Each expected
 * file also lists every segmented rep's validity and invalid reason (`reps`), so a port can compare segmentation.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AssessmentSubmission, RecordedSession } from '../types';
import { synthesizeSession } from '../rig/index';
import { CLIP_TIMING } from '../rig/clips';
import { scoreHeuristic } from '../risk/heuristic';
import { THRESHOLDS_VERSION } from '../risk/thresholds';
import { ANALYSIS_VERSION, extractFeatures } from './features';
import { fromSubmission, toSubmission } from './submission';
import { SCENARIO_LEAD_IN_SEC, jumpsAsSquats, jumpsInPlace, liftFeet } from './testScenarios';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'fixtures');
const WRITE = process.env.MG_WRITE_FIXTURES === '1';
const MAX_BYTES = 1.25 * 1024 * 1024;

interface Expected {
  meta: Record<string, unknown>;
  metrics: { id: string; side?: string; value: number | null; reason?: string; perRep?: (number | null)[] }[];
  tracking: Record<string, unknown>;
  risk: { status: string; score?: number; category?: string; tagIds: string[]; tags: { id: string; side?: string; severity: number }[]; retakeReasons?: string[] };
  reps: { valid: boolean; invalidReason?: string }[];
}

interface Scenario {
  name: string;
  /** how the recording was built (informational) */
  recipe: Record<string, unknown>;
  build: () => RecordedSession;
  check: (e: Expected) => void;
}

const metric = (e: Expected, id: string, side?: string) => e.metrics.find((m) => m.id === id && m.side === side);

const squatShift = (): RecordedSession => {
  const base = synthesizeSession({ type: 'squat', reps: 6, seed: 1013, leadOutSec: 0.5, noise: 0.001 });
  // The standing phase between reps 3 and 4; 0.09 leg lengths of the synthetic body in normalised image units.
  return liftFeet(base, (SCENARIO_LEAD_IN_SEC + 3 * CLIP_TIMING.squat.repSec) * 1000, (0.09 * extractFeatures(base).scale!.legLengthPx) / base.video.height);
};

const SCENARIOS: Scenario[] = [
  {
    name: 'jump_in_place_rebound',
    recipe: { scenario: 'jumpsInPlace', reps: 4, seed: 1010, holdSec: 0.4, params: { kneeValgusR: 6 } },
    build: () => jumpsInPlace({ reps: 4, seed: 1010, holdSec: 0.4, params: { kneeValgusR: 6 } }),
    check: (e) => {
      // Take-off about 0.7 s after each landing: valid in v3 (landing window on the ground), rejected in v2.
      expect(e.reps.map((r) => r.valid)).toEqual([true, true, true, true]);
      expect(e.risk.status).toBe('scored');
      expect(metric(e, 'time_to_stabilize')!.perRep!.slice(0, 3)).toEqual([null, null, null]);
    },
  },
  {
    name: 'jump_in_place_too_quick',
    recipe: { scenario: 'jumpsInPlace', reps: 4, seed: 1011, holdSec: 0.1 },
    build: () => jumpsInPlace({ reps: 4, seed: 1011, holdSec: 0.1 }),
    check: (e) => {
      expect(e.reps.map((r) => r.invalidReason ?? 'valid')).toEqual(['next_jump_too_soon', 'next_jump_too_soon', 'next_jump_too_soon', 'valid']);
      expect(e.tracking.validReps).toBe(1);
    },
  },
  {
    name: 'squat_jumping',
    recipe: { scenario: 'jumpsAsSquats', reps: 3, seed: 1012 },
    build: () => jumpsAsSquats(3, 1012),
    check: (e) => {
      expect(e.reps.length).toBeGreaterThanOrEqual(3);
      expect(e.reps.every((r) => r.invalidReason === 'left_floor')).toBe(true);
      expect(e.risk.status).toBe('retake_required');
      expect(e.risk.retakeReasons).toContain('no_valid_reps');
    },
  },
  {
    name: 'squat_position_shift',
    recipe: { scenario: 'liftFeet', base: { type: 'squat', reps: 6, seed: 1013, leadOutSec: 0.5, noise: 0.001 }, atRep: 3, liftLL: 0.09 },
    build: squatShift,
    check: (e) => {
      // Feet 0.09 LL higher from mid-set on: not a flight under the two-sided floor rule, so every rep stays valid.
      expect(e.reps.map((r) => r.valid)).toEqual([true, true, true, true, true, true]);
      expect(e.risk.status).toBe('scored');
    },
  },
];

const r6 = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};
const round6 = <T>(x: T): T => JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === 'number' ? r6(v) : v))) as T;

function expectedFor(sc: Scenario, sub: AssessmentSubmission): Expected {
  const features = extractFeatures(fromSubmission(sub));
  const risk = scoreHeuristic(features);
  const out: Expected = {
    meta: {
      name: sc.name,
      synthetic: true,
      note: 'Synthetic rig data for parity tests (not a real person). Regenerate with MG_WRITE_FIXTURES=1.',
      recipe: sc.recipe,
      analysisVersion: ANALYSIS_VERSION,
      thresholdsVersion: THRESHOLDS_VERSION,
    },
    metrics: features.metrics,
    tracking: features.tracking as unknown as Record<string, unknown>,
    risk: {
      status: risk.status,
      tagIds: [...new Set(risk.tags.map((t) => t.id))].sort(),
      tags: risk.tags.map((t) => ({ id: t.id, ...(t.side ? { side: t.side } : {}), severity: t.severity })),
    },
    reps: features.reps.map((r) => ({ valid: r.valid, ...(r.invalidReason ? { invalidReason: r.invalidReason } : {}) })),
  };
  if (risk.score !== undefined) out.risk.score = risk.score;
  if (risk.category) out.risk.category = risk.category;
  if (risk.retakeReasons) out.risk.retakeReasons = risk.retakeReasons;
  return round6(out);
}

describe('floor-contact parity fixtures (analysis v3)', () => {
  for (const sc of SCENARIOS) {
    it(sc.name, () => {
      const subPath = join(DIR, `${sc.name}.submission.json`);
      const expPath = join(DIR, `${sc.name}.expected.json`);
      if (WRITE) {
        const json = JSON.stringify(toSubmission(sc.build(), { decimals: 5 }));
        writeFileSync(subPath, json + '\n');
        writeFileSync(expPath, JSON.stringify(expectedFor(sc, JSON.parse(json) as AssessmentSubmission), null, 2) + '\n');
      }
      expect(existsSync(subPath), `${subPath} missing: run with MG_WRITE_FIXTURES=1`).toBe(true);
      expect(statSync(subPath).size).toBeLessThan(MAX_BYTES);
      const sub = JSON.parse(readFileSync(subPath, 'utf8')) as AssessmentSubmission;
      const stored = JSON.parse(readFileSync(expPath, 'utf8')) as Expected;
      const now = expectedFor(sc, sub);
      expect(now.metrics).toEqual(stored.metrics);
      expect(now.tracking).toEqual(stored.tracking);
      expect(now.risk).toEqual(stored.risk);
      expect(now.reps).toEqual(stored.reps);
      sc.check(stored);
    });
  }
});
