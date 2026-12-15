import { describe, expect, it, vi } from 'vitest';
import { createVoiceCommands, parseVoiceCommand, VOICE_MESSAGES, type RecognitionCtor, type RecognitionLike } from './voiceCommands';
import { parseVoicePackManifest, voicePackCueUrl } from './voicePack';
import type { VoiceCommand } from './types';

const ALL: VoiceCommand[] = ['pause', 'resume', 'repeat', 'next', 'stop'];

describe('parseVoiceCommand', () => {
  it.each([
    ['pause', 'pause'],
    ['Hold on a second', 'pause'],
    ['stop', 'stop'],
    ['resume please', 'resume'],
    ['continue', 'resume'],
    ["OK let's go", 'resume'],
    ['repeat that', 'repeat'],
    ['again', 'repeat'],
    ['Next!', 'next'],
    ['skip this one', 'next'],
  ])('%s → %s', (transcript, expected) => {
    expect(parseVoiceCommand(transcript, ALL)).toBe(expected);
  });

  it('ignores commands that are not allowed on this screen and unrelated speech', () => {
    expect(parseVoiceCommand('next', ['pause', 'resume'])).toBeNull();
    expect(parseVoiceCommand('stop', ['pause', 'resume'])).toBe('pause');
    expect(parseVoiceCommand('nice weather today', ALL)).toBeNull();
    expect(parseVoiceCommand('', ALL)).toBeNull();
  });
});

class FakeRecognition implements RecognitionLike {
  static last: FakeRecognition | null = null;
  lang = '';
  continuous = true;
  interimResults = true;
  maxAlternatives = 1;
  processLocally?: boolean;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: (() => void) | null = null;
  onaudiostart: (() => void) | null = null;
  started = false;
  constructor() {
    FakeRecognition.last = this;
  }
  start() {
    this.started = true;
  }
  stop() {}
  abort() {}
  say(...alternatives: string[]) {
    const result = Object.assign(
      alternatives.map((transcript) => ({ transcript, confidence: 0.9 })),
      { isFinal: true, item: (i: number) => ({ transcript: alternatives[i], confidence: 0.9 }) },
    );
    this.onresult?.({ results: [result] } as unknown as SpeechRecognitionEvent);
  }
  fail(error: string) {
    this.onerror?.({ error } as unknown as SpeechRecognitionErrorEvent);
  }
}

const Ctor = FakeRecognition as unknown as RecognitionCtor;
const ready = () => ({ enabled: true, browserServiceConsent: true });

describe('createVoiceCommands', () => {
  it('listens once (never continuously) and reports the command', async () => {
    const onCommand = vi.fn();
    const vc = createVoiceCommands({ commands: ['pause', 'next'], onCommand }, { Recognition: Ctor, getPrefs: ready, permissions: null });
    const heard = vc.listenOnce(5000);
    const rec = FakeRecognition.last!;
    expect(rec.started).toBe(true);
    expect(rec.continuous).toBe(false);
    expect(rec.interimResults).toBe(false);
    expect(vc.getState().listening).toBe(true);
    rec.say('uh', 'skip');
    await expect(heard).resolves.toBe('next');
    expect(onCommand).toHaveBeenCalledWith('next');
    expect(vc.getState()).toMatchObject({ listening: false, lastHeard: 'next', error: null, processing: 'browser_service' });
  });

  it('requires the opt-in before using the browser speech service', async () => {
    const vc = createVoiceCommands({ commands: ['pause'], onCommand: () => undefined }, {
      Recognition: Ctor,
      getPrefs: () => ({ enabled: true, browserServiceConsent: false }),
      permissions: null,
    });
    FakeRecognition.last = null;
    await expect(vc.listenOnce()).resolves.toBeNull();
    expect(FakeRecognition.last).toBeNull();
    expect(vc.getState().error).toBe(VOICE_MESSAGES.off);
  });

  it('reports unsupported browsers, denied permission and missing microphones', async () => {
    const none = createVoiceCommands({ commands: ['pause'], onCommand: () => undefined }, { Recognition: null, permissions: null });
    expect(none.getState()).toMatchObject({ supported: false, processing: 'unavailable' });
    await expect(none.listenOnce()).resolves.toBeNull();
    expect(none.getState().error).toBe(VOICE_MESSAGES.unsupported);

    const vc = createVoiceCommands({ commands: ['pause'], onCommand: () => undefined }, { Recognition: Ctor, getPrefs: ready, permissions: null });
    let p = vc.listenOnce();
    FakeRecognition.last!.fail('not-allowed');
    await expect(p).resolves.toBeNull();
    expect(vc.getState()).toMatchObject({ permission: 'denied', error: VOICE_MESSAGES.denied });
    p = vc.listenOnce();
    FakeRecognition.last!.fail('audio-capture');
    await p;
    expect(vc.getState().error).toBe(VOICE_MESSAGES.noMic);
  });

  it('times out with a short window and can be cancelled', async () => {
    vi.useFakeTimers();
    try {
      const vc = createVoiceCommands({ commands: ['pause'], onCommand: () => undefined }, { Recognition: Ctor, getPrefs: ready, permissions: null });
      const p = vc.listenOnce(2000);
      vi.advanceTimersByTime(2000);
      await expect(p).resolves.toBeNull();
      expect(vc.getState().error).toBe(VOICE_MESSAGES.noSpeech);
      const q = vc.listenOnce(2000);
      vc.cancel();
      await expect(q).resolves.toBeNull();
      expect(vc.getState()).toMatchObject({ listening: false, error: null });
    } finally {
      vi.useRealTimers();
    }
  });

  it('uses on-device recognition when the browser offers it', async () => {
    class OnDevice extends FakeRecognition {
      static available() {
        return Promise.resolve('available');
      }
    }
    const vc = createVoiceCommands({ commands: ['pause'], onCommand: () => undefined }, {
      Recognition: OnDevice as unknown as RecognitionCtor,
      getPrefs: () => ({ enabled: true, browserServiceConsent: false }),
      permissions: null,
    });
    await new Promise((r) => setTimeout(r, 0));
    expect(vc.getState().processing).toBe('on_device');
    const p = vc.listenOnce();
    expect(FakeRecognition.last!.processLocally).toBe(true);
    FakeRecognition.last!.say('pause');
    await expect(p).resolves.toBe('pause');
  });
});

describe('voice pack manifest', () => {
  it('accepts a valid manifest and rejects unsafe or empty ones', () => {
    const m = parseVoicePackManifest({
      model: 'eleven_multilingual_v2',
      generatedAt: '2026-12-15',
      attribution: 'Voice by ElevenLabs',
      voices: [{ key: 'calm', label: 'Calm', voiceId: 'abc' }, { key: '../evil', label: 'x', voiceId: 'y' }],
      cues: ['next_exercise', '../../etc'],
    });
    expect(m?.voices.map((v) => v.key)).toEqual(['calm']);
    expect(m?.cues).toEqual(['next_exercise']);
    expect(parseVoicePackManifest({ voices: [], cues: [] })).toBeNull();
    expect(parseVoicePackManifest('<html>')).toBeNull();
    expect(voicePackCueUrl('/', 'calm', 'next_exercise')).toBe('/voice/calm/next_exercise.mp3');
    expect(voicePackCueUrl('/', 'calm', '../x')).toBeNull();
  });
});
