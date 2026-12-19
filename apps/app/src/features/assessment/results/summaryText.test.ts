import { describe, expect, it } from 'vitest';
import { synthesizeSession, type SyntheticSessionSpec } from '@moveguard/core';
import { processSessionOnDevice } from '../../../services/data/local/pipeline';
import { buildSummaryText } from './summaryText';

function recordFor(spec: SyntheticSessionSpec, id: string, painReported = false) {
  const session = { ...synthesizeSession(spec), clientSessionId: `test-${id}`, painReported };
  return processSessionOnDevice(session, null, { id, now: new Date('2026-12-15T09:00:00Z'), baseline: null }).record;
}

describe('copy summary text', () => {
  it('summarises a scored assessment with its patterns and next steps, without identifiers', () => {
    const record = recordFor({ type: 'squat', reps: 6, seed: 1002, leadOutSec: 0.5, params: { kneeValgusL: 12 } }, 'a1');
    const text = buildSummaryText(record);
    expect(text).toMatch(/^MoveGuard squat assessment, /);
    expect(text).toMatch(/Movement screening score: \d+ of 100/);
    expect(text).toContain('not an injury probability or a diagnosis');
    expect(text).toContain(record.explanation.summary);
    if (record.risk.tags.length) expect(text).toContain('Patterns seen:');
    for (const s of record.explanation.nextSteps) expect(text).toContain(s);
    expect(text).not.toContain(record.id);
    expect(text).not.toContain(record.clientSessionId);
  });

  it('says when a recording was not scored, and repeats the pain advice', () => {
    const lowConfidence = recordFor({ type: 'squat', reps: 6, seed: 1008, leadOutSec: 0.5, dropoutRate: 0.35, noise: 0.006 }, 'a2', true);
    const text = buildSummaryText(lowConfidence);
    if (lowConfidence.risk.status !== 'scored') expect(text).toContain('Not scored');
    expect(text).toContain('Pain was reported before this assessment');
  });
});
