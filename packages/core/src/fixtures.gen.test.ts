/**
 * Parity fixtures (ANALYSIS_SPEC §14). Synthetic rig sessions with fixed seeds, packed with toSubmission.
 * `MG_WRITE_FIXTURES=1 npx vitest run packages/core/src/fixtures.gen.test.ts` rewrites them; otherwise this test
 * asserts the current TypeScript implementation reproduces packages/core/fixtures/<name>.expected.json exactly
 * (values rounded to 6 decimals) from <name>.submission.json.
 */
import { describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { AssessmentSubmission, ErrorTagId } from './types';
import type { SyntheticSessionSpec } from './rig/types';
import { synthesizeSession } from './rig/index';
import { ANALYSIS_VERSION, extractFeatures } from './analysis/features';
import { fromSubmission, toSubmission } from './analysis/submission';
import { scoreHeuristic } from './risk/heuristic';
import { THRESHOLDS_VERSION } from './risk/thresholds';

const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', 'fixtures');
const WRITE = process.env.MG_WRITE_FIXTURES === '1';
const MAX_BYTES = 1.25 * 1024 * 1024;

interface Scenario {
  name: string;
  spec: SyntheticSessionSpec;
  /** what the scenario must show, checked on every run */
  check: (e: Expected) => void;
}

interface Expected {
  meta: Record<string, unknown>;
  metrics: { id: string; side?: string; value: number | null; reason?: string }[];
  tracking: Record<string, unknown>;
  risk: { status: string; score?: number; category?: string; tagIds: ErrorTagId[]; tags: { id: ErrorTagId; side?: string; severity: number }[]; retakeReasons?: string[] };
}

const hasTag = (e: Expected, id: ErrorTagId, side?: string) => e.risk.tags.some((t) => t.id === id && (side === undefined || t.side === side));
const val = (e: Expected, id: string, side?: string) => e.metrics.find((m) => m.id === id && m.side === side)?.value ?? null;

const SCENARIOS: Scenario[] = [
  {
    name: 'squat_clean',
    spec: { type: 'squat', reps: 6, seed: 1001, leadOutSec: 0.5 },
    check: (e) => {
      expect(e.risk.status).toBe('scored');
      expect(hasTag(e, 'knee_valgus')).toBe(false);
    },
  },
  {
    name: 'squat_valgus_left',
    spec: { type: 'squat', reps: 6, seed: 1002, leadOutSec: 0.5, params: { kneeValgusL: 12 } },
    check: (e) => {
      expect(e.risk.status).toBe('scored');
      expect(hasTag(e, 'knee_valgus', 'left')).toBe(true);
      expect(hasTag(e, 'knee_valgus', 'right')).toBe(false);
    },
  },
  {
    name: 'squat_fatigue_drift',
    spec: { type: 'squat', reps: 6, seed: 1003, leadOutSec: 0.5, params: { fatigueDrift: 1 } },
    check: (e) => {
      // Six reps keep the file small; drift is clearly positive though below the tag threshold.
      expect(val(e, 'form_drift_knee_in')!).toBeGreaterThan(2);
      expect(val(e, 'form_drift_depth')!).toBeGreaterThan(0.03);
      expect(val(e, 'movement_consistency')!).toBeLessThan(85);
    },
  },
  {
    name: 'jump_soft',
    spec: { type: 'jump_landing', reps: 3, seed: 1004, leadOutSec: 0.5, params: { landingFlexion: 70 } },
    check: (e) => {
      expect(e.risk.status).toBe('scored');
      expect(hasTag(e, 'stiff_landing')).toBe(false);
      // v2: drift comes from the protocol's three landings (last landing minus the first).
      expect(val(e, 'form_drift_knee_in')).not.toBeNull();
      expect(val(e, 'form_drift_trunk')).not.toBeNull();
      expect(val(e, 'movement_consistency')).not.toBeNull();
    },
  },
  {
    name: 'jump_stiff_valgus_right',
    spec: { type: 'jump_landing', reps: 3, seed: 1005, leadOutSec: 0.5, params: { landingFlexion: 30, kneeValgusR: 14 } },
    check: (e) => {
      expect(hasTag(e, 'stiff_landing')).toBe(true);
      expect(hasTag(e, 'knee_valgus', 'right')).toBe(true);
      expect(val(e, 'knee_flexion_excursion', 'left')!).toBeLessThan(35);
    },
  },
  {
    name: 'single_leg_left_valgus',
    spec: { type: 'single_leg_squat', reps: 4, seed: 1006, leadOutSec: 0.5, params: { kneeValgusL: 15 } },
    check: (e) => {
      expect(hasTag(e, 'knee_valgus', 'left')).toBe(true);
      expect(val(e, 'knee_in_angle_peak', 'left')!).toBeGreaterThan(val(e, 'knee_in_angle_peak', 'right')! + 5);
      // Two reps per leg: too few for per-leg consistency (3) and drift (4); nothing is invented.
      for (const side of ['left', 'right']) {
        expect(e.metrics.find((m) => m.id === 'movement_consistency' && m.side === side)).toMatchObject({ value: null, reason: 'insufficient_reps' });
        expect(e.metrics.find((m) => m.id === 'form_drift_knee_in' && m.side === side)).toMatchObject({ value: null, reason: 'insufficient_reps' });
      }
    },
  },
  {
    // The protocol's five reps on one leg (all on the left, to stay within the size limit): per-leg consistency and
    // drift with blocks of the first two and last two reps; the right leg has no reps.
    name: 'single_leg_drift_left',
    spec: { type: 'single_leg_squat', reps: 5, seed: 1009, leadOutSec: 0.5, params: { stanceSide: 'left', fatigueDrift: 1, kneeValgusL: 4 } },
    check: (e) => {
      expect(e.risk.status).toBe('scored');
      expect(val(e, 'movement_consistency', 'left')).not.toBeNull();
      expect(val(e, 'form_drift_knee_in', 'left')!).toBeGreaterThan(0);
      expect(val(e, 'form_drift_depth', 'left')!).toBeGreaterThan(0.01);
      expect(val(e, 'form_drift_trunk', 'left')).not.toBeNull();
      for (const id of ['movement_consistency', 'form_drift_knee_in', 'form_drift_depth', 'form_drift_trunk']) {
        expect(e.metrics.find((m) => m.id === id && m.side === 'right')).toMatchObject({ value: null, reason: 'insufficient_reps' });
      }
      // Report-only for this type: no form_drift or inconsistent_movement tag.
      expect(hasTag(e, 'form_drift')).toBe(false);
      expect(hasTag(e, 'inconsistent_movement')).toBe(false);
    },
  },
  {
    name: 'running_overstride',
    spec: { type: 'running', reps: 16, seed: 1007, params: { overstride: 0.3 } },
    check: (e) => {
      expect(e.risk.status).toBe('scored');
      expect(val(e, 'cadence')!).toBeGreaterThan(165);
      expect(val(e, 'movement_consistency')!).toBeGreaterThan(80);
      // Symmetric rig gait with 0.30 LL overstride at the strike: both sides tagged, no step-time asymmetry tag.
      expect(hasTag(e, 'overstride', 'left')).toBe(true);
      expect(hasTag(e, 'overstride', 'right')).toBe(true);
      expect(hasTag(e, 'asymmetry')).toBe(false);
      expect(val(e, 'step_time_asymmetry')!).toBeLessThan(5);
    },
  },
  {
    name: 'low_confidence_dropouts',
    spec: { type: 'squat', reps: 6, seed: 1008, leadOutSec: 0.5, dropoutRate: 0.35, noise: 0.006 },
    check: (e) => {
      expect(e.risk.status).toBe('retake_required');
      expect(e.risk.score).toBeUndefined();
      expect(e.risk.retakeReasons).toContain('low_confidence');
    },
  },
];

const r6 = (v: number) => {
  const r = Math.round(v * 1e6) / 1e6;
  return Object.is(r, -0) ? 0 : r;
};

/** Deep copy with every number rounded to 6 decimals (undefined fields dropped, like JSON). */
function round6<T>(x: T): T {
  return JSON.parse(JSON.stringify(x, (_k, v) => (typeof v === 'number' ? r6(v) : v))) as T;
}

function expectedFor(name: string, spec: SyntheticSessionSpec, sub: AssessmentSubmission): Expected {
  const features = extractFeatures(fromSubmission(sub));
  const risk = scoreHeuristic(features);
  const out: Expected = {
    meta: {
      name,
      synthetic: true,
      note: 'Synthetic rig data for parity tests (not a real person). Regenerate with MG_WRITE_FIXTURES=1.',
      spec,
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
  };
  if (risk.score !== undefined) out.risk.score = risk.score;
  if (risk.category) out.risk.category = risk.category;
  if (risk.retakeReasons) out.risk.retakeReasons = risk.retakeReasons;
  return round6(out);
}

describe('parity fixtures', () => {
  for (const sc of SCENARIOS) {
    it(sc.name, () => {
      const subPath = join(DIR, `${sc.name}.submission.json`);
      const expPath = join(DIR, `${sc.name}.expected.json`);
      if (WRITE) {
        mkdirSync(DIR, { recursive: true });
        const sub = toSubmission(synthesizeSession(sc.spec), { decimals: 5 });
        const json = JSON.stringify(sub);
        writeFileSync(subPath, json + '\n');
        writeFileSync(expPath, JSON.stringify(expectedFor(sc.name, sc.spec, JSON.parse(json)), null, 2) + '\n');
      }
      expect(existsSync(subPath), `${subPath} missing: run with MG_WRITE_FIXTURES=1`).toBe(true);
      expect(statSync(subPath).size).toBeLessThan(MAX_BYTES);
      const sub = JSON.parse(readFileSync(subPath, 'utf8')) as AssessmentSubmission;
      const stored = JSON.parse(readFileSync(expPath, 'utf8')) as Expected;
      const now = expectedFor(sc.name, sc.spec, sub);
      expect(now.metrics).toEqual(stored.metrics);
      expect(now.tracking).toEqual(stored.tracking);
      expect(now.risk).toEqual(stored.risk);
      sc.check(stored);
    });
  }
});
