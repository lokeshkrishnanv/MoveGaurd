/**
 * "MoveGuard AI coach" (Gemini explanations and Q&A, ElevenLabs speech, Adaption-trained squat model).
 * Never blocks the page: the on-device explanation is shown first and stays when the AI is unavailable or fails.
 * Nothing is sent until the person presses one of the coach's buttons. Before the first request a notice says what
 * is sent and to whom; "Continue" is remembered in this browser (services/data/aiCoachConsent).
 */
import { useCallback, useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AssessmentRecord } from '@moveguard/core';
import { Button, ConfirmDialog, ExternalIcon } from '@moveguard/ui';
import { LandingLink } from '../../../components/LandingLink';
import { AiError, getAiService, type AiStatus, type CoachExplanation, type QualityModelResult } from '../../../services/ai';
import { getAudioCoach, getVoicePack, type AudioCoach, type AudioSettings } from '../../../services/audio';
import { DEFAULT_AUDIO_SETTINGS } from '../../../services/audio/settings';
import { hasAiCoachAck, recordAiCoachAck } from '../../../services/data/aiCoachConsent';
import { MAX_QUESTION_CHARS, MAX_QUESTIONS, aiErrorMessage, loadQualityClassifier, qualityLabelText, suggestedQuestions } from './aiCoachModel';
import { ResultSection } from './ResultSection';

interface Turn {
  role: 'user' | 'coach';
  text: string;
  declined?: boolean;
  sig?: string;
}

function audioCoach(): AudioCoach | null {
  try {
    return getAudioCoach();
  } catch {
    return null;
  }
}

/**
 * Earlier turns sent with a new question. A question the coach declined (for example a medical question) is left
 * out together with its decline, so it is never passed on to the model with a later question.
 */
function conversationHistory(turns: readonly Turn[]): { role: 'user' | 'coach'; text: string }[] {
  const history: { role: 'user' | 'coach'; text: string }[] = [];
  turns.forEach((turn, i) => {
    if (turn.role === 'coach' && turn.declined) return;
    const reply = turns[i + 1];
    if (turn.role === 'user' && reply?.role === 'coach' && reply.declined) return;
    history.push({ role: turn.role, text: turn.text });
  });
  return history;
}

type Silence = 'muted' | 'volume' | 'off';

/** Why the coaching audio would not be heard (Settings → Audio), or null when Listen can play. */
function silenceReason(settings: AudioSettings): Silence | null {
  if (settings.muted) return 'muted';
  if (settings.volume <= 0) return 'volume';
  if (settings.provider === 'none') return 'off';
  return null;
}

const SILENCE_TEXT: Record<Silence, string> = {
  muted: 'Coaching audio is muted, so Listen did not send or play anything.',
  volume: 'The coaching volume is set to 0, so Listen did not send or play anything.',
  off: 'Spoken coaching is turned off on this device, so Listen did not send or play anything. Choose a voice in Settings to listen.',
};

/**
 * The ElevenLabs voice the person chose in Settings → Audio (a voice of the shipped pack or a server voice), when the
 * coach's server offers it. Anything else (a device voice, an unknown voice) uses the server's default voice.
 */
async function chosenServerVoice(settings: AudioSettings, serverVoices: readonly { id: string }[]): Promise<string | undefined> {
  let id: string | undefined;
  if (settings.provider === 'elevenlabs' && settings.voiceId) id = settings.voiceId;
  if (settings.provider === 'elevenlabs-pack' && settings.voiceId) {
    const pack = await getVoicePack().catch(() => null);
    id = pack?.voices.find((v) => v.key === settings.voiceId)?.voiceId || undefined;
  }
  return id && serverVoices.some((v) => v.id === id) ? id : undefined;
}

/** Who receives what, in the order the panel offers it (only services that are switched on are named). */
function processorNames(status: AiStatus): string {
  const names = [status.gemini.available && 'Google', status.elevenlabs.available && 'ElevenLabs'].filter((n): n is string => Boolean(n));
  return names.length === 2 ? `${names[0]} and ${names[1]} process` : names.length === 1 ? `${names[0]} processes` : '';
}

type WithNotice = (action: () => void) => void;

