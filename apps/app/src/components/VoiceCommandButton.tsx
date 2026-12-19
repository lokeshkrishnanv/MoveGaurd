/**
 * Push-to-talk voice command button (owned by the app-coach agent). One press listens for a few seconds; a
 * visible ring, the "Listening…" label and a polite live region show when the microphone is active. Disabled,
 * with an explanation, when the browser has no speech recognition or voice commands are not turned on.
 * Every voice command must also exist as an on-screen button on the same screen.
 */
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { ConfirmDialog, MicIcon, MicOffIcon } from '@moveguard/ui';
import {
  commandHint,
  createVoiceCommands,
  getVoiceCommandPrefs,
  setVoiceCommandPrefs,
  subscribeVoiceCommandPrefs,
  voiceCommandsReady,
  VOICE_MESSAGES,
} from '../services/audio';
import type { VoiceCommand, VoiceCommandState } from '../services/audio/types';
import './VoiceCommandButton.css';

export interface VoiceCommandButtonProps {
  commands: VoiceCommand[];
  onCommand: (command: VoiceCommand) => void;
  /** compact icon-only variant for the camera screen */
  compact?: boolean;
}

const HEARD_LABEL: Record<VoiceCommand, string> = {
  pause: 'pause',
  resume: 'resume',
  repeat: 'repeat',
  next: 'next',
  stop: 'stop',
};

export default function VoiceCommandButton({ commands, onCommand, compact = false }: VoiceCommandButtonProps) {
  const onCommandRef = useRef(onCommand);
  useEffect(() => {
    onCommandRef.current = onCommand;
  });
  const key = commands.join(',');
  const controller = useMemo(
    () => createVoiceCommands({ commands: key.split(',').filter(Boolean) as VoiceCommand[], onCommand: (c) => onCommandRef.current(c) }),
    [key],
  );
  useEffect(() => () => controller.dispose(), [controller]);
  const state = useSyncExternalStore(controller.subscribe, controller.getState);
  const prefs = useSyncExternalStore(subscribeVoiceCommandPrefs, getVoiceCommandPrefs);
  const [optIn, setOptIn] = useState(false);
  const [dismissedError, setDismissedError] = useState<string | null>(null);
  const statusId = useId();
  const hintId = useId();
  const ready = voiceCommandsReady(prefs, state.processing);
  const mic = micProblem(state);

  let status = '';
  if (state.listening) status = 'Listening…';
  else if (state.error) status = state.error;
  else if (state.lastHeard) status = `Heard "${HEARD_LABEL[state.lastHeard]}".`;

  // The camera screen hides voice commands when the browser has none (every command has an on-screen button).
  if (compact && !state.supported) return null;

  // Compact (camera screen): the opt-in hint would not fit in the toolbar, so the icon button itself opens the opt-in.
  const compactOptIn = compact && !ready && state.supported;
  const label = state.listening
    ? 'Listening… press to stop'
    : compactOptIn
      ? 'Turn on voice commands'
      : mic === 'blocked'
        ? 'Voice command (microphone blocked)'
        : mic === 'missing'
          ? 'Voice command (no microphone found)'
          : 'Voice command';
  // Compact: problems and the listening state are shown in a small bubble under the button, not only announced.
  const bubble = compact && (state.listening || (!!state.error && state.error !== dismissedError));
  const title = compact ? (!state.listening && (state.error ?? (mic === 'blocked' ? VOICE_MESSAGES.denied : null))) || label : undefined;

  return (
    <div className={['vc', compact && 'vc--compact', state.listening && 'vc--listening', mic && 'vc--mic-problem'].filter(Boolean).join(' ')}>
      <div className="vc__row">
        <button
          type="button"
          className="vc__button"
          disabled={!ready && !compactOptIn}
          aria-pressed={compactOptIn ? undefined : state.listening}
          aria-describedby={`${statusId}${ready ? '' : ` ${hintId}`}`}
          title={title}
          onClick={() => {
            setDismissedError(null);
            if (compactOptIn) setOptIn(true);
            else if (state.listening) controller.cancel();
            else void controller.listenOnce();
          }}
        >
          <span className="vc__icon" aria-hidden="true">
            {ready && !mic ? <MicIcon size={20} /> : <MicOffIcon size={20} />}
          </span>
          <span className={compact ? 'mg-visually-hidden' : 'vc__label'}>{label}</span>
        </button>
        {bubble ? (
          <div className="vc__bubble" data-tone={state.error ? 'problem' : 'info'}>
            <p id={statusId} className="vc__bubble-text" role="status" aria-live="polite">
              {status}
            </p>
            {!state.listening && (
              <button type="button" className="vc__bubble-close" onClick={() => setDismissedError(state.error)}>
                Dismiss
              </button>
            )}
          </div>
        ) : (
          <p id={statusId} className={compact ? 'mg-visually-hidden' : 'vc__status mg-body-s'} role="status" aria-live="polite">
            {status}
          </p>
        )}
      </div>
      {!ready ? (
        <p id={hintId} className={compact ? 'mg-visually-hidden' : 'vc__hint mg-body-s mg-muted'}>
          {state.supported ? 'Voice commands are off. ' : VOICE_MESSAGES.unsupported}
          {state.supported && !compact && (
            <button type="button" className="vc__link" onClick={() => setOptIn(true)}>
              Turn on voice commands
            </button>
          )}
        </p>
      ) : (
        !compact &&
        !state.listening &&
        !state.error && <p className="vc__hint mg-body-s mg-muted">Press the microphone, then say {commandHint(commands)}.</p>
      )}
      <VoiceCommandsOptInDialog
        open={optIn}
        processing={state.processing}
        onCancel={() => setOptIn(false)}
        onConfirm={() => {
          setVoiceCommandPrefs({ enabled: true, browserServiceConsent: prefs.browserServiceConsent || state.processing === 'browser_service' });
          setOptIn(false);
        }}
      />
    </div>
  );
}

