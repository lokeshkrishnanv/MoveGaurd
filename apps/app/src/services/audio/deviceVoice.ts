/** Device voice (Web Speech `speechSynthesis`) speaking the catalogued cue text. */
import type { CueProvider, VoiceOption } from './coach';
import { AudioBlockedError, AudioOutputError } from './errors';

function synth(): SpeechSynthesis | null {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined'
    ? window.speechSynthesis
    : null;
}

/** Voices may be empty until `voiceschanged` (Chrome). */
export function loadDeviceVoices(timeoutMs = 1500): Promise<SpeechSynthesisVoice[]> {
  const s = synth();
  if (!s) return Promise.resolve([]);
  const now = s.getVoices();
  if (now.length > 0) return Promise.resolve(now);
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      s.removeEventListener('voiceschanged', done);
      resolve(s.getVoices());
    };
    const timer = setTimeout(done, timeoutMs);
    s.addEventListener('voiceschanged', done);
  });
}

/** Cue text is English: English voices only (all voices if the device has none), local voices first. */
export function englishVoices(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice[] {
  const en = voices.filter((v) => v.lang.toLowerCase().startsWith('en'));
  const list = en.length > 0 ? en : voices;
  return [...list].sort((a, b) => Number(b.localService) - Number(a.localService));
}

function pickVoice(voices: SpeechSynthesisVoice[], voiceId: string | null): SpeechSynthesisVoice | null {
  if (voiceId) {
    const chosen = voices.find((v) => v.voiceURI === voiceId);
    if (chosen) return chosen;
  }
  const lang = typeof navigator !== 'undefined' ? navigator.language || 'en-GB' : 'en-GB';
  const candidates = englishVoices(voices);
  const sameLang = candidates.filter((v) => v.lang === lang);
  return sameLang.find((v) => v.localService) ?? candidates.find((v) => v.default) ?? candidates[0] ?? null;
}

export interface DeviceVoiceProvider extends CueProvider {
  listVoices(): Promise<VoiceOption[]>;
}

export function createDeviceVoiceProvider(): DeviceVoiceProvider {
  return {
    canSpeak: () => synth() !== null,

    async speak(cue, { voiceId, volume, signal }) {
      const s = synth();
      if (!s) throw new Error('Speech synthesis is not available.');
      const voices = await loadDeviceVoices();
      if (signal.aborted) return;
      const voice = pickVoice(voices, voiceId);
      await new Promise<void>((resolve, reject) => {
        let settled = false;
        const finish = (err?: Error): void => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          signal.removeEventListener('abort', onAbort);
          if (err) reject(err);
          else resolve();
        };
        const onAbort = (): void => {
          s.cancel();
          finish();
        };
        // Some engines never fire `end`: give up after a generous estimate so the queue cannot stall.
        const timer = setTimeout(() => {
          s.cancel();
          finish();
        }, 3000 + cue.text.length * 120);
        const u = new SpeechSynthesisUtterance(cue.text);
        if (voice) {
          u.voice = voice;
          u.lang = voice.lang;
        }
        u.volume = Math.min(1, Math.max(0, volume));
        u.onend = () => finish();
        u.onerror = (e) => {
          if (e.error === 'interrupted' || e.error === 'canceled') finish();
          else if (e.error === 'not-allowed') finish(new AudioBlockedError());
          else if (e.error === 'audio-hardware' || e.error === 'audio-busy') finish(new AudioOutputError(e.error));
          else finish(new Error(e.error));
        };
        signal.addEventListener('abort', onAbort, { once: true });
        if (s.speaking || s.pending) s.cancel(); // never overlap stray speech
        s.speak(u);
      });
    },

    async listVoices() {
      const voices = englishVoices(await loadDeviceVoices());
      return voices.map((v) => ({
        id: v.voiceURI,
        label: `${v.name}${v.localService ? '' : ' (online voice)'}`,
        provider: 'device' as const,
      }));
    },
  };
}
