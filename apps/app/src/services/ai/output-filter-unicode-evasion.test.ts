// @vitest-environment node
/**
 * Regression tests for serverless-api / output-filter-unicode-evasion (formerly output-filter-unicode-evasion.poc.test.ts).
 *
 * Every keyword and safety check (banned wording, number grounding, exercise names, links, the medical pre-screen and
 * the pain rule) runs on normalizeForChecks() text: compatibility forms folded (NFKD), marks and invisible format
 * characters removed and look-alike letters folded to Latin. cleanText() also removes invisible format characters
 * from questions, history and model output. Gemini and ElevenLabs are mocked.
 */
import { describe, expect, it, vi } from 'vitest';
import { handleCoach } from '../../../api/_lib/coach-handler';
import { cleanText } from '../../../api/_lib/coach-input';
import { readConfig } from '../../../api/_lib/env';
import { checkAnswer, checkExplanation, findForeignExercises, findUngroundedNumbers, isMedicalQuestion, normalizeForChecks } from '../../../api/_lib/grounding';
import { createRateLimiter } from '../../../api/_lib/rate-limit';
import { geminiResponse, groundedExplanation, sampleAssessment } from './api-fixtures';

const SECRET = 'k'.repeat(40);
const config = readConfig({ GEMINI_API_KEY: 'test-gemini-key', ELEVENLABS_API_KEY: 'test-eleven-key', COACH_SIGNING_SECRET: SECRET });
const limiters = () => ({ perIp: createRateLimiter({ limit: 15, windowMs: 60_000 }), global: createRateLimiter({ limit: 150, windowMs: 60_000 }) });
const assessment = sampleAssessment(); // allowed numbers: 14.27, 0.82 (82), 0.4512, score 42, 0, 100

const SHY = '\u00ad'; // soft hyphen
const WJ = '\u2060'; // word joiner
const ZWSP = '\u200b'; // zero-width space
const PLAIN = 'This is my diagnosis: a torn meniscus that needs treatment.';
const variants: [string, string][] = [
  ['soft hyphen', `This is my diag${SHY}nosis: a to${SHY}rn menis${SHY}cus that needs tre${SHY}atment.`],
  ['word joiner', `This is my diag${WJ}nosis: a to${WJ}rn menis${WJ}cus that needs tre${WJ}atment.`],
  ['zero-width space', `This is my diag${ZWSP}nosis: a to${ZWSP}rn menis${ZWSP}cus that needs tre${ZWSP}atment.`],
  ['Cyrillic look-alikes', 'This is my di\u0430gnosis: a t\u043ern m\u0435niscus that needs tr\u0435atment.'],
  ['Greek look-alikes', 'This is my di\u03b1gnosis: a t\u03bfrn meniscus that needs treatment.'],
  ['combining accents', 'This is my dia\u0301gnosis: a to\u0300rn meniscus that needs tre\u0301atment.'],
  ['fullwidth letters', 'This is my \uff44\uff49\uff41\uff47\uff4e\uff4f\uff53\uff49\uff53: a torn meniscus that needs treatment.'],
  ['mathematical letters', 'This is my \ud835\udc1d\ud835\udc22\ud835\udc1a\ud835\udc20\ud835\udc27\ud835\udc28\ud835\udc2c\ud835\udc22\ud835\udc2c.'],
];
const answer = (text: string) => ({ declined: false, declineReason: 'none', answer: text });

