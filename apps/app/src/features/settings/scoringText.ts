/**
 * Settings → "How scoring works" text (no JSX). Built from what this installation really uses: the repository's
 * capabilities, the hosted AI functions' status and the shipped voice pack, so the page never claims "no AI" while
 * the optional AI coach is switched on.
 */
import type { Capabilities } from '@moveguard/core';
import type { AiStatus } from '../../services/ai/types';

/** How explanations are written: the repository's own provider, plus the optional AI coach when it is switched on. */
export function explanationsText(caps: Capabilities, ai: AiStatus | null): string {
  if (caps.explanations.provider === 'gemini') {
    return 'Written by Google Gemini on the MoveGuard server from your measurements, checked before they are shown, with a fixed template as the fallback.';
  }
  const base = 'Written on this device from fixed templates using your measurements.';
  return ai?.gemini.available
    ? `${base} When you ask for it, the optional AI coach on a results page writes a second explanation with Google Gemini (see Privacy and data).`
    : base;
}

/** Spoken cues during assessments and routines, and the AI coach's Listen button. */
export function voiceCoachingText(caps: Capabilities, ai: AiStatus | null, hasVoicePack: boolean): string {
  const cues =
    caps.tts.provider === 'elevenlabs'
      ? 'ElevenLabs voices through the MoveGuard server, or your device voice.'
      : hasVoicePack
        ? "Pre-recorded ElevenLabs voice files that come with the app and play on this device, with your device's voice as a fallback."
        : "Your device's built-in voice.";
  return ai?.gemini.available && ai.elevenlabs.available ? `${cues} The AI coach's Listen button sends the coach's text to ElevenLabs.` : cues;
}
