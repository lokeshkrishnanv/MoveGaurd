import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { setVoiceCommandPrefs, VOICE_MESSAGES } from '../services/audio';
import type { RecognitionLike } from '../services/audio/voiceCommands';
import VoiceCommandButton, { micProblem } from './VoiceCommandButton';

/** Fake SpeechRecognition: records every instance so the test can fire its events. */
class FakeRecognition implements RecognitionLike {
  static instances: FakeRecognition[] = [];
  lang = '';
  continuous = false;
  interimResults = false;
  maxAlternatives = 1;
  onresult: RecognitionLike['onresult'] = null;
  onerror: RecognitionLike['onerror'] = null;
  onend: RecognitionLike['onend'] = null;
  onaudiostart: RecognitionLike['onaudiostart'] = null;
  constructor() {
    FakeRecognition.instances.push(this);
  }
  start(): void {}
  stop(): void {}
  abort(): void {}
  fail(error: string): void {
    this.onerror?.({ error } as SpeechRecognitionErrorEvent);
  }
}

type SpeechWindow = Window & { SpeechRecognition?: unknown; webkitSpeechRecognition?: unknown };

/** True when the element or an ancestor is hidden visually (screen-reader-only). */
function visuallyHidden(el: Element | null): boolean {
  for (let n = el; n; n = n.parentElement) if (n.classList.contains('mg-visually-hidden')) return true;
  return false;
}

async function pressAndFail(error: string): Promise<HTMLButtonElement> {
  const button = screen.getByRole('button', { name: /voice command/i }) as HTMLButtonElement;
  fireEvent.click(button);
  const rec = FakeRecognition.instances.at(-1)!;
  await act(async () => rec.fail(error));
  return button;
}

describe('VoiceCommandButton (compact, camera screen)', () => {
  beforeEach(() => {
    FakeRecognition.instances = [];
    (window as SpeechWindow).SpeechRecognition = FakeRecognition;
    setVoiceCommandPrefs({ enabled: true, browserServiceConsent: true });
  });
  afterEach(() => {
    cleanup();
    delete (window as SpeechWindow).SpeechRecognition;
    setVoiceCommandPrefs({ enabled: false, browserServiceConsent: false });
  });

  it('shows a blocked microphone visibly, with the icon state and tooltip', async () => {
    render(<VoiceCommandButton commands={['pause', 'resume']} onCommand={() => undefined} compact />);
    const button = await pressAndFail('not-allowed');
    const message = screen.getByText(VOICE_MESSAGES.denied);
    expect(visuallyHidden(message)).toBe(false);
    expect(button.title).toBe(VOICE_MESSAGES.denied);
    expect(button).toHaveProperty('textContent', 'Voice command (microphone blocked)');
    expect(button.closest('.vc')?.classList.contains('vc--mic-problem')).toBe(true);
    // the message can be dismissed; the tooltip keeps explaining the blocked microphone
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(visuallyHidden(screen.getByText(VOICE_MESSAGES.denied))).toBe(true);
    expect(button.title).toBe(VOICE_MESSAGES.denied);
  });

  it('shows a disconnected microphone visibly', async () => {
    render(<VoiceCommandButton commands={['pause']} onCommand={() => undefined} compact />);
    const button = await pressAndFail('audio-capture');
    expect(visuallyHidden(screen.getByText(VOICE_MESSAGES.noMic))).toBe(false);
    expect(button.title).toBe(VOICE_MESSAGES.noMic);
    expect(button.textContent).toBe('Voice command (no microphone found)');
  });

  it('shows "Listening…" visibly while the microphone is on', () => {
    render(<VoiceCommandButton commands={['pause']} onCommand={() => undefined} compact />);
    fireEvent.click(screen.getByRole('button', { name: /voice command/i }));
    expect(visuallyHidden(screen.getByText('Listening…'))).toBe(false);
  });

  it('is hidden on the camera screen when the browser has no speech recognition', () => {
    delete (window as SpeechWindow).SpeechRecognition;
    const { container } = render(<VoiceCommandButton commands={['pause']} onCommand={() => undefined} compact />);
    expect(container.innerHTML).toBe('');
  });

  it('keeps the full-size button (routine player) explaining the state in text', async () => {
    render(<VoiceCommandButton commands={['pause']} onCommand={() => undefined} />);
    await pressAndFail('not-allowed');
    expect(visuallyHidden(screen.getByText(VOICE_MESSAGES.denied))).toBe(false);
  });
});

describe('micProblem', () => {
  it('maps permission and errors to the icon state', () => {
    expect(micProblem({ permission: 'denied', error: null })).toBe('blocked');
    expect(micProblem({ permission: 'unknown', error: VOICE_MESSAGES.denied })).toBe('blocked');
    expect(micProblem({ permission: 'granted', error: VOICE_MESSAGES.noMic })).toBe('missing');
    expect(micProblem({ permission: 'granted', error: VOICE_MESSAGES.noSpeech })).toBeNull();
  });
});