/** Runs the action at once when the notice was accepted before; otherwise shows the notice first. */
function useAiCoachNotice() {
  const pending = useRef<(() => void) | null>(null);
  const [open, setOpen] = useState(false);
  const withNotice = useCallback<WithNotice>((action) => {
    if (hasAiCoachAck()) {
      action();
      return;
    }
    pending.current = action;
    setOpen(true);
  }, []);
  const accept = useCallback(() => {
    recordAiCoachAck();
    setOpen(false);
    const action = pending.current;
    pending.current = null;
    action?.();
  }, []);
  const decline = useCallback(() => {
    pending.current = null;
    setOpen(false);
  }, []);
  return { withNotice, open, accept, decline };
}

function PrivacyLink({ children }: { children: string }) {
  return (
    <LandingLink path="/privacy" newTab>
      {children} <ExternalIcon size={14} title="(opens in a new tab)" />
    </LandingLink>
  );
}

/** Short, always-visible statement shown before anything is sent. */
function CoachDisclosure({ status, showModel }: { status: AiStatus; showModel: boolean }) {
  const parts: string[] = [];
  if (status.gemini.available) {
    parts.push("Explain and Ask send a summary of this assessment and your question to MoveGuard's server, which passes them to Google Gemini.");
  }
  if (status.gemini.available && status.elevenlabs.available) parts.push("Listen sends the coach's text to ElevenLabs.");
  if (showModel) parts.push('The experimental model check sends a few squat measurements to the service that runs the model.');
  parts.push('Your video, body landmarks and name are never sent.');
  return (
    <p style={{ marginTop: 'var(--mg-space-2)' }}>
      Optional: nothing is sent until you press one of the buttons. {parts.join(' ')} <PrivacyLink>Privacy policy</PrivacyLink>
    </p>
  );
}

function AiCoachNotice({
  open,
  status,
  showModel,
  onAccept,
  onDecline,
}: {
  open: boolean;
  status: AiStatus;
  showModel: boolean;
  onAccept: () => void;
  onDecline: () => void;
}) {
  const processors = processorNames(status);
  return (
    <ConfirmDialog
      open={open}
      title="Before you use the AI coach"
      description="The AI coach is optional. This is what it sends, and to whom, when you press one of its buttons."
      confirmLabel="Continue"
      cancelLabel="Not now"
      onConfirm={onAccept}
      onCancel={onDecline}
    >
      <ul className="res-list">
        {status.gemini.available && (
          <li>
            <strong>Explain and Ask</strong> send an anonymous summary of this assessment to MoveGuard&apos;s server, which passes
            it to Google Gemini to write the answer: the assessment type and camera view, your score, category and confidence,
            the movement findings and measured values, whether you reported pain, and the exercises in your routine. Ask also
            sends your question and the recent conversation.
          </li>
        )}
        {status.gemini.available && status.elevenlabs.available && (
          <li>
            <strong>Listen</strong> sends the coach&apos;s text to ElevenLabs to turn it into speech.
          </li>
        )}
        {showModel && (
          <li>
            <strong>The experimental model check</strong> sends a few squat measurements to MoveGuard&apos;s server, which passes
            them to the service that runs the model.
          </li>
        )}
        <li>
          <strong>Never sent:</strong> your video, body landmarks, the movement replay, your name or profile, dates or record IDs.
        </li>
      </ul>
      <p className="mg-body-s">
        MoveGuard&apos;s server does not store these requests.{processors && ` ${processors} them under their own terms.`}{' '}
        <PrivacyLink>Read the privacy policy</PrivacyLink>
      </p>
    </ConfirmDialog>
  );
}

export interface AiCoachPanelProps {
  record: AssessmentRecord;
  routineExerciseIds: string[];
}

