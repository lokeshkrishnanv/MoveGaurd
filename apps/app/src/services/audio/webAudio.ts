/**
 * Web Audio output for MP3 cues (voice pack, server voices) and dynamic audio (AI coach speech).
 * One AudioContext, created/resumed inside a user gesture (`unlock`). A context that stops running without us
 * asking (call, Siri, output device lost) is reported through `onInterrupt`.
 */
import { AudioBlockedError } from './errors';

export interface WebAudioOutput {
  available(): boolean;
  unlock(): Promise<void>;
  playBytes(bytes: ArrayBuffer, volume: number, signal: AbortSignal): Promise<void>;
  playSource(source: Blob | string, ctx: { volume: number; signal: AbortSignal }): Promise<void>;
  reset(): void;
  onInterrupt(listener: () => void): () => void;
}

type AudioContextCtor = new () => AudioContext;

function audioContextCtor(): AudioContextCtor | null {
  const g = globalThis as { AudioContext?: AudioContextCtor; webkitAudioContext?: AudioContextCtor };
  return g.AudioContext ?? g.webkitAudioContext ?? null;
}

const delay = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

/** Fetches audio bytes; HTML answers (static-host fallbacks) and HTTP errors are failures. */
export async function fetchAudioBytes(url: string, signal?: AbortSignal): Promise<ArrayBuffer> {
  const res = await fetch(url, { signal });
  if (!res.ok) throw new Error(`Audio request failed (${res.status}).`);
  const type = res.headers.get('content-type') ?? '';
  if (type.includes('text/html')) throw new Error('Audio file not found.');
  return res.arrayBuffer();
}

export function createWebAudioOutput(): WebAudioOutput {
  let ctx: AudioContext | null = null;
  let wasRunning = false;
  let blocked = false;
  const listeners = new Set<() => void>();

  const onStateChange = (): void => {
    if (!ctx) return;
    const s = ctx.state as string;
    if (s === 'running') {
      wasRunning = true;
    } else if (wasRunning && (s === 'suspended' || s === 'interrupted')) {
      wasRunning = false;
      for (const l of [...listeners]) l();
    }
  };

  function context(): AudioContext {
    const Ctor = audioContextCtor();
    if (!Ctor) throw new Error('Web Audio is not available.');
    if (!ctx || ctx.state === 'closed') {
      ctx = new Ctor();
      wasRunning = ctx.state === 'running';
      ctx.addEventListener('statechange', onStateChange);
    }
    return ctx;
  }

  async function running(waitMs: number): Promise<AudioContext> {
    const c = context();
    if (c.state !== 'running') {
      if (blocked) throw new AudioBlockedError();
      await Promise.race([c.resume().catch(() => undefined), delay(waitMs)]);
      if ((c.state as AudioContextState) !== 'running') {
        blocked = true;
        throw new AudioBlockedError();
      }
    }
    return c;
  }

  async function playBytes(bytes: ArrayBuffer, volume: number, signal: AbortSignal): Promise<void> {
    const c = await running(400);
    // decodeAudioData detaches the buffer it receives: decode a copy so cached bytes stay usable.
    const buffer = await c.decodeAudioData(bytes.slice(0));
    if (signal.aborted) return;
    const gain = c.createGain();
    gain.gain.value = Math.min(1, Math.max(0, volume));
    gain.connect(c.destination);
    const source = c.createBufferSource();
    source.buffer = buffer;
    source.connect(gain);
    await new Promise<void>((resolve) => {
      let settled = false;
      const finish = (): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        signal.removeEventListener('abort', onAbort);
        try {
          source.disconnect();
          gain.disconnect();
        } catch {
          // already disconnected
        }
        resolve();
      };
      const onAbort = (): void => {
        try {
          source.stop();
        } catch {
          // not started or already stopped
        }
        finish();
      };
      const timer = setTimeout(finish, buffer.duration * 1000 + 1500);
      source.onended = finish;
      signal.addEventListener('abort', onAbort, { once: true });
      source.start();
    });
  }

  return {
    available: () => audioContextCtor() !== null,

    async unlock() {
      blocked = false;
      const c = context(); // created inside the gesture
      const resumed = c.state === 'running' ? Promise.resolve() : c.resume();
      try {
        // Prime the output path with one silent sample (needed on iOS).
        const silent = c.createBufferSource();
        silent.buffer = c.createBuffer(1, 1, c.sampleRate);
        silent.connect(c.destination);
        silent.start();
      } catch {
        // Priming is best effort.
      }
      await Promise.race([resumed.catch(() => undefined), delay(1500)]);
      if (c.state === 'running') wasRunning = true;
    },

    playBytes,

    async playSource(source, { volume, signal }) {
      const bytes = typeof source === 'string' ? await fetchAudioBytes(source, signal) : await source.arrayBuffer();
      if (signal.aborted) return;
      await playBytes(bytes, volume, signal);
    },

    reset() {
      const c = ctx;
      ctx = null;
      wasRunning = false;
      if (c) {
        c.removeEventListener('statechange', onStateChange);
        void c.close().catch(() => undefined);
      }
    },

    onInterrupt(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
  };
}
