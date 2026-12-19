/**
 * /routine/play (FocusLayout, header link "Exit routine" → /routine; progress stays saved on this device).
 * Steps through the routine with the demonstration, set counter, hold/rest timers, Pause/Resume, previous/next,
 * skip, audio cues (AudioCoach) and push-to-talk voice commands (every command also has a button).
 * Finish → repository.logRoutine with an idempotent clientLogId; success is shown only after the save succeeds.
 */
import { useCallback, useEffect, useReducer, useRef, useState, useSyncExternalStore } from 'react';
import { useNavigate } from 'react-router';
import { PLANNER_WITHHELD_REASON, type AdherenceSummary, type CueId, type Exercise, type RoutineLog, type RoutinePlan } from '@moveguard/core';
import {
  Banner,
  Button,
  CheckIcon,
  ConfirmDialog,
  ErrorState,
  PauseIcon,
  PlayIcon,
  ProgressBar,
  ReplayIcon,
  StepBackIcon,
  StepForwardIcon,
} from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import VoiceCommandButton from '../../components/VoiceCommandButton';
import { RouteFallback } from '../../components/layout/RouteFallback';
import { getAudioCoach, preloadAudioCues, type VoiceCommand } from '../../services/audio';
import { OfflineError, useRepository } from '../../services/data';
import { newId } from '../../services/data/ids';
import { userMessage } from '../../services/data/userMessage';
import { AdherenceStrip } from './AdherenceStrip';
import { ExerciseDemo } from './ExerciseDemo';
import { clockText, dosageText, restText } from './labels';
import {
  buildRoutineLog,
  clearProgress,
  createPlayerState,
  loadProgress,
  playerReducer,
  playerTotals,
  saveProgress,
  timerRemainingMs,
  type PlayerAction,
  type PlayerState,
} from './routinePlayer';
import { loadAdherence } from './localAdherence';
import { routineAvailability } from './routineAvailability';
import { SoundControls } from './SoundControls';
import { useAsync } from './useAsync';
import './exercises.css';

const ROUTINE_CUES: CueId[] = [
  'stop_if_pain',
  'next_exercise',
  'switch_sides',
  'set_complete',
  'routine_complete',
  'rest_10s',
  'rest_15s',
  'rest_20s',
  'rest_30s',
  'rest_45s',
];
const VOICE_COMMANDS: VoiceCommand[] = ['pause', 'resume', 'next', 'repeat', 'stop'];

export default function RoutinePlayerPage() {
  const repo = useRepository();
  const data = useAsync(async () => {
    const [routine, list] = await Promise.all([repo.getCurrentRoutine(), repo.listExercises()]);
    // Reached from the dashboard, a bookmark or saved progress: the pain rule applies here too.
    const { withheld } = await routineAvailability(repo, routine);
    return { routine, exercises: new Map(list.map((e) => [e.id, e])), withheld };
  }, [repo]);

  if (data.status === 'loading') return <RouteFallback label="Loading your routine" />;
  if (data.status === 'error') {
    return (
      <div className="app-page">
        <h1 className="mg-display-m">Routine</h1>
        <ErrorState title="Your routine did not load" body={userMessage(data.error)} onRetry={data.retry} headingLevel={2} />
      </div>
    );
  }
  if (data.data.withheld) {
    return (
      <PageMessage
        eyebrow="Routine"
        title="No routine this time"
        headingLevel={1}
        actions={
          <>
            <ButtonLink to="/routine">Back to your routine</ButtonLink>
            <ButtonLink to="/dashboard" variant="secondary">
              Back to the dashboard
            </ButtonLink>
          </>
        }
      >
        <p>{PLANNER_WITHHELD_REASON}</p>
        <p className="mg-body-s mg-muted">Your earlier routine is still saved. Check with a professional before you return to it.</p>
      </PageMessage>
    );
  }
  if (!data.data.routine || data.data.routine.items.length === 0) {
    return (
      <PageMessage eyebrow="Routine" title="There is no routine to play yet" headingLevel={1} actions={<ButtonLink to="/routine">Go to your routine</ButtonLink>}>
        <p>Routines come from an assessment. Your routine page explains how to get one.</p>
      </PageMessage>
    );
  }
  return <Player plan={data.data.routine} exercises={data.data.exercises} />;
}