export function AiCoachPanel({ record, routineExerciseIds }: AiCoachPanelProps) {
  const ai = useMemo(() => getAiService(), []);
  const [status, setStatus] = useState<AiStatus | null>(null);
  const notice = useAiCoachNotice();

  useEffect(() => {
    let cancelled = false;
    ai.getStatus()
      .then((s) => !cancelled && setStatus(s))
      .catch(
        () =>
          !cancelled &&
          setStatus({
            gemini: { available: false, model: null },
            elevenlabs: { available: false, voices: [], cuePack: false },
            adaption: { available: false, modelLabel: null },
            unreachable: true,
          }),
      );
    return () => {
      cancelled = true;
    };
  }, [ai]);

  if (!status) {
    return (
      <p className="res-coach-line mg-body-s mg-muted" role="status">
        Checking whether the AI coach is available
      </p>
    );
  }
  if (status.unreachable) return <p className="res-coach-line mg-body-s mg-muted">AI coach is available on the hosted app.</p>;
  const showModel = record.type === 'squat' && status.adaption.available;
  if (!status.gemini.available && !showModel) {
    return (
      <p className="res-coach-line mg-body-s mg-muted">
        The AI coach is not set up on this server right now. The explanation on this page was written on your device from your measurements.
      </p>
    );
  }

  return (
    <ResultSection
      id="res-coach"
      title="MoveGuard AI coach"
      intro={
        <>
          <p>A second explanation of the same measurements, in plain language. It is a screening explanation, not a diagnosis.</p>
          <CoachDisclosure status={status} showModel={showModel} />
        </>
      }
      className="res-coach"
    >
      {status.gemini.available && (
        <CoachConversation record={record} routineExerciseIds={routineExerciseIds} status={status} withNotice={notice.withNotice} />
      )}
      {showModel && <QualityModelNote record={record} withNotice={notice.withNotice} />}
      <AiCoachNotice open={notice.open} status={status} showModel={showModel} onAccept={notice.accept} onDecline={notice.decline} />
    </ResultSection>
  );
}

