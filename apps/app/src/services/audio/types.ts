/**
 * Audio contracts (owned by the app-coach agent). Speaker output (AudioCoach) is separate from
 * microphone input (VoiceCommands). Only catalogued cue ids are spoken (docs/API.md TTS proxy).
 */
import type { CueId } from '@moveguard/core';

/** elevenlabs-pack = pre-generated ElevenLabs MP3s shipped in /voice/ (works offline, no key in the client) */
export type TtsProviderKind = 'elevenlabs-pack' | 'elevenlabs' | 'device' | 'none';

export interface AudioSettings {
  muted: boolean;
  /** 0..1 */
  volume: number;
  provider: TtsProviderKind;
  /** ElevenLabs voice id or device voice URI */
  voiceId: string | null;
}

export interface AudioCoachState {
  settings: AudioSettings;
  speaking: boolean;
  /** cue currently playing */
  current: CueId | null;
  /** last error shown to the user, e.g. audio output disconnected */
  error: string | null;
  /** needs a user gesture before audio can play (autoplay policies) */
  needsUnlock: boolean;
}

export interface SpeakOptions {
  /** overrides the cue's catalog priority */
  priority?: number;
  /** interrupt lower-priority speech instead of queueing */
  interrupt?: boolean;
  /** drop instead of queueing if something is already playing */
  dropIfBusy?: boolean;
}

export interface AudioCoach {
  getState(): AudioCoachState;
  subscribe(listener: (state: AudioCoachState) => void): () => void;
  /** Call from a user gesture to satisfy autoplay policies. */
  unlock(): Promise<void>;
  speakCue(cueId: CueId, options?: SpeakOptions): Promise<void>;
  /** Play dynamic audio (e.g. ElevenLabs speech of the AI coach's explanation) through the same no-overlap queue. */
  playAudio(source: Blob | string, options?: SpeakOptions & { label?: string }): Promise<void>;
  stop(): void;
  updateSettings(patch: Partial<AudioSettings>): void;
  listVoices(): Promise<{ id: string; label: string; provider: TtsProviderKind }[]>;
}

export type VoiceCommand = 'pause' | 'resume' | 'repeat' | 'next' | 'stop';

export interface VoiceCommandState {
  supported: boolean;
  permission: 'unknown' | 'granted' | 'denied' | 'prompt';
  listening: boolean;
  /** where speech is processed, shown to the user before enabling */
  processing: 'on_device' | 'browser_service' | 'unavailable';
  error: string | null;
  lastHeard: VoiceCommand | null;
}

export interface VoiceCommandController {
  getState(): VoiceCommandState;
  subscribe(listener: (state: VoiceCommandState) => void): () => void;
  /** Push-to-talk: listens for a short window (never continuous recording). Requests mic permission on first use. */
  listenOnce(timeoutMs?: number): Promise<VoiceCommand | null>;
  cancel(): void;
  dispose(): void;
}
