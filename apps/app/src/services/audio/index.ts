/**
 * Audio services (owned by the app-coach agent): speaker output (AudioCoach) and microphone input (VoiceCommands)
 * are separate. Only catalogued cue ids are spoken.
 */
import type { CueId } from '@moveguard/core';
import { createBrowserAudio, type BrowserAudio } from './browser';
import type { VoicePackManifest } from './voicePack';
import type { AudioCoach } from './types';

export * from './types';
export { createVoiceCommands, parseVoiceCommand, commandHint, getRecognitionCtor, VOICE_MESSAGES } from './voiceCommands';
export {
  getVoiceCommandPrefs,
  setVoiceCommandPrefs,
  subscribeVoiceCommandPrefs,
  voiceCommandsReady,
  type VoiceCommandPrefs,
} from './voicePrefs';
export { OUTPUT_CHANGED_MESSAGE } from './errors';
export { isDeviceOnlyCue } from './coach';
export type { VoiceOption } from './coach';
export type { VoicePackManifest } from './voicePack';

let audio: BrowserAudio | null = null;

function browserAudio(): BrowserAudio {
  return (audio ??= createBrowserAudio());
}

/** The app-wide AudioCoach (created on first use). */
export function getAudioCoach(): AudioCoach {
  return browserAudio().coach;
}

/** Warms the cues the current screen will use (voice pack / server voice caches). */
export function preloadAudioCues(cueIds: readonly CueId[]): void {
  browserAudio().coach.preloadCues(cueIds);
}

/** The ElevenLabs voice-cue pack manifest, or null when no pack is shipped. */
export function getVoicePack(): Promise<VoicePackManifest | null> {
  return browserAudio().voicePack;
}