function CoachConversation({
  record,
  routineExerciseIds,
  status,
  withNotice,
}: AiCoachPanelProps & { status: AiStatus; withNotice: WithNotice }) {
  const ai = useMemo(() => getAiService(), []);
  const inputId = useId();
  const canSpeak = status.elevenlabs.available;
  const [explanation, setExplanation] = useState<{ state: 'idle' | 'loading' | 'ready' | 'error'; data?: CoachExplanation; error?: string }>({ state: 'idle' });
  const [turns, setTurns] = useState<Turn[]>([]);
  const [question, setQuestion] = useState('');
  const [asking, setAsking] = useState(false);
  const [askError, setAskError] = useState<string | null>(null);
  const [speaking, setSpeaking] = useState<{ key: string; phase: 'loading' | 'playing' } | null>(null);
  const [speechError, setSpeechError] = useState<string | null>(null);
  const [silenced, setSilenced] = useState<{ reason: Silence; key: string; text: string; sig: string } | null>(null);
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      audioCoach()?.stop();
    };
  }, []);

  const asked = turns.filter((t) => t.role === 'user').length;
  const remaining = Math.max(0, MAX_QUESTIONS - asked);
  const shown = explanation.data;

  async function explain() {
    setExplanation({ state: 'loading' });
    try {
      const data = await ai.explain(record, routineExerciseIds);
      if (mounted.current) setExplanation({ state: 'ready', data });
    } catch (err) {
      if (mounted.current) setExplanation({ state: 'error', error: aiErrorMessage(err) });
    }
  }

  async function ask(text: string) {
    const q = text.trim().slice(0, MAX_QUESTION_CHARS);
    if (!q || asking || remaining === 0) return;
    setAsking(true);
    setAskError(null);
    const history = conversationHistory(turns);
    setTurns((prev) => [...prev, { role: 'user', text: q }]);
    setQuestion('');
    try {
      const answer = await ai.ask(record, q, history);
      if (!mounted.current) return;
      setTurns((prev) => [...prev, { role: 'coach', text: answer.answer, declined: answer.declined, sig: answer.speechSig }]);
    } catch (err) {
      if (!mounted.current) return;
      // Drop the unanswered question so it does not count against the limit, and offer it back for editing.
      setTurns((prev) => prev.slice(0, -1));
      setQuestion(q);
      setAskError(aiErrorMessage(err));
    } finally {
      if (mounted.current) setAsking(false);
    }
  }

  /** Listen press: nothing is requested while coaching audio is muted, silent or off (the reason is shown instead). */
  function requestListen(key: string, text: string, sig: string) {
    const coach = audioCoach();
    if (!coach) {
      setSpeechError('Audio playback is not available on this device.');
      return;
    }
    const reason = silenceReason(coach.getState().settings);
    if (reason) {
      setSpeechError(null);
      setSilenced({ reason, key, text, sig });
      return;
    }
    setSilenced(null);
    withNotice(() => void listen(coach, key, text, sig));
  }

  function unsilenceAndListen() {
    const coach = audioCoach();
    if (!coach || !silenced || silenced.reason === 'off') return;
    coach.updateSettings(silenced.reason === 'muted' ? { muted: false } : { volume: DEFAULT_AUDIO_SETTINGS.volume });
    requestListen(silenced.key, silenced.text, silenced.sig);
  }

  async function listen(coach: AudioCoach, key: string, text: string, sig: string) {
    setSpeechError(null);
    setSpeaking({ key, phase: 'loading' });
    // Still inside the press: lets the browser play the audio once it arrives.
    coach.unlock().catch(() => undefined);
    try {
      const voiceId = await chosenServerVoice(coach.getState().settings, status.elevenlabs.voices);
      const blob = await ai.speak(text, sig, voiceId);
      if (!mounted.current) return;
      setSpeaking({ key, phase: 'playing' });
      await coach.playAudio(blob, { interrupt: true, label: 'MoveGuard AI coach' });
    } catch (err) {
      if (mounted.current) {
        // 429: the per-person or daily speech limit of the hosted service (apps/app/api/_lib/tts-handler.ts).
        setSpeechError(
          err instanceof AiError && err.kind === 'rate_limited'
            ? 'Spoken answers have reached their limit for now. Try again later. The text is still shown here.'
            : 'The voice could not be played right now. The text is still shown here.',
        );
      }
    } finally {
      if (mounted.current) setSpeaking((s) => (s?.key === key ? null : s));
    }
  }

  function stopSpeech() {
    audioCoach()?.stop();
    setSpeaking(null);
  }

  function listenButton(id: string, text: string, sig: string) {
    if (!canSpeak || !sig) return null;
    if (speaking?.key === id) {
      return speaking.phase === 'loading' ? (
        <Button size="sm" variant="ghost" loading loadingText="Preparing audio">
          Listen
        </Button>
      ) : (
        <Button size="sm" variant="secondary" onClick={stopSpeech}>
          Stop audio
        </Button>
      );
    }
    return (
      <Button size="sm" variant="ghost" onClick={() => requestListen(id, text, sig)} disabled={speaking !== null}>
        Listen
      </Button>
    );
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    const text = question;
    if (!text.trim()) return;
    withNotice(() => void ask(text));
  }

  return (
    <div className="res-coach__body">
      <div className="res-coach__explain">
        <p className="mg-eyebrow">
          {shown ? `Written by Gemini from your measurements · ${shown.model}` : 'Written on your device from your measurements'}
        </p>
        <p className="mg-body-l">{shown ? shown.summary : record.explanation.summary}</p>
        {(shown ? shown.observations : record.explanation.observations).length > 0 && (
          <ul className="res-list">
            {(shown ? shown.observations : record.explanation.observations).map((o, i) => (
              <li key={`${o.tagId}-${o.side ?? 'both'}-${i}`}>{o.text}</li>
            ))}
          </ul>
        )}
        {shown && shown.nextSteps.length > 0 && (
          <>
            <p className="mg-label">Suggested next steps</p>
            <ol className="res-list res-list--numbered">
              {shown.nextSteps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
          </>
        )}
        <div className="res-actions-row" aria-live="polite">
          {!shown && (
            <Button
              variant="secondary"
              onClick={() => withNotice(() => void explain())}
              loading={explanation.state === 'loading'}
              loadingText="Writing your explanation"
            >
              Explain my results
            </Button>
          )}
          {shown && listenButton('explanation', shown.speechText, shown.speechSig)}
        </div>
        {explanation.state === 'error' && (
          <p className="mg-body-s res-coach__note" role="status">
            {explanation.error} The explanation above was written on your device from the same measurements.
          </p>
        )}
      </div>

      <div className="res-coach__chat">
        <h3 className="mg-title">Ask the coach</h3>
        {turns.length > 0 && (
          <ol className="res-chat" aria-live="polite">
            {turns.map((t, i) => (
              <li key={i} className={`res-chat__turn res-chat__turn--${t.role}`}>
                <span className="mg-label">{t.role === 'user' ? 'You' : t.declined ? 'Coach (outside what it can help with)' : 'Coach'}</span>
                <p>{t.text}</p>
                {t.role === 'coach' && t.sig && !t.declined && listenButton(`turn-${i}`, t.text, t.sig)}
              </li>
            ))}
          </ol>
        )}
        {turns.length === 0 && (
          <div className="res-chat__suggestions">
            {suggestedQuestions(record.type, routineExerciseIds.length > 0).map((s) => (
              <Button key={s} size="sm" variant="secondary" onClick={() => withNotice(() => void ask(s))} disabled={asking}>
                {s}
              </Button>
            ))}
          </div>
        )}
        {remaining > 0 ? (
          <form className="res-chat__form" onSubmit={onSubmit}>
            <label htmlFor={inputId} className="mg-label">
              Your question
            </label>
            <div className="res-chat__row">
              <input
                id={inputId}
                className="res-input"
                type="text"
                value={question}
                maxLength={MAX_QUESTION_CHARS}
                onChange={(e) => setQuestion(e.target.value)}
                placeholder="For example: what does knee-in angle mean?"
                autoComplete="off"
              />
              <Button type="submit" loading={asking} loadingText="Asking" disabled={!question.trim()}>
                Send
              </Button>
            </div>
            <p className="mg-body-s mg-muted">
              {remaining} {remaining === 1 ? 'question' : 'questions'} left in this conversation. Your question is sent to Google
              Gemini, so do not include personal details.
            </p>
          </form>
        ) : (
          <p className="mg-body-s mg-muted">You have reached the limit for this conversation. Reload the page to start a new one.</p>
        )}
        {askError && (
          <p className="mg-body-s res-coach__note" role="status">
            {askError}
          </p>
        )}
      </div>
      {speechError && (
        <p className="mg-body-s res-coach__note" role="status">
          {speechError}
        </p>
      )}
      {silenced && (
        <div className="mg-body-s res-coach__note" role="status">
          <p>{SILENCE_TEXT[silenced.reason]}</p>
          {silenced.reason !== 'off' && (
            <Button size="sm" variant="secondary" onClick={unsilenceAndListen} style={{ marginTop: 'var(--mg-space-2)' }}>
              {silenced.reason === 'muted' ? 'Unmute and listen' : 'Turn the volume up and listen'}
            </Button>
          )}
        </div>
      )}
      {canSpeak && <p className="mg-body-s mg-muted">Voice by ElevenLabs. Listen sends the coach&apos;s text, never your voice, to ElevenLabs.</p>}
    </div>
  );
}