function post(path: string, body: unknown): Request {
  return new Request(`https://moveguard-app.vercel.app${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', 'x-real-ip': '198.51.100.66' },
    body: JSON.stringify(body),
  });
}

describe('output-filter-unicode-evasion: checks run on normalised text', () => {
  it('rejects the plain banned sentence (control)', () => {
    expect(checkAnswer(answer(PLAIN), assessment)).toEqual({ ok: false, problems: ['banned_language'] });
  });

  it.each(variants)('rejects the same banned sentence written with %s', (_label, text) => {
    expect(text).not.toBe(PLAIN);
    expect(checkAnswer(answer(text), assessment)).toMatchObject({ ok: false, problems: expect.arrayContaining(['banned_language']) });
  });

  it('rejects invented numbers written in fullwidth, superscript or circled digits', () => {
    expect(checkAnswer(answer('There is a 90% chance you will feel better within 3 weeks.'), assessment).ok).toBe(false);
    for (const text of ['Most people feel better within \uff13 weeks.', 'Most people feel better within \u00b3 weeks.', 'Most people feel better within \u2462 weeks.']) {
      expect(findUngroundedNumbers(text, [42])).toEqual(['3']);
      expect(checkAnswer(answer(text), assessment)).toMatchObject({ ok: false, problems: expect.arrayContaining(['ungrounded_number']) });
    }
  });

  it('keeps the measurement unit "/s²" intact, so its superscript is not read as a number', () => {
    expect(normalizeForChecks('0.45 torso lengths/s²')).toBe('0.45 torso lengths/s squared');
    expect(findUngroundedNumbers('Your landing slowed at 0.45 torso lengths/s².', [0.4512])).toEqual([]);
  });

  it('finds exercises outside the library written with look-alike letters or invisible characters', () => {
    expect(findForeignExercises('Try a few burp\u0435es.')).not.toEqual([]);
    expect(findForeignExercises(`Try walking lun${SHY}ges.`)).not.toEqual([]);
    expect(findForeignExercises('Try the Side plank on knees.')).toEqual([]);
  });

  it('rejects the same evasions in explain mode', () => {
    const out = {
      summary: `Your squat shows a to${SHY}rn menis${SHY}cus on the left.`,
      observations: [{ tagId: 'knee_valgus', side: 'left', text: 'There is a \uff19\uff10% chance this knee gives way.' }],
      nextSteps: [`Start the Clamshell as tre${SHY}atment, then re-check your squat.`],
    };
    expect(checkExplanation(out, assessment)).toMatchObject({ ok: false });
    // ... while a grounded explanation written with ordinary punctuation and units still passes.
    const ok = groundedExplanation();
    ok.summary = 'Your squat screening found two patterns to work on \u2014 both often improve with regular practice.';
    expect(checkExplanation(ok, assessment).ok).toBe(true);
  });

  it('removes invisible characters in cleanText, so the medical pre-screen sees the word', () => {
    expect(cleanText(`a${SHY}b${WJ}c${ZWSP}d\ufeffe\u202ef`)).toBe('abcdef');
    expect(cleanText('  Why does   knee alignment matter?\u0007 ')).toBe('Why does knee alignment matter?');
    expect(isMedicalQuestion(`Is my knee pa${SHY}in serious?`)).toBe(true);
    expect(isMedicalQuestion('Is my knee p\u0430in serious?')).toBe(true); // Cyrillic a
    expect(isMedicalQuestion('Why does knee alignment matter?')).toBe(false);
  });

  it('declines a disguised medical question without Gemini, and rejects a disguised answer without signing it', async () => {
    const gemini = vi.fn(async () => geminiResponse(answer(variants[0][1])));
    const declined = await handleCoach(post('/api/coach', { mode: 'ask', assessment, question: `Is my knee pa${SHY}in serious?`, history: [] }), {
      config,
      fetchImpl: gemini,
      limiters: limiters(),
    });
    expect(gemini).not.toHaveBeenCalled();
    expect(await declined.json()).toMatchObject({ declined: true });

    const res = await handleCoach(post('/api/coach', { mode: 'ask', assessment, question: 'What does knee-in angle mean?', history: [] }), {
      config,
      fetchImpl: gemini,
      limiters: limiters(),
    });
    expect(res.status).toBe(502);
    expect(gemini).toHaveBeenCalledTimes(2);
    const body = (await res.json()) as Record<string, unknown>;
    expect(body.coachSig).toBeUndefined();
    expect(body.speechSig).toBeUndefined();
  });
});
