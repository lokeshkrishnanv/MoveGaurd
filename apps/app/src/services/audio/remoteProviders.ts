/**
 * MP3-based cue providers:
 * - `elevenlabs-pack`: pre-generated ElevenLabs files in /voice/ (works offline and in local mode, no key in the client).
 * - `elevenlabs`: server voices through `repository.synthesizeCue` (cloud mode), cached in IndexedDB `moveguard-audio`
 *   keyed by provider + voice + cue.
 */
import { openDB, type IDBPDatabase } from 'idb';
import type { Capabilities, CueId } from '@moveguard/core';
import type { Repository } from '../data/types';
import type { CueProvider, VoiceOption } from './coach';
import { voicePackCueUrl, type VoicePackManifest } from './voicePack';
import { fetchAudioBytes, type WebAudioOutput } from './webAudio';

export function createVoicePackProvider(getManifest: () => VoicePackManifest | null, output: WebAudioOutput, base: string): CueProvider {
  const cache = new Map<string, Promise<ArrayBuffer>>();

  function urlFor(cueId: CueId, voiceId: string | null): string | null {
    const m = getManifest();
    if (!m || !m.cues.includes(cueId)) return null;
    const voice = m.voices.find((v) => v.key === voiceId) ?? m.voices[0];
    return voicePackCueUrl(base, voice.key, cueId);
  }

  function bytes(url: string): Promise<ArrayBuffer> {
    let pending = cache.get(url);
    if (!pending) {
      pending = fetchAudioBytes(url);
      cache.set(url, pending);
      pending.catch(() => cache.delete(url));
    }
    return pending;
  }

  return {
    canSpeak: (cueId, voiceId) => output.available() && urlFor(cueId, voiceId) !== null,
    async speak(cue, { voiceId, volume, signal }) {
      const url = urlFor(cue.id, voiceId);
      if (!url) throw new Error('This cue is not in the voice pack.');
      const data = await bytes(url);
      if (signal.aborted) return;
      await output.playBytes(data, volume, signal);
    },
    preload(cueIds, voiceId) {
      for (const id of cueIds) {
        const url = urlFor(id, voiceId);
        if (url) bytes(url).catch(() => undefined);
      }
    },
  };
}

const AUDIO_DB = 'moveguard-audio';
const AUDIO_STORE = 'cues';

export interface CloudVoiceProvider extends CueProvider {
  /** Reads capabilities (cloud mode only); resolves the default voice id when server voices exist. */
  init(): Promise<string | null>;
  voices(): VoiceOption[];
}

export function createCloudVoiceProvider(getRepository: () => Repository | null, output: WebAudioOutput): CloudVoiceProvider {
  let caps: Capabilities['tts'] | null = null;
  let dbPromise: Promise<IDBPDatabase> | null = null;

  const db = (): Promise<IDBPDatabase> =>
    (dbPromise ??= openDB(AUDIO_DB, 1, {
      upgrade(database) {
        if (!database.objectStoreNames.contains(AUDIO_STORE)) database.createObjectStore(AUDIO_STORE);
      },
    }));

  const voiceFor = (voiceId: string | null): string | null => {
    if (!caps || caps.voices.length === 0) return null;
    return caps.voices.find((v) => v.id === voiceId)?.id ?? caps.voices[0].id;
  };

  async function blobFor(cueId: CueId, voice: string): Promise<Blob> {
    const key = `elevenlabs:${voice}:${cueId}`;
    try {
      const hit: unknown = await (await db()).get(AUDIO_STORE, key);
      if (hit instanceof Blob && hit.size > 0) return hit;
    } catch {
      // Cache unavailable (private mode): synthesise directly.
    }
    const repo = getRepository();
    if (!repo) throw new Error('No repository.');
    const blob = await repo.synthesizeCue(cueId, voice);
    try {
      await (await db()).put(AUDIO_STORE, blob, key);
    } catch {
      // Caching is best effort.
    }
    return blob;
  }

  return {
    async init() {
      const repo = getRepository();
      if (!repo || repo.mode !== 'cloud') return null;
      try {
        const c = await repo.getCapabilities();
        caps = c.tts.provider === 'elevenlabs' && c.tts.voices.length > 0 ? c.tts : null;
      } catch {
        caps = null;
      }
      return voiceFor(null);
    },
    voices: () => (caps ? caps.voices.map((v) => ({ id: v.id, label: `${v.label} (ElevenLabs)`, provider: 'elevenlabs' as const })) : []),
    canSpeak: (_cueId, voiceId) => output.available() && voiceFor(voiceId) !== null,
    async speak(cue, { voiceId, volume, signal }) {
      const voice = voiceFor(voiceId);
      if (!voice) throw new Error('Server voices are not available.');
      const blob = await blobFor(cue.id, voice);
      if (signal.aborted) return;
      await output.playBytes(await blob.arrayBuffer(), volume, signal);
    },
  };
}