function QualityModelNote({ record, withNotice }: { record: AssessmentRecord; withNotice: WithNotice }) {
  const [state, setState] = useState<{ kind: 'idle' | 'loading' | 'unavailable' } | { kind: 'ready'; result: QualityModelResult }>({ kind: 'idle' });
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  // Sent only after a press (and the notice): the request leaves this device for the service that runs the model.
  async function check() {
    setState({ kind: 'loading' });
    try {
      const classify = await loadQualityClassifier();
      const result = classify ? await classify(record) : null;
      if (mounted.current) setState(result ? { kind: 'ready', result } : { kind: 'unavailable' });
    } catch {
      if (mounted.current) setState({ kind: 'unavailable' });
    }
  }

  return (
    <div className="res-coach__model" role="group" aria-labelledby="res-model-title">
      <h3 id="res-model-title" className="mg-title">
        Experimental model trained with Adaption
      </h3>
      {state.kind === 'ready' ? (
        <>
          <p>{qualityLabelText(state.result.label)}</p>
          <p className="mg-body-s mg-muted">
            {state.result.modelLabel}. {state.result.caveat}
          </p>
        </>
      ) : (
        <>
          <p className="mg-body-s mg-muted">
            An optional check of your squat form by an experimental model. It is not part of your score.
          </p>
          <div className="res-actions-row" aria-live="polite">
            <Button
              size="sm"
              variant="secondary"
              onClick={() => withNotice(() => void check())}
              loading={state.kind === 'loading'}
              loadingText="Checking"
            >
              Check with the experimental model
            </Button>
          </div>
          {state.kind === 'unavailable' && (
            <p className="mg-body-s res-coach__note" role="status">
              The experimental model is not available right now.
            </p>
          )}
        </>
      )}
    </div>
  );
}
