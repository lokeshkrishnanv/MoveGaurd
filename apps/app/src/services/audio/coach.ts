/**
 * AudioCoach core: a priority queue that plays exactly one utterance at a time.
 * - Higher-priority items with `interrupt` stop lower-priority speech; `dropIfBusy` skips frequent cues when busy.
 * - Per-cue minimum spacing avoids chatter; queued cues expire when they would arrive too late to be relevant.
 * - Providers are injected (browser implementations in browser.ts, fakes in tests). Fallback chain per cue:
 *   elevenlabs → elevenlabs-pack → device, elevenlabs-pack → device, device. A cue missing from the selected pack
 *   falls through to the device voice.
 * - Device-only cues (`"pack": false` in the catalog) skip recorded and server voices: only the device voice speaks
 *   them, with the person's volume and mute settings, and they are skipped quietly where speech synthesis is missing.
 * - Only catalogued cue ids (`getCue`) are ever spoken.
 */
import { getCue, type CoachingCue, type CueCategory, type CueId } from '@moveguard/core';
import cueCatalog from '@moveguard/core/data/cues.json';
import { AudioBlockedError, AudioOutputError, OUTPUT_CHANGED_MESSAGE } from './errors';
import { loadAudioSettings, sanitizeAudioSettings, saveAudioSettings } from './settings';
import type { AudioCoach, AudioCoachState, AudioSettings, SpeakOptions, TtsProviderKind } from './types';

export interface VoiceOption {
  id: string;
  label: string;
  provider: TtsProviderKind;
}

export interface CueSpeakContext {
  voiceId: string | null;
  volume: number;
  signal: AbortSignal;
}

/** One way of speaking catalogued cues. `speak` resolves when finished (or promptly after `signal` aborts). */
export interface CueProvider {
  canSpeak(cueId: CueId, voiceId: string | null): boolean;
  speak(cue: CoachingCue, ctx: CueSpeakContext): Promise<void>;
  preload?(cueIds: readonly CueId[], voiceId: string | null): void;
}

export type SpeakingProvider = Exclude<TtsProviderKind, 'none'>;

export interface AudioCoachDeps {
  providers: Partial<Record<SpeakingProvider, CueProvider>>;
  /** Plays dynamic audio (Blob or URL); resolves when finished or promptly after `signal` aborts. */
  playSource(source: Blob | string, ctx: { volume: number; signal: AbortSignal }): Promise<void>;
  /** Called synchronously from `unlock()` (inside the user gesture). */
  unlockOutput?(): Promise<void>;
  /** Drops the audio output so the next unlock re-creates it (after a device change). */
  resetOutput?(): void;
  listVoices?(): Promise<VoiceOption[]>;
  /** Sticky user activation (the browser already allows playback). */
  hasUserActivation?(): boolean;
  storage?: Storage | null;
  now?(): number;
}

export interface AudioCoachController extends AudioCoach {
  /** Output device changed or failed: stop the queue, tell the person, reinitialise on the next gesture. */
  handleOutputLost(): void;
  /** Chooses the provider automatically (e.g. the voice pack when it exists) unless the person picked one. */
  setAutoProvider(provider: TtsProviderKind, voiceId: string | null): void;
  /** Warms provider caches for the cues the current screen is about to use. */
  preloadCues(cueIds: readonly CueId[]): void;
  isUnlocked(): boolean;
  /** Something is playing or waiting. */
  isActive(): boolean;
}

/** Minimum time between two plays of the same cue. */
export const CUE_SPACING_MS: Record<CueCategory, number> = {
  system: 1500,
  routine: 1500,
  setup: 5000,
  form: 6000,
  encouragement: 2500,
};

/** A queued cue older than this is dropped instead of playing late. */
export const CUE_MAX_WAIT_MS: Record<CueCategory, number> = {
  system: 8000,
  routine: 8000,
  setup: 4000,
  form: 3000,
  encouragement: 3000,
};

/** Default priority of dynamic audio (AI coach explanations): above form cues, below system/safety cues. */
export const AUDIO_PRIORITY = 70;
export const MAX_QUEUE = 6;

const FALLBACK_CHAIN: Record<TtsProviderKind, SpeakingProvider[]> = {
  elevenlabs: ['elevenlabs', 'elevenlabs-pack', 'device'],
  'elevenlabs-pack': ['elevenlabs-pack', 'device'],
  device: ['device'],
  none: [],
};

/**
 * Cues marked `"pack": false` in packages/core/data/cues.json (e.g. rest_over). They have no recorded voice-pack
 * audio on purpose (recording spends ElevenLabs credits) and are never sent to server voices for the same reason.
 */
