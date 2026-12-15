/**
 * "MoveGuard AI coach" (Gemini explanations and Q&A, ElevenLabs speech, Adaption-trained squat model).
 * Never blocks the page: the on-device explanation is shown first and stays when the AI is unavailable or fails.
 */
import { useEffect, useId, useMemo, useRef, useState, type FormEvent } from 'react';
import type { AssessmentRecord } from '@moveguard/core';
import { Button } from '@moveguard/ui';
import { getAiService, type AiStatus, type CoachExplanation, type QualityModelResult } from '../../../services/ai';
import { getAudioCoach, type AudioCoach } from '../../../services/audio';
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

export interface AiCoachPanelProps {
  record: AssessmentRecord;
  routineExerciseIds: string[];
}

export function AiCoachPanel({ record, routineExerciseIds }: AiCoachPanelProps) {
  const ai = useMemo(() => getAiService(), []);
  const [status, setStatus] = useState<AiStatus | null>(null);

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
  if (!status.gemini.available && !status.adaption.available) {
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
      intro="A second explanation of the same measurements, in plain language. It is a screening explanation, not a diagnosis."
      className="res-coach"
    >
      {status.gemini.available && <CoachConversation record={record} routineExerciseIds={routineExerciseIds} status={status} />}
      {record.type === 'squat' && status.adaption.available && <QualityModelNote record={record} />}
    </ResultSection>
  );
}

function CoachConversation({ record, routineExerciseIds, status }: AiCoachPanelProps & { status: AiStatus }) {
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
    const history = turns.map((t) => ({ role: t.role, text: t.text }));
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

  async function listen(key: string, text: string, sig: string) {
    const coach = audioCoach();
    if (!coach) {
      setSpeechError('Audio playback is not available on this device.');
      return;
    }
    setSpeechError(null);
    setSpeaking({ key, phase: 'loading' });
    try {
      const blob = await ai.speak(text, sig);
      if (!mounted.current) return;
      setSpeaking({ key, phase: 'playing' });
      await coach.playAudio(blob, { interrupt: true, label: 'MoveGuard AI coach' });
    } catch {
      if (mounted.current) setSpeechError('The voice could not be played right now. The text is still shown here.');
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
      <Button size="sm" variant="ghost" onClick={() => void listen(id, text, sig)} disabled={speaking !== null}>
        Listen
      </Button>
    );
  }

  function onSubmit(e: FormEvent) {
    e.preventDefault();
    void ask(question);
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
            <Button variant="secondary" onClick={() => void explain()} loading={explanation.state === 'loading'} loadingText="Writing your explanation">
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
              <Button key={s} size="sm" variant="secondary" onClick={() => void ask(s)} disabled={asking}>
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
              {remaining} {remaining === 1 ? 'question' : 'questions'} left in this conversation. Do not include personal details.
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
      {canSpeak && <p className="mg-body-s mg-muted">Voice by ElevenLabs.</p>}
    </div>
  );
}

function QualityModelNote({ record }: { record: AssessmentRecord }) {
  const [result, setResult] = useState<QualityModelResult | null>(null);
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const classify = await loadQualityClassifier();
      if (!classify) return;
      try {
        const r = await classify(record);
        if (!cancelled) setResult(r);
      } catch {
        // Hidden on failure: this block is an optional experiment.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [record]);
  if (!result) return null;
  return (
    <div className="res-coach__model" role="group" aria-labelledby="res-model-title">
      <h3 id="res-model-title" className="mg-title">
        Experimental model trained with Adaption
      </h3>
      <p>{qualityLabelText(result.label)}</p>
      <p className="mg-body-s mg-muted">
        {result.modelLabel}. {result.caveat}
      </p>
    </div>
  );
}