type SaveState =
  | { status: 'idle' }
  | { status: 'saving' }
  | { status: 'saved'; log: RoutineLog }
  | { status: 'error'; message: string };

function Player({ plan, exercises }: { plan: RoutinePlan; exercises: Map<string, Exercise> }) {
  const repo = useRepository();
  const navigate = useNavigate();
  const coach = getAudioCoach();
  const coachState = useSyncExternalStore(coach.subscribe, coach.getState);
  const [restored] = useState(() => loadProgress(plan, Date.now()));
  const [state, dispatch] = useReducer(
    (s: PlayerState, a: PlayerAction) => playerReducer(s, a, plan),
    null,
    () => restored ?? createPlayerState(plan, newId(), Date.now()),
  );
  const [now, setNow] = useState(() => Date.now());
  const [save, setSave] = useState<SaveState>({ status: 'idle' });
  const [adherence, setAdherence] = useState<AdherenceSummary | null>(null);
  const [replay, setReplay] = useState(0);
  const [confirmFinish, setConfirmFinish] = useState(false);
  const stateRef = useRef(state);
  stateRef.current = state;
  const lastAnnounced = useRef(restored?.announce?.seq ?? 0);
  const saving = useRef(false);

  const totals = playerTotals(state, plan);

  // Persist progress at every change until the session is saved.
  useEffect(() => {
    if (save.status !== 'saved') saveProgress(state);
  }, [state, save.status]);

  // Speak each new announcement once (restored announcements were already spoken).
  useEffect(() => {
    const a = state.announce;
    if (!a || a.seq <= lastAnnounced.current) return;
    lastAnnounced.current = a.seq;
    void coach.speakCue(a.cueId);
  }, [state.announce, coach]);

  useEffect(() => {
    preloadAudioCues(ROUTINE_CUES);
  }, []);

  // Countdown ticks while a timer runs.
  useEffect(() => {
    if (!state.timer || state.paused || state.timer.runningSince === null) return;
    const id = setInterval(() => {
      const t = Date.now();
      setNow(t);
      dispatch({ type: 'tick', now: t });
    }, 250);
    return () => clearInterval(id);
  }, [state.timer, state.paused]);

  // A call, app switch or tab switch pauses the routine (the coach stops speaking by itself).
  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') dispatch({ type: 'pause', now: Date.now() });
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  const doSave = useCallback(async () => {
    if (saving.current) return;
    saving.current = true;
    setSave({ status: 'saving' });
    try {
      const log = await repo.logRoutine(plan.id, buildRoutineLog(stateRef.current, plan, Date.now()));
      clearProgress();
      setSave({ status: 'saved', log });
      loadAdherence(repo, 7).then(setAdherence, () => setAdherence(null));
    } catch (err) {
      setSave({
        status: 'error',
        message:
          err instanceof OfflineError
            ? 'You appear to be offline. Your session is kept on this device and will be saved when you reconnect.'
            : userMessage(err, 'We could not save this session. It is kept on this device so you can try again.'),
      });
    } finally {
      saving.current = false;
    }
  }, [repo, plan]);

  // Finishing saves automatically (only when at least one set was done).
  useEffect(() => {
    if (state.phase === 'done' && totals.setsDone > 0 && save.status === 'idle') void doSave();
  }, [state.phase, totals.setsDone, save.status, doSave]);

  // Going back from a failed save to the exercises: the next finish saves again.
  useEffect(() => {
    if (state.phase !== 'done' && save.status === 'error') setSave({ status: 'idle' });
  }, [state.phase, save.status]);

  // Retry a failed save when the connection returns.
  useEffect(() => {
    if (save.status !== 'error') return;
    const onOnline = () => void doSave();
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
  }, [save.status, doSave]);

  /** Every button press doubles as the gesture that lets coaching audio play. */
  const act = (type: PlayerAction['type']) => {
    void coach.unlock();
    if (type === 'pause') coach.stop();
    const t = Date.now();
    setNow(t);
    dispatch({ type, now: t });
  };

  const repeat = () => {
    setReplay((n) => n + 1);
    const last = stateRef.current.announce;
    if (last) void coach.speakCue(last.cueId);
  };

  const onVoice = (command: VoiceCommand) => {
    const t = Date.now();
    if (command === 'pause' || command === 'stop') {
      coach.stop();
      dispatch({ type: 'pause', now: t });
    } else if (command === 'resume') dispatch({ type: 'resume', now: t });
    else if (command === 'next') dispatch({ type: 'next', now: t });
    else if (command === 'repeat') repeat();
  };

  if (state.phase === 'done') {
    return (
      <DoneView
        plan={plan}
        exercises={exercises}
        state={state}
        save={save}
        adherence={adherence}
        onRetry={() => void doSave()}
        onBack={() => act('previous')}
        onExit={() => {
          clearProgress();
          navigate('/routine');
        }}
      />
    );
  }

  const item = plan.items[state.index];
  const exercise = exercises.get(item.exerciseId);
  const name = exercise?.name ?? item.exerciseId.replace(/_/g, ' ');
  const progress = state.items[state.index];
  const setNumber = Math.min(progress.setsCompleted + 1, item.sets);
  const remaining = timerRemainingMs(state.timer, now);
  const isLast = state.index === plan.items.length - 1;
  const timed = !!item.holdSec;

  let statusLine: string;
  if (state.paused) statusLine = 'Paused. Press Resume routine when you are ready.';
  else if (state.phase === 'rest') statusLine = 'Rest. The next set is ready when the timer ends.';
  else if (state.phase === 'hold') statusLine = 'Timer running. Keep going until it ends.';
  else if (timed) statusLine = `Get into position, then start the ${item.holdSec} second timer.`;
  else statusLine = item.reps ? `Do ${item.reps} reps at your own pace, then mark the set complete.` : 'Do the movement at your own pace, then mark the set complete.';

  return (
    <div className="ex-player">
      <header className="ex-player__head">
        <p className="mg-eyebrow">
          Exercise {state.index + 1} of {plan.items.length}
        </p>
        <h1 className="mg-display-m">{name}</h1>
        <ProgressBar
          value={totals.setsDone}
          max={Math.max(1, totals.setsPlanned)}
          label="Routine progress"
          valueText={`${totals.setsDone} of ${totals.setsPlanned} sets done`}
          showValue
          size="sm"
        />
      </header>

      {coachState.error && (
        <Banner
          tone="caution"
          title="Coaching audio stopped"
          action={
            <Button size="sm" variant="secondary" onClick={() => void coach.unlock()}>
              Resume audio
            </Button>
          }
        >
          {coachState.error}
        </Banner>
      )}
      {restored && state.paused && <Banner tone="info">Welcome back. Your routine is paused where you left off.</Banner>}

      <div className="ex-player__grid">
        <div className="ex-player__demo">{exercise && <ExerciseDemo exercise={exercise} restartKey={replay} showRestart={false} />}</div>

        <section className="ex-player__panel" aria-label="Current set">
          <div className="ex-player__counter">
            <p className="mg-data">
              Set {setNumber} of {item.sets}
              {item.perSide ? ` · side ${state.side + 1} of 2` : ''}
            </p>
            <p className="mg-body-s mg-muted">
              {dosageText(item)} · {restText(item.restSec)}
            </p>
          </div>

          {(state.phase === 'hold' || state.phase === 'rest') && state.timer && (
            <div className={`ex-timer ex-timer--${state.phase}`}>
              <p className="mg-label">{state.phase === 'hold' ? 'Timer' : 'Rest'}</p>
              <p className="ex-timer__value mg-data-xl" aria-hidden="true">
                {clockText(remaining)}
              </p>
              <ProgressBar
                value={state.timer.totalMs - remaining}
                max={Math.max(1, state.timer.totalMs)}
                label={state.phase === 'hold' ? 'Timer progress' : 'Rest progress'}
                valueText={`${Math.ceil(remaining / 1000)} seconds left`}
                hideLabel
                size="sm"
              />
            </div>
          )}

          <p className="ex-player__status mg-body-s" role="status">
            {statusLine}
          </p>

          <div className="ex-player__primary">
            {state.paused ? (
              <Button size="lg" fullWidth iconStart={<PlayIcon />} onClick={() => act('resume')}>
                Resume routine
              </Button>
            ) : state.phase === 'rest' ? (
              <Button size="lg" fullWidth variant="secondary" onClick={() => act('skipRest')}>
                Skip rest
              </Button>
            ) : state.phase === 'hold' ? (
              <Button size="lg" fullWidth variant="secondary" iconStart={<CheckIcon />} onClick={() => act('completeSet')}>
                End timer, set done
              </Button>
            ) : timed ? (
              <Button size="lg" fullWidth iconStart={<PlayIcon />} onClick={() => act('startHold')}>
                Start {item.holdSec} s timer
              </Button>
            ) : (
              <Button size="lg" fullWidth iconStart={<CheckIcon />} onClick={() => act('completeSet')}>
                {item.perSide && state.side === 0 ? 'First side done' : 'Mark set complete'}
              </Button>
            )}
          </div>

          <div className="ex-player__controls" role="group" aria-label="Routine controls">
            {!state.paused && (
              <Button variant="secondary" size="sm" iconStart={<PauseIcon />} onClick={() => act('pause')}>
                Pause routine
              </Button>
            )}
            <Button variant="secondary" size="sm" iconStart={<ReplayIcon />} onClick={repeat}>
              Repeat demo
            </Button>
            <Button variant="ghost" size="sm" iconStart={<StepBackIcon />} onClick={() => act('previous')} disabled={state.index === 0}>
              Previous
            </Button>
            {!isLast && (
              <Button variant="ghost" size="sm" iconStart={<StepForwardIcon />} onClick={() => act('next')}>
                Next exercise
              </Button>
            )}
            <Button variant="ghost" size="sm" onClick={() => act('skipExercise')}>
              Skip exercise
            </Button>
          </div>

          <SoundControls coach={coach} state={coachState} />
          <VoiceCommandButton commands={VOICE_COMMANDS} onCommand={onVoice} />
        </section>
      </div>

      {exercise && (
        <div className="ex-player__info">
          <section aria-labelledby="player-steps">
            <h2 id="player-steps" className="mg-title">
              How to do it
            </h2>
            <ol className="ex-steps">
              {exercise.instructions.map((s, i) => (
                <li key={i}>{s}</li>
              ))}
            </ol>
          </section>
          {exercise.precautions.length > 0 && (
            <section aria-labelledby="player-care">
              <h2 id="player-care" className="mg-title">
                Precautions
              </h2>
              <ul className="ex-plainlist">
                {exercise.precautions.map((p, i) => (
                  <li key={i}>{p}</li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}

      <footer className="ex-player__foot">
        <p className="mg-body-s mg-muted">If anything hurts, stop and rest. Your progress is saved on this device as you go.</p>
        <Button variant="ghost" onClick={() => setConfirmFinish(true)}>
          Finish routine
        </Button>
      </footer>

      <ConfirmDialog
        open={confirmFinish}
        title={totals.setsDone > 0 ? 'Finish the routine now?' : 'Leave without saving?'}
        description={
          totals.setsDone > 0
            ? `You have done ${totals.setsDone} of ${totals.setsPlanned} sets. MoveGuard saves this as a partly done session.`
            : 'You have not completed any sets yet, so there is nothing to save.'
        }
        confirmLabel={totals.setsDone > 0 ? 'Finish and save' : 'Leave routine'}
        cancelLabel="Keep going"
        onCancel={() => setConfirmFinish(false)}
        onConfirm={() => {
          setConfirmFinish(false);
          if (totals.setsDone > 0) act('finish');
          else {
            clearProgress();
            navigate('/routine');
          }
        }}
      />
    </div>
  );
}

function DoneView({
  plan,
  exercises,
  state,
  save,
  adherence,
  onRetry,
  onBack,
  onExit,
}: {
  plan: RoutinePlan;
  exercises: Map<string, Exercise>;
  state: PlayerState;
  save: SaveState;
  adherence: AdherenceSummary | null;
  onRetry: () => void;
  onBack: () => void;
  onExit: () => void;
}) {
  const totals = playerTotals(state, plan);
  const allDone = totals.setsDone === totals.setsPlanned;
  const nothing = totals.setsDone === 0;
  const repo = useRepository();

  return (
    <div className="ex-player ex-player--done">
      <header className="ex-player__head">
        <p className="mg-eyebrow">Routine</p>
        <h1 className="mg-display-m">{nothing ? 'No sets completed' : allDone ? 'Routine complete' : 'Routine finished'}</h1>
        <p className="mg-body-l mg-muted">
          {totals.setsDone} of {totals.setsPlanned} sets done, {totals.itemsCompleted} of {plan.items.length} exercises complete.
        </p>
      </header>

      {nothing && (
        <div className="app-settings__actions">
          <Button onClick={onBack}>Back to the exercises</Button>
          <Button variant="secondary" onClick={onExit}>
            Leave without saving
          </Button>
        </div>
      )}

      {!nothing && (save.status === 'saving' || save.status === 'idle') && (
        <p className="mg-body" role="status">
          Saving your session…
        </p>
      )}

      {save.status === 'error' && (
        <Banner
          tone="attention"
          title="Not saved yet"
          action={
            <Button size="sm" onClick={onRetry}>
              Try again
            </Button>
          }
        >
          {save.message}
        </Banner>
      )}

      {save.status === 'saved' && (
        <>
          <Banner tone="success" title="Session saved" live>
            {repo.mode === 'local' ? 'Saved on this device.' : 'Saved to your MoveGuard account.'}{' '}
            {save.log.status === 'completed' ? 'Nice work.' : 'Partly done sessions count towards your week too.'}
          </Banner>
          {adherence && <AdherenceStrip summary={adherence} title="Your last 7 days" />}
        </>
      )}

      <section aria-labelledby="done-summary">
        <h2 id="done-summary" className="mg-title">
          Summary
        </h2>
        <ul className="ex-summary">
          {plan.items.map((item, i) => {
            const p = state.items[i];
            const done = Math.min(item.sets, p.setsCompleted);
            return (
              <li key={`${item.exerciseId}-${i}`}>
                <span>{exercises.get(item.exerciseId)?.name ?? item.exerciseId}</span>
                <span className="mg-data">
                  {done === item.sets ? (
                    <>
                      <CheckIcon size={16} aria-hidden="true" /> {done}/{item.sets} sets
                    </>
                  ) : p.skipped ? (
                    `Skipped (${done}/${item.sets} sets)`
                  ) : (
                    `${done}/${item.sets} sets`
                  )}
                </span>
              </li>
            );
          })}
        </ul>
      </section>

      {save.status === 'saved' && (
        <div className="app-settings__actions">
          <ButtonLink to="/routine">Back to your routine</ButtonLink>
          <ButtonLink to="/progress" variant="secondary">
            See your progress
          </ButtonLink>
        </div>
      )}
      {save.status === 'error' && (
        <div className="app-settings__actions">
          <Button variant="secondary" onClick={onBack}>
            Back to the exercises
          </Button>
        </div>
      )}
    </div>
  );
}