/** A microphone problem the icon and tooltip should show: blocked permission, or no microphone found. */
export function micProblem(state: Pick<VoiceCommandState, 'permission' | 'error'>): 'blocked' | 'missing' | null {
  if (state.permission === 'denied' || state.error === VOICE_MESSAGES.denied) return 'blocked';
  if (state.error === VOICE_MESSAGES.noMic) return 'missing';
  return null;
}

/** Plain-language privacy explanation shown before voice commands are turned on. */
export function voiceProcessingText(processing: VoiceCommandState['processing']): string {
  if (processing === 'on_device') return 'Speech is recognised on this device. MoveGuard never records, stores or uploads audio.';
  if (processing === 'browser_service') {
    return "Your browser's speech service turns the short recording into text. In Chrome that is a Google service, so the audio may be processed on its servers. MoveGuard itself never records, stores or uploads audio.";
  }
  return VOICE_MESSAGES.unsupported;
}

export interface VoiceCommandsOptInDialogProps {
  open: boolean;
  processing: VoiceCommandState['processing'];
  onConfirm: () => void;
  onCancel: () => void;
}

/** One-time opt-in for voice commands, explaining where speech is processed. */
export function VoiceCommandsOptInDialog({ open, processing, onConfirm, onCancel }: VoiceCommandsOptInDialogProps) {
  return (
    <ConfirmDialog
      open={open}
      title="Turn on voice commands?"
      description="Say pause, resume, next or repeat instead of reaching for the screen."
      confirmLabel="Turn on voice commands"
      cancelLabel="Not now"
      onConfirm={onConfirm}
      onCancel={onCancel}
    >
      <ul className="vc-optin">
        <li>Listening starts only when you press the microphone button and stops after a few seconds.</li>
        <li>{voiceProcessingText(processing)}</li>
        <li>Your browser asks for microphone access the first time. Every voice command also has a button on screen.</li>
      </ul>
    </ConfirmDialog>
  );
}
