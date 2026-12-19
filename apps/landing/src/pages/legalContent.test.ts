import { describe, expect, it } from 'vitest';
import { PRIVACY_SECTIONS, TERMS_SECTIONS, type LegalSection } from './legalContent';

const text = (s: LegalSection): string => s.blocks.map((b) => (b.kind === 'p' ? b.text : b.items.join(' '))).join(' ');
const section = (id: string): string => text(PRIVACY_SECTIONS.find((s) => s.id === id)!);

describe('privacy policy', () => {
  it('describes what the optional AI coach sends, to whom, and what it never sends', () => {
    const coach = section('ai-coach');
    expect(coach).toMatch(/nothing is sent until you press one of its buttons/);
    expect(coach).toMatch(/Google Gemini/);
    expect(coach).toMatch(/whether you reported pain/);
    expect(coach).toMatch(/Ask also sends the question you type and the recent conversation/);
    expect(coach).toMatch(/coach’s answer text is sent to ElevenLabs/);
    expect(coach).toMatch(/Never sent: camera video, body keypoints, the movement replay, your name or profile, dates or record IDs/);
    expect(coach).toMatch(/do not store these requests/);
    // The experimental squat model forwards numbers to an external service when enabled: disclosed too.
    expect(coach).toMatch(/Experimental squat-form model/);
    expect(section('summary')).toMatch(/AI coach/);
  });

  it('no longer says the AI services are unused in device-only mode or that ElevenLabs gets only cue ids', () => {
    const all = PRIVACY_SECTIONS.map(text).join(' ');
    expect(all).not.toMatch(/not used in device-only mode|None of them is active|identifier of a catalogued coaching cue|no account, no server/i);
    expect(all).not.toMatch(/never leaves the device unless you download it/);
  });

  it('describes voice commands as one short press-to-listen window with a one-time opt-in for online recognition', () => {
    const mic = section('microphone');
    expect(mic).toMatch(/up to about 6 seconds/);
    expect(mic).toMatch(/no continuous recording/);
    expect(mic).toMatch(/one-time opt-in/);
  });

  it('keeps unique section ids for the contents links', () => {
    for (const sections of [PRIVACY_SECTIONS, TERMS_SECTIONS]) {
      const ids = sections.map((s) => s.id);
      expect(new Set(ids).size).toBe(ids.length);
    }
  });
});
