/**
 * Push-to-talk voice commands with the Web Speech API (SpeechRecognition, including the webkit prefix).
 * - One short listening window per press (`continuous = false`); never continuous recording.
 * - MoveGuard stores and uploads nothing. Recognition runs on the device when the browser offers it
 *   (`processLocally`); otherwise the browser's own speech service may process the audio, which requires the
 *   person's one-time opt-in (see voicePrefs.ts).
 * - The microphone permission prompt appears only on the first press.
 */
import type { VoiceCommand, VoiceCommandController, VoiceCommandState } from './types';
import { getVoiceCommandPrefs, voiceCommandsReady, type VoiceCommandPrefs } from './voicePrefs';

/** Minimal shape of the (not yet typed in lib.dom) SpeechRecognition instance. */
export interface RecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  processLocally?: boolean;
  onresult: ((ev: SpeechRecognitionEvent) => void) | null;
  onerror: ((ev: SpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  onaudiostart: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}

export interface RecognitionCtor {
  new (): RecognitionLike;
  available?(options: { langs: string[]; processLocally?: boolean }): Promise<string>;
}

export function getRecognitionCtor(): RecognitionCtor | null {
  if (typeof window === 'undefined') return null;
  const w = window as Window & { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

const KEYWORDS: Record<string, VoiceCommand> = {
  pause: 'pause',
  hold: 'pause',
  stop: 'stop',
  resume: 'resume',
  continue: 'resume',
  go: 'resume',
  repeat: 'repeat',
  again: 'repeat',
  next: 'next',
  skip: 'next',
};

/** Maps a transcript to the first allowed command keyword it contains ("stop" falls back to pause). */
export function parseVoiceCommand(transcript: string, allowed: readonly VoiceCommand[]): VoiceCommand | null {
  const words = transcript
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  for (const word of words) {
    const command = KEYWORDS[word];
    if (!command) continue;
    if (allowed.includes(command)) return command;
    if (command === 'stop' && allowed.includes('pause')) return 'pause';
  }
  return null;
}

const COMMAND_WORDS: Record<VoiceCommand, string> = {
  pause: 'pause',
  resume: 'resume',
  repeat: 'repeat',
  next: 'next',
  stop: 'stop',
};

export function commandHint(allowed: readonly VoiceCommand[]): string {
  const words = allowed.map((c) => `"${COMMAND_WORDS[c]}"`);
  if (words.length <= 1) return words.join('');
  return `${words.slice(0, -1).join(', ')} or ${words[words.length - 1]}`;
}

export const VOICE_MESSAGES = {
  unsupported: 'Voice commands are not available in this browser. Use the buttons on screen.',
  off: 'Voice commands are off. Turn them on to use the microphone button.',
  denied: "Microphone access is blocked. Allow it in your browser's site settings, or use the buttons on screen.",
  noMic: 'No microphone was found. Check that it is connected, or use the buttons on screen.',
  noSpeech: "Didn't catch that. Press the microphone button and try again.",
  network: "The browser's speech service could not be reached. Check your connection, or use the buttons on screen.",
  notOnDevice: 'Voice commands are not available on this device. Use the buttons on screen.',
  failed: 'Voice commands could not start. Use the buttons on screen.',
} as const;

function errorMessage(code: string): string | null {
  switch (code) {
    case 'not-allowed':
      return VOICE_MESSAGES.denied;
    case 'audio-capture':
      return VOICE_MESSAGES.noMic;
    case 'no-speech':
      return VOICE_MESSAGES.noSpeech;
    case 'network':
      return VOICE_MESSAGES.network;
    case 'service-not-allowed':
    case 'language-not-supported':
    case 'phrases-not-supported':
      return VOICE_MESSAGES.notOnDevice;
    case 'aborted':
      return null;
    default:
      return VOICE_MESSAGES.failed;
  }
}

export interface VoiceCommandOptions {
  commands: VoiceCommand[];
  onCommand: (c: VoiceCommand) => void;
}

export interface VoiceCommandDeps {
  Recognition?: RecognitionCtor | null;
  getPrefs?: () => VoiceCommandPrefs;
  permissions?: Pick<Permissions, 'query'> | null;
  lang?: string;
}

export const DEFAULT_LISTEN_MS = 6000;

export function createVoiceCommands(options: VoiceCommandOptions, deps: VoiceCommandDeps = {}): VoiceCommandController {
  const Recognition = deps.Recognition !== undefined ? deps.Recognition : getRecognitionCtor();
  const getPrefs = deps.getPrefs ?? getVoiceCommandPrefs;
  const lang = deps.lang ?? (typeof navigator !== 'undefined' && navigator.language?.toLowerCase().startsWith('en') ? navigator.language : 'en-US');
  const listeners = new Set<(s: VoiceCommandState) => void>();
  let state: VoiceCommandState = {
    supported: Recognition !== null,
    permission: 'unknown',
    listening: false,
    processing: Recognition ? 'browser_service' : 'unavailable',
    error: null,
    lastHeard: null,
  };
  let active: { rec: RecognitionLike; finish: (cmd: VoiceCommand | null, error: string | null) => void } | null = null;

  function setState(patch: Partial<VoiceCommandState>): void {
    state = { ...state, ...patch };
    for (const l of [...listeners]) l(state);
  }

  // On-device recognition: "available" only (a "downloadable" pack would need an explicit install).
  if (Recognition && typeof Recognition.available === 'function') {
    Recognition.available({ langs: [lang], processLocally: true })
      .then((status) => {
        if (status === 'available') setState({ processing: 'on_device' });
      })
      .catch(() => undefined);
  }

  const permissions = deps.permissions !== undefined ? deps.permissions : typeof navigator !== 'undefined' ? navigator.permissions ?? null : null;
  if (Recognition && permissions) {
    permissions
      .query({ name: 'microphone' as PermissionName })
      .then((status) => {
        setState({ permission: status.state });
        status.addEventListener?.('change', () => setState({ permission: status.state }));
      })
      .catch(() => undefined);
  }

  function cancel(): void {
    if (!active) return;
    const { rec, finish } = active;
    try {
      rec.abort();
    } catch {
      // already stopped
    }
    finish(null, null);
  }

  return {
    getState: () => state,

    subscribe(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    listenOnce(timeoutMs = DEFAULT_LISTEN_MS) {
      if (!Recognition) {
        setState({ error: VOICE_MESSAGES.unsupported });
        return Promise.resolve(null);
      }
      if (!voiceCommandsReady(getPrefs(), state.processing)) {
        setState({ error: VOICE_MESSAGES.off });
        return Promise.resolve(null);
      }
      cancel();
      let rec: RecognitionLike;
      try {
        rec = new Recognition();
      } catch {
        setState({ error: VOICE_MESSAGES.failed });
        return Promise.resolve(null);
      }
      rec.lang = lang;
      rec.continuous = false;
      rec.interimResults = false;
      rec.maxAlternatives = 3;
      if (state.processing === 'on_device') rec.processLocally = true;

      return new Promise<VoiceCommand | null>((resolve) => {
        let settled = false;
        const finish = (cmd: VoiceCommand | null, error: string | null): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          rec.onresult = null;
          rec.onerror = null;
          rec.onend = null;
          rec.onaudiostart = null;
          if (active?.rec === rec) active = null;
          setState({ listening: false, error, lastHeard: cmd ?? state.lastHeard });
          resolve(cmd);
          if (cmd) options.onCommand(cmd);
        };
        const timer = setTimeout(() => {
          try {
            rec.abort();
          } catch {
            // ignore
          }
          finish(null, VOICE_MESSAGES.noSpeech);
        }, Math.max(1000, timeoutMs));

        rec.onaudiostart = () => {
          if (state.permission !== 'granted') setState({ permission: 'granted' });
        };
        rec.onresult = (ev) => {
          const result = ev.results[0];
          let cmd: VoiceCommand | null = null;
          if (result) {
            for (let i = 0; i < result.length && !cmd; i++) cmd = parseVoiceCommand(result[i].transcript, options.commands);
          }
          finish(cmd, cmd ? null : `That wasn't a command. Try ${commandHint(options.commands)}.`);
        };
        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed') setState({ permission: 'denied' });
          finish(null, errorMessage(ev.error));
        };
        rec.onend = () => finish(null, VOICE_MESSAGES.noSpeech);

        active = { rec, finish };
        setState({ listening: true, error: null });
        try {
          rec.start(); // the first start shows the microphone permission prompt
        } catch {
          finish(null, VOICE_MESSAGES.failed);
        }
      });
    },

    cancel,

    dispose() {
      cancel();
    },
  };
}
