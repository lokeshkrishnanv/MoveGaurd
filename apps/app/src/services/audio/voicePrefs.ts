/**
 * Voice command preferences (localStorage `mg-voice-commands`): whether voice commands are on, and the one-time
 * opt-in for browsers that send speech to their own speech service. Snapshots are stable for useSyncExternalStore.
 */
export interface VoiceCommandPrefs {
  enabled: boolean;
  /** The person accepted that the browser's speech service may process the short recording. */
  browserServiceConsent: boolean;
}

export const VOICE_PREFS_KEY = 'mg-voice-commands';
const DEFAULT_PREFS: VoiceCommandPrefs = { enabled: false, browserServiceConsent: false };

let cached: VoiceCommandPrefs | null = null;
const listeners = new Set<() => void>();

function storage(): Storage | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

function read(): VoiceCommandPrefs {
  try {
    const raw = storage()?.getItem(VOICE_PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    const data = JSON.parse(raw) as Partial<VoiceCommandPrefs> | null;
    return {
      enabled: data?.enabled === true,
      browserServiceConsent: data?.browserServiceConsent === true,
    };
  } catch {
    return DEFAULT_PREFS;
  }
}

export function getVoiceCommandPrefs(): VoiceCommandPrefs {
  return (cached ??= read());
}

export function setVoiceCommandPrefs(patch: Partial<VoiceCommandPrefs>): VoiceCommandPrefs {
  cached = { ...getVoiceCommandPrefs(), ...patch };
  try {
    storage()?.setItem(VOICE_PREFS_KEY, JSON.stringify(cached));
  } catch {
    // Applies for this visit only.
  }
  for (const l of [...listeners]) l();
  return cached;
}

export function subscribeVoiceCommandPrefs(listener: () => void): () => void {
  listeners.add(listener);
  const onStorage = (e: StorageEvent): void => {
    if (e.key !== null && e.key !== VOICE_PREFS_KEY) return;
    cached = null;
    listener();
  };
  if (typeof window !== 'undefined') window.addEventListener('storage', onStorage);
  return () => {
    listeners.delete(listener);
    if (typeof window !== 'undefined') window.removeEventListener('storage', onStorage);
  };
}

/** Voice commands may listen: on, and either on-device or the person accepted the browser speech service. */
export function voiceCommandsReady(prefs: VoiceCommandPrefs, processing: 'on_device' | 'browser_service' | 'unavailable'): boolean {
  if (processing === 'unavailable' || !prefs.enabled) return false;
  return processing === 'on_device' || prefs.browserServiceConsent;
}