export const DEVICE_ONLY_CUES: ReadonlySet<CueId> = new Set(cueCatalog.cues.filter((c) => c.pack === false).map((c) => c.id));

export function isDeviceOnlyCue(cueId: CueId): boolean {
  return DEVICE_ONLY_CUES.has(cueId);
}

/** Providers to try for one cue, in order. */
function chainFor(cueId: CueId, provider: TtsProviderKind): SpeakingProvider[] {
  if (provider === 'none') return [];
  return isDeviceOnlyCue(cueId) ? ['device'] : FALLBACK_CHAIN[provider];
}

interface QueueItem {
  seq: number;
  priority: number;
  expiresAt: number | null;
  cue: CoachingCue | null;
  source: Blob | string | null;
  done: () => void;
}

export function createAudioCoach(deps: AudioCoachDeps): AudioCoachController {
  const clock = deps.now ?? (() => Date.now());
  const stored = loadAudioSettings(deps.storage);
  let settings: AudioSettings = stored.settings;
  let explicitProvider = stored.explicitProvider;
  let unlocked = false;
  /** playback was refused or the output was lost: an explicit unlock is required */
  let blocked = false;
  let unlockPromise: Promise<void> = Promise.resolve();
  let seq = 0;
  const queue: QueueItem[] = [];
  let current: { item: QueueItem; controller: AbortController } | null = null;
  const lastRequested = new Map<CueId, number>();
  const listeners = new Set<(s: AudioCoachState) => void>();

  const locked = (): boolean => {
    if (blocked) return true;
    if (unlocked) return false;
    return !(deps.hasUserActivation?.() ?? false);
  };

  let state: AudioCoachState = { settings, speaking: false, current: null, error: null, needsUnlock: locked() };

  function setState(patch: Partial<AudioCoachState>): void {
    state = { ...state, ...patch };
    for (const listener of [...listeners]) listener(state);
  }

  /** Muted, silent or locked: nothing plays (a locked coach flags needsUnlock so the UI can ask for a tap). */
  function canPlayNow(): boolean {
    const isLocked = locked();
    if (isLocked !== state.needsUnlock) setState({ needsUnlock: isLocked });
    return !settings.muted && settings.volume > 0 && settings.provider !== 'none' && !isLocked;
  }

  function deviceCanSpeak(cueId: CueId): boolean {
    try {
      return deps.providers.device?.canSpeak(cueId, null) ?? false;
    } catch {
      return false;
    }
  }

  function insert(item: QueueItem): void {
    let i = queue.findIndex((q) => q.priority < item.priority);
    if (i === -1) i = queue.length;
    queue.splice(i, 0, item);
    while (queue.length > MAX_QUEUE) queue.pop()?.done();
  }

  function enqueue(item: Omit<QueueItem, 'seq' | 'done'>, interrupt: boolean): Promise<void> {
    return new Promise<void>((resolve) => {
      const entry: QueueItem = { ...item, seq: ++seq, done: resolve };
      insert(entry);
      if (interrupt && current && entry.priority > current.item.priority && queue.includes(entry)) {
        current.controller.abort();
      }
      pump();
    });
  }

  async function playItem(item: QueueItem, signal: AbortSignal): Promise<void> {
    const s = settings;
    if (item.source !== null) {
      await deps.playSource(item.source, { volume: s.volume, signal });
      return;
    }
    const cue = item.cue;
    if (!cue) return;
    let lastError: unknown = null;
    for (const kind of chainFor(cue.id, s.provider)) {
      if (signal.aborted) return;
      const provider = deps.providers[kind];
      const voiceId = kind === s.provider ? s.voiceId : null;
      if (!provider || !provider.canSpeak(cue.id, voiceId)) continue;
      try {
        await provider.speak(cue, { voiceId, volume: s.volume, signal });
        return;
      } catch (err) {
        if (err instanceof AudioOutputError) throw err;
        lastError = err; // missing file, network, blocked: try the next provider
      }
    }
    if (lastError) throw lastError;
  }

  function dropQueued(): void {
    for (const item of queue.splice(0)) item.done();
  }

  function onPlayError(err: unknown): void {
    if (err instanceof AudioOutputError) {
      handleOutputLost();
    } else if (err instanceof AudioBlockedError) {
      blocked = true;
      unlocked = false;
      dropQueued();
      setState({ needsUnlock: true });
    }
    // Any other failure: every provider was tried for this item; carry on with the queue.
  }

  function pump(): void {
    if (current) return;
    const now = clock();
    while (queue.length > 0 && queue[0].expiresAt !== null && now > queue[0].expiresAt) queue.shift()?.done();
    const item = queue.shift();
    if (!item) {
      if (state.speaking || state.current !== null) setState({ speaking: false, current: null });
      return;
    }
    const entry = { item, controller: new AbortController() };
    current = entry;
    setState({ speaking: true, current: item.cue ? item.cue.id : null });
    void (async () => {
      try {
        await unlockPromise;
        if (!entry.controller.signal.aborted) await playItem(item, entry.controller.signal);
      } catch (err) {
        if (!entry.controller.signal.aborted) onPlayError(err);
      } finally {
        if (current === entry) current = null;
        item.done();
        pump();
      }
    })();
  }

  function stop(): void {
    dropQueued();
    if (current) current.controller.abort();
    else if (state.speaking || state.current !== null) setState({ speaking: false, current: null });
  }

  function handleOutputLost(): void {
    stop();
    unlocked = false;
    blocked = true;
    deps.resetOutput?.();
    setState({ needsUnlock: true, error: settings.muted ? null : OUTPUT_CHANGED_MESSAGE });
  }

  const coach: AudioCoachController = {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    unlock() {
      unlocked = true;
      blocked = false;
      if (state.needsUnlock || state.error) setState({ needsUnlock: false, error: null });
      let pending: Promise<void>;
      try {
        pending = deps.unlockOutput ? deps.unlockOutput() : Promise.resolve();
      } catch {
        pending = Promise.resolve();
      }
      // Web Audio may be unavailable; the device voice can still work.
      unlockPromise = pending.catch(() => undefined);
      return unlockPromise;
    },

    speakCue(cueId: CueId, options: SpeakOptions = {}) {
      const cue = getCue(cueId);
      if (!cue) return Promise.resolve(); // only catalogued cues are spoken
      if (!canPlayNow()) return Promise.resolve();
      // A device-only cue on a device without speech synthesis: nothing could say it, so skip it quietly.
      if (isDeviceOnlyCue(cue.id) && !deviceCanSpeak(cue.id)) return Promise.resolve();
      const now = clock();
      const last = lastRequested.get(cue.id);
      if (last !== undefined && now - last < (CUE_SPACING_MS[cue.category] ?? 0)) return Promise.resolve();
      if (current?.item.cue?.id === cue.id || queue.some((q) => q.cue?.id === cue.id)) return Promise.resolve();
      if (options.dropIfBusy && (current || queue.length > 0)) return Promise.resolve();
      lastRequested.set(cue.id, now);
      const maxWait = CUE_MAX_WAIT_MS[cue.category] ?? 4000;
      return enqueue({ priority: options.priority ?? cue.priority, expiresAt: now + maxWait, cue, source: null }, options.interrupt === true);
    },

    playAudio(source, options = {}) {
      if (!canPlayNow()) return Promise.resolve();
      if (options.dropIfBusy && (current || queue.length > 0)) return Promise.resolve();
      return enqueue({ priority: options.priority ?? AUDIO_PRIORITY, expiresAt: null, cue: null, source }, options.interrupt === true);
    },

    stop,

    updateSettings(patch) {
      const prev = settings;
      settings = sanitizeAudioSettings({ ...settings, ...patch });
      if (patch.provider !== undefined || patch.voiceId !== undefined) explicitProvider = true;
      saveAudioSettings(settings, explicitProvider, deps.storage);
      const silenced = settings.muted || settings.volume === 0 || settings.provider === 'none';
      setState({ settings, ...(settings.muted ? { error: null } : {}) });
      if (silenced || prev.provider !== settings.provider || prev.voiceId !== settings.voiceId) stop();
    },

    async listVoices() {
      try {
        return deps.listVoices ? await deps.listVoices() : [];
      } catch {
        return [];
      }
    },

    handleOutputLost,

    setAutoProvider(provider, voiceId) {
      if (explicitProvider) return;
      if (settings.provider === provider && settings.voiceId === voiceId) return;
      settings = { ...settings, provider, voiceId };
      setState({ settings });
    },

    preloadCues(cueIds) {
      const provider = settings.provider === 'none' ? undefined : deps.providers[settings.provider];
      try {
        provider?.preload?.(cueIds.filter((id) => getCue(id) !== undefined && !isDeviceOnlyCue(id)), settings.voiceId);
      } catch {
        // Preloading is best effort.
      }
    },

    isUnlocked: () => !locked(),
    isActive: () => current !== null || queue.length > 0,
  };
  return coach;
}
