import { describe, expect, it } from 'vitest';
import type { Capabilities } from '@moveguard/core';
import { UNREACHABLE_STATUS } from '../../services/ai/client';
import type { AiStatus } from '../../services/ai/types';
import { LOCAL_CAPABILITIES } from '../../services/data/local/LocalRepository';
import { explanationsText, voiceCoachingText } from './scoringText';

const LIVE: AiStatus = {
  gemini: { available: true, model: 'gemini-3.5-flash-lite' },
  elevenlabs: { available: true, voices: [{ id: 'v1', label: 'Sarah' }], cuePack: true },
  adaption: { available: false, modelLabel: null },
  unreachable: false,
};
const CLOUD: Capabilities = { ...LOCAL_CAPABILITIES, explanations: { provider: 'gemini' }, tts: { provider: 'elevenlabs', voices: [] } };

describe('How scoring works', () => {
  it('never says no AI is involved while the AI coach is switched on', () => {
    expect(explanationsText(LOCAL_CAPABILITIES, LIVE)).toMatch(/fixed templates.*Google Gemini/);
    expect(explanationsText(LOCAL_CAPABILITIES, LIVE)).not.toMatch(/no AI/i);
    expect(explanationsText(LOCAL_CAPABILITIES, UNREACHABLE_STATUS)).toBe('Written on this device from fixed templates using your measurements.');
    expect(explanationsText(CLOUD, null)).toMatch(/^Written by Google Gemini on the MoveGuard server/);
  });

  it('describes the shipped ElevenLabs voice files and the Listen button', () => {
    expect(voiceCoachingText(LOCAL_CAPABILITIES, LIVE, true)).toMatch(/^Pre-recorded ElevenLabs voice files.*Listen button sends the coach's text to ElevenLabs\.$/);
    expect(voiceCoachingText(LOCAL_CAPABILITIES, null, false)).toBe("Your device's built-in voice.");
    expect(voiceCoachingText(CLOUD, null, true)).toBe('ElevenLabs voices through the MoveGuard server, or your device voice.');
  });
});
