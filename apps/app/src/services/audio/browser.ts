/**
 * Browser wiring for the AudioCoach singleton: real providers, voice-pack discovery, server voices (cloud mode),
 * and interruption handling (page hidden → stop speech; output device change or audio context interruption →
 * stop the queue, show "Audio output changed. Tap to resume coaching." and reinitialise on the next gesture).
 */
import { getRepository } from '../data';
import type { Repository } from '../data/types';
import { createAudioCoach, type AudioCoachController } from './coach';
import { createDeviceVoiceProvider } from './deviceVoice';
import { createCloudVoiceProvider, createVoicePackProvider } from './remoteProviders';
import { loadVoicePackManifest, type VoicePackManifest } from './voicePack';
import { createWebAudioOutput } from './webAudio';

function baseUrl(): string {
  try {
    return import.meta.env.BASE_URL || '/';
  } catch {
    return '/';
  }
}

function repositoryOrNull(): Repository | null {
  try {
    return getRepository();
  } catch {
    return null; // unconfigured mode
  }
}

function hasStickyActivation(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = (navigator as Navigator & { userActivation?: { hasBeenActive: boolean } }).userActivation;
  return ua?.hasBeenActive ?? false;
}

/** Audio output devices; null when ids are hidden (no media permission), so changes cannot be told apart. */
async function audioOutputSignature(): Promise<string | null> {
  try {
    const devices = await navigator.mediaDevices.enumerateDevices();
    const outputs = devices.filter((d) => d.kind === 'audiooutput');
    if (outputs.length === 0 || outputs.some((d) => !d.deviceId)) return null;
    return outputs
      .map((d) => `${d.deviceId}|${d.groupId}`)
      .sort()
      .join(',');
  } catch {
    return null;
  }
}

export interface BrowserAudio {
  coach: AudioCoachController;
  voicePack: Promise<VoicePackManifest | null>;
}

export function createBrowserAudio(): BrowserAudio {
  const base = baseUrl();
  const output = createWebAudioOutput();
  const device = createDeviceVoiceProvider();
  let manifest: VoicePackManifest | null = null;
  const pack = createVoicePackProvider(() => manifest, output, base);
  const cloud = createCloudVoiceProvider(repositoryOrNull, output);

  const coach = createAudioCoach({
    providers: { 'elevenlabs-pack': pack, elevenlabs: cloud, device },
    playSource: (source, ctx) => output.playSource(source, ctx),
    unlockOutput: () => output.unlock(),
    resetOutput: () => output.reset(),
    hasUserActivation: hasStickyActivation,
    async listVoices() {
      const packVoices = (manifest?.voices ?? []).map((v) => ({ id: v.key, label: `${v.label} (ElevenLabs)`, provider: 'elevenlabs-pack' as const }));
      return [...packVoices, ...cloud.voices(), ...(await device.listVoices())];
    },
  });

  output.onInterrupt(() => coach.handleOutputLost());

  const voicePack = typeof window === 'undefined' ? Promise.resolve(null) : loadVoicePackManifest(base);
  void voicePack.then(async (m) => {
    manifest = m;
    if (m) {
      // The pack is the default whenever it exists (offline, no key in the client).
      coach.setAutoProvider('elevenlabs-pack', m.voices[0].key);
      return;
    }
    const serverVoice = await cloud.init();
    if (serverVoice) coach.setAutoProvider('elevenlabs', serverVoice);
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'hidden') coach.stop();
    });
    window.addEventListener('pagehide', () => coach.stop());
  }

  const media = typeof navigator !== 'undefined' ? navigator.mediaDevices : undefined;
  if (media && typeof media.addEventListener === 'function' && typeof media.enumerateDevices === 'function') {
    let signature: string | null = null;
    void audioOutputSignature().then((s) => {
      signature = s;
    });
    media.addEventListener('devicechange', () => {
      void audioOutputSignature().then((next) => {
        const prev = signature;
        signature = next;
        if (prev === null || next === null || prev === next) return;
        const s = coach.getState();
        if (coach.isUnlocked() && !s.settings.muted) coach.handleOutputLost();
      });
    });
  }

  return { coach, voicePack };
}
