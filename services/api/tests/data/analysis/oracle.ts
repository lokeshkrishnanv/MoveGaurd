/**
 * TypeScript oracle for services/api/tests/test_parity_analysis_variants.py. It analyses submission files with the
 * TypeScript core (fromSubmission, extractFeatures, buildReplay, compareToBaseline) and writes the raw results as
 * JSON; the Python side rounds and summarises them into ts_oracle.json. Not part of any build: run it through
 *
 *   cd services/api && .venv/Scripts/python -m tests.test_parity_analysis_variants --regenerate
 *
 * which bundles this file with the repository's rolldown and runs it with node.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { compareToBaseline } from '../../../../../packages/core/src/analysis/baseline';
import { extractFeatures } from '../../../../../packages/core/src/analysis/features';
import { buildReplay } from '../../../../../packages/core/src/analysis/replay';
import { fromSubmission } from '../../../../../packages/core/src/analysis/submission';
import type { FeatureSet } from '../../../../../packages/core/src/types';

interface Job {
  cases: { name: string; path: string }[];
  comparisons: { current: string; baseline: string; currentScore?: number; baselineScore?: number }[];
}

const [jobPath, outPath] = process.argv.slice(2);
const job = JSON.parse(readFileSync(jobPath!, 'utf8')) as Job;
const features: Record<string, FeatureSet> = {};
const cases: Record<string, unknown> = {};
for (const c of job.cases) {
  const session = fromSubmission(JSON.parse(readFileSync(c.path, 'utf8')));
  const f = extractFeatures(session);
  features[c.name] = f;
  cases[c.name] = { features: f, replay: buildReplay(session, f) };
}
const comparisons = job.comparisons.map((p) => ({
  ...p,
  result: compareToBaseline(features[p.current]!, p.currentScore, {
    assessmentId: `baseline-${p.baseline}`,
    date: '2026-12-01T09:00:00.000Z',
    features: features[p.baseline]!,
    score: p.baselineScore,
  }),
}));
writeFileSync(outPath!, JSON.stringify({ cases, comparisons }));
