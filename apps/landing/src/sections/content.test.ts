import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { getCue } from '@moveguard/core';
import { AUDIENCES, CAPABILITIES, PHYSIO_SHARING_UNAVAILABLE, PRIVACY_FLOW, PRIVACY_POINTS, SPOKEN_CUE_EXAMPLES } from './content';
import { FAQ_ITEMS } from './faqContent';
import { PRIVACY_SECTIONS } from '../pages/legalContent';

/** App source files that decide which catalogued cues are actually spoken. */
const APP_CUE_SOURCES = [
  '../../../app/src/features/assessment/capture/cues.ts',
  '../../../app/src/features/exercises/RoutinePlayerPage.tsx',
].map((rel) => readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), rel), 'utf8'));

/** Every privacy-related string the landing site shows. */
function privacyCopy(): string[] {
  return [
    ...PRIVACY_POINTS.flatMap((p) => [p.title, p.text]),
    ...PRIVACY_FLOW.flatMap((f) => [f.label, f.where, f.text]),
    ...FAQ_ITEMS.flatMap((f) => f.answer),
    ...PRIVACY_SECTIONS.flatMap((s) => s.blocks.flatMap((b) => (b.kind === 'p' ? [b.text] : [...b.items]))),
  ];
}

describe('landing copy matches what the hosted app does', () => {
  it('never claims that nothing leaves the device', () => {
    const overclaims = /everything stays|entirely on your device|nothing is sent to a server|nothing leaves|not used in device-only|stays on your device\./i;
    expect(privacyCopy().filter((t) => overclaims.test(t))).toEqual([]);
  });

  it('shows the optional AI coach as a separate, on-request step of the data flow', () => {
    const optional = PRIVACY_FLOW.filter((f) => f.optional);
    expect(optional).toHaveLength(1);
    expect(PRIVACY_FLOW.at(-1)).toBe(optional[0]);
    expect(optional[0]!.where).toBe('Only if you ask');
    expect(optional[0]!.text).toMatch(/Google Gemini/);
    expect(optional[0]!.text).toMatch(/ElevenLabs/);
    expect(optional[0]!.text).toMatch(/your question/);
    expect(PRIVACY_FLOW.filter((f) => !f.optional).every((f) => /browser/i.test(f.where))).toBe(true);
  });

  it('says plainly wherever physiotherapist sharing appears that it is not available yet', () => {
    const physio = PRIVACY_POINTS.find((p) => p.title === 'Physiotherapist involvement')!;
    expect(physio.text.startsWith(PHYSIO_SHARING_UNAVAILABLE)).toBe(true);
    expect(AUDIENCES.find((a) => a.title === 'Physiotherapists')!.text).toContain(PHYSIO_SHARING_UNAVAILABLE);
    const faq = FAQ_ITEMS.find((f) => f.slug === 'physiotherapists')!;
    expect(faq.answer[0]).toMatch(/^Not in the hosted version yet\./);
    const policy = PRIVACY_SECTIONS.find((s) => s.id === 'sharing')!;
    expect(policy.blocks[0]).toMatchObject({ kind: 'p', text: expect.stringMatching(/^Sharing is not available in the hosted version yet\./) });
  });

  it('only gives example spoken cues that the app actually speaks', () => {
    for (const id of SPOKEN_CUE_EXAMPLES) {
      expect(getCue(id), id).toBeDefined();
      expect(
        APP_CUE_SOURCES.some((src) => src.includes(`'${id}'`)),
        `${id} is not chosen anywhere in the app's cue selection`,
      ).toBe(true);
    }
    const coaching = CAPABILITIES.find((c) => c.id === 'coaching')!;
    expect(coaching.text).toMatch(/During routines, they announce sets, rests and side switches/);
  });
});
