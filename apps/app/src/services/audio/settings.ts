/** Audio settings persisted in localStorage `mg-audio` (provider, voice, mute, volume). */
import type { AudioSettings, TtsProviderKind } from './types';

export const AUDIO_SETTINGS_KEY = 'mg-audio';

export const DEFAULT_AUDIO_SETTINGS: Readonly<AudioSettings> = Object.freeze({
  muted: false,
  volume: 0.8,
  provider: 'device',
  voiceId: null,
});

const PROVIDERS: readonly TtsProviderKind[] = ['elevenlabs-pack', 'elevenlabs', 'device', 'none'];

export function isProviderKind(value: unknown): value is TtsProviderKind {
  return typeof value === 'string' && (PROVIDERS as readonly string[]).includes(value);
}

export interface StoredAudioSettings {
  settings: AudioSettings;
  /** true once the person picked a provider; otherwise the best available provider is chosen automatically */
  explicitProvider: boolean;
}

/** Clamps and type-checks settings; anything invalid falls back to the defaults. */
export function sanitizeAudioSettings(value: Partial<AudioSettings> | null | undefined): AudioSettings {
  const v = value ?? {};
  const volume = typeof v.volume === 'number' && Number.isFinite(v.volume) ? Math.min(1, Math.max(0, v.volume)) : DEFAULT_AUDIO_SETTINGS.volume;
  const voiceId = typeof v.voiceId === 'string' && v.voiceId.length > 0 && v.voiceId.length <= 300 ? v.voiceId : null;
  return {
    muted: typeof v.muted === 'boolean' ? v.muted : DEFAULT_AUDIO_SETTINGS.muted,
    volume,
    provider: isProviderKind(v.provider) ? v.provider : DEFAULT_AUDIO_SETTINGS.provider,
    voiceId,
  };
}

export function parseAudioSettings(raw: string | null): StoredAudioSettings {
  if (!raw) return { settings: { ...DEFAULT_AUDIO_SETTINGS }, explicitProvider: false };
  try {
    const data = JSON.parse(raw) as Partial<AudioSettings> | null;
    if (!data || typeof data !== 'object') throw new Error('not an object');
    return { settings: sanitizeAudioSettings(data), explicitProvider: isProviderKind(data.provider) };
  } catch {
    return { settings: { ...DEFAULT_AUDIO_SETTINGS }, explicitProvider: false };
  }
}

function safeStorage(storage?: Storage | null): Storage | null {
  if (storage !== undefined) return storage;
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadAudioSettings(storage?: Storage | null): StoredAudioSettings {
  const s = safeStorage(storage);
  try {
    return parseAudioSettings(s ? s.getItem(AUDIO_SETTINGS_KEY) : null);
  } catch {
    return parseAudioSettings(null);
  }
}

/** Stores the settings; the provider is stored only when the person chose it explicitly. */
export function saveAudioSettings(settings: AudioSettings, explicitProvider: boolean, storage?: Storage | null): void {
  const s = safeStorage(storage);
  if (!s) return;
  const data: Partial<AudioSettings> = { muted: settings.muted, volume: settings.volume };
  if (explicitProvider) {
    data.provider = settings.provider;
    data.voiceId = settings.voiceId;
  }
  try {
    s.setItem(AUDIO_SETTINGS_KEY, JSON.stringify(data));
  } catch {
    // Storage full or blocked: settings still apply for this visit.
  }
}
