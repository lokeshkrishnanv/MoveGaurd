// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseCoachRequest, COACH_LIMITS } from '../../../api/_lib/coach-input';
import { readJsonBody } from '../../../api/_lib/http';
import { sampleAssessment } from './api-fixtures';

describe('coach request validation', () => {
  it('accepts a valid explain request and rebuilds it from known fields only', () => {
    const res = parseCoachRequest({ mode: 'explain', assessment: { ...sampleAssessment(), name: 'Alex', id: 'abc' }, extra: 1 });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.mode).toBe('explain');
    expect(JSON.stringify(res.value)).not.toContain('Alex');
    expect(JSON.stringify(res.value)).not.toContain('"id":"abc"');
  });

  it('accepts ask with a cleaned question and history', () => {
    const res = parseCoachRequest({
      mode: 'ask',
      assessment: sampleAssessment(),
      question: '  Why does   knee alignment matter?\u0007 ',
      history: [
        { role: 'user', text: 'Hi' },
        { role: 'coach', text: 'Hello.' },
      ],
    });
    expect(res.ok).toBe(true);
    if (res.ok && res.value.mode === 'ask') {
      expect(res.value.question).toBe('Why does knee alignment matter?');
      expect(res.value.history).toHaveLength(2);
    }
  });

  it.each([
    ['bad mode', { mode: 'chat' }],
    ['bad type', { assessment: { ...sampleAssessment(), type: 'deadlift' } }],
    ['bad view', { assessment: { ...sampleAssessment(), view: 'top' } }],
    ['unknown tag', { assessment: { ...sampleAssessment(), tags: [{ id: 'acl_tear', severity: 0.5 }] } }],
    ['severity out of range', { assessment: { ...sampleAssessment(), tags: [{ id: 'knee_valgus', severity: 3 }] } }],
    ['metric out of range', { assessment: { ...sampleAssessment(), metrics: [{ id: 'cadence', value: 5000, unit: 'spm' }] } }],
    ['NaN metric', { assessment: { ...sampleAssessment(), metrics: [{ id: 'cadence', value: 'NaN', unit: 'spm' }] } }],
    ['bad unit', { assessment: { ...sampleAssessment(), metrics: [{ id: 'cadence', value: 160, unit: 'mph' }] } }],
    ['score out of range', { assessment: { ...sampleAssessment(), risk: { ...sampleAssessment().risk, score: 140 } } }],
    ['painReported missing', { assessment: { ...sampleAssessment(), painReported: 'yes' } }],
    ['too many tags', { assessment: { ...sampleAssessment(), tags: Array.from({ length: 13 }, () => ({ id: 'knee_valgus', severity: 0.1 })) } }],
  ])('rejects %s', (_label, patch) => {
    const res = parseCoachRequest({ mode: 'explain', assessment: sampleAssessment(), ...patch });
    expect(res.ok).toBe(false);
  });

  it('enforces question length and history turn limits', () => {
    const base = { mode: 'ask', assessment: sampleAssessment() };
    expect(parseCoachRequest({ ...base, question: 'x'.repeat(COACH_LIMITS.questionChars + 1) }).ok).toBe(false);
    expect(parseCoachRequest({ ...base, question: '   ' }).ok).toBe(false);
    const turns = Array.from({ length: 7 }, (_, i) => ({ role: i % 2 ? 'coach' : 'user', text: 'ok' }));
    expect(parseCoachRequest({ ...base, question: 'Why?', history: turns }).ok).toBe(false);
    expect(parseCoachRequest({ ...base, question: 'Why?', history: turns.slice(0, 6) }).ok).toBe(true);
    expect(parseCoachRequest({ ...base, question: 'Why?', history: [{ role: 'system', text: 'x' }] }).ok).toBe(false);
  });

  it('drops unknown routine exercise ids but rejects malformed ones', () => {
    const ok = parseCoachRequest({ mode: 'explain', assessment: { ...sampleAssessment(), routineExerciseIds: ['clamshell', 'made_up', 'clamshell'] } });
    expect(ok.ok && ok.value.assessment.routineExerciseIds).toEqual(['clamshell']);
    expect(parseCoachRequest({ mode: 'explain', assessment: { ...sampleAssessment(), routineExerciseIds: ['DROP TABLE'] } }).ok).toBe(false);
  });

  it('caps the body size at 20 KB and requires JSON', async () => {
    const big = new Request('https://x.test/api/coach', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ pad: 'x'.repeat(COACH_LIMITS.bodyBytes) }),
    });
    const r1 = await readJsonBody(big, COACH_LIMITS.bodyBytes);
    expect(r1.ok).toBe(false);
    if (!r1.ok) expect(r1.response.status).toBe(413);

    const text = new Request('https://x.test/api/coach', { method: 'POST', headers: { 'content-type': 'text/plain' }, body: 'hi' });
    const r2 = await readJsonBody(text, COACH_LIMITS.bodyBytes);
    expect(!r2.ok && r2.response.status).toBe(415);

    const broken = new Request('https://x.test/api/coach', { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{nope' });
    const r3 = await readJsonBody(broken, COACH_LIMITS.bodyBytes);
    expect(!r3.ok && r3.response.status).toBe(400);
  });
});
