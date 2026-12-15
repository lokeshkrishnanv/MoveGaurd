// @vitest-environment node
/**
 * The AI functions are self-contained (no workspace imports at deploy time), so they carry copies of core enums,
 * labels, value formatting and library data. These checks fail when the copies drift from @moveguard/core.
 */
import { describe, expect, it } from 'vitest';
import {
  formatMetricValue as coreFormat,
  listExercises,
  metricLabel,
  type AssessmentType,
  type ErrorTagId,
  type MetricId,
  type MetricUnit,
  type RiskCategory,
} from '@moveguard/core';
import {
  ASSESSMENT_TYPES,
  ERROR_TAG_IDS,
  METRIC_IDS,
  METRIC_LABELS,
  METRIC_UNITS,
  RISK_CATEGORIES,
  formatMetricValue,
  type AssessmentTypeWire,
  type ErrorTagIdWire,
  type MetricIdWire,
  type MetricUnitWire,
} from '../../../api/_lib/catalog';
import { EXERCISES } from '../../../api/_lib/ai-data.generated';
import { DEFAULT_VOICES } from '../../../api/_lib/env';

type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
// Compile-time: these fail `tsc` if a union gains or loses a member on either side.
const unionChecks: [
  Same<AssessmentTypeWire, AssessmentType>,
  Same<ErrorTagIdWire, ErrorTagId>,
  Same<MetricIdWire, MetricId>,
  Same<MetricUnitWire, MetricUnit>,
  Same<(typeof RISK_CATEGORIES)[number], RiskCategory>,
] = [true, true, true, true, true];

const scriptUrl = (name: string): string => new URL(`../../../../../scripts/${name}`, import.meta.url).href;

describe('AI function data stays in sync with @moveguard/core', () => {
  it('has the same enums', () => {
    expect(unionChecks.every(Boolean)).toBe(true);
    expect(new Set(ASSESSMENT_TYPES).size).toBe(ASSESSMENT_TYPES.length);
    expect(new Set(ERROR_TAG_IDS).size).toBe(ERROR_TAG_IDS.length);
    expect(new Set(METRIC_UNITS).size).toBe(METRIC_UNITS.length);
  });

  it('uses the same metric labels and value formatting as the results page', () => {
    for (const id of METRIC_IDS) expect(METRIC_LABELS[id]).toBe(metricLabel(id as MetricId));
    const samples = [14.27, -0.004, 0.4512, 168.4, 1.105, 0];
    for (const unit of METRIC_UNITS) for (const v of samples) expect(formatMetricValue(v, unit)).toBe(coreFormat(v, unit as MetricUnit));
    expect(formatMetricValue(null, 'deg')).toBe(coreFormat(null, 'deg'));
  });

  it('embeds the current exercise library (run node scripts/build-ai-data.mjs if this fails)', async () => {
    const core = listExercises().map((e) => ({ id: e.id, name: e.name })).sort((a, b) => a.id.localeCompare(b.id));
    expect(EXERCISES.map((e) => ({ id: e.id, name: e.name })).sort((a, b) => a.id.localeCompare(b.id))).toEqual(core);
    const mod = (await import(/* @vite-ignore */ scriptUrl('build-ai-data.mjs'))) as { buildAiData(o: { check: boolean }): boolean };
    expect(mod.buildAiData({ check: true })).toBe(true);
  });

  it('uses the same default voices as the voice pack', async () => {
    const mod = (await import(/* @vite-ignore */ scriptUrl('generate-voice-cues.mjs'))) as { DEFAULT_PACK_VOICES: { voiceId: string }[] };
    expect(mod.DEFAULT_PACK_VOICES.map((v) => v.voiceId)).toEqual(DEFAULT_VOICES.map((v) => v.id));
  });
});
