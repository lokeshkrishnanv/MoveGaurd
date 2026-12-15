/** /routine: the current routine (from the planner or a physiotherapist), or the empty / withheld states. */
import { useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { PLANNER_WITHHELD_REASON, type AdherenceSummary, type Exercise, type RoutinePlan } from '@moveguard/core';
import { Banner, Button, EmptyState, ErrorState, PlayIcon } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { RouteFallback } from '../../components/layout/RouteFallback';
import { getAudioCoach } from '../../services/audio';
import { useRepository } from '../../services/data';
import type { Repository } from '../../services/data/types';
import { userMessage } from '../../services/data/userMessage';
import { AdherenceStrip } from './AdherenceStrip';
import { LIBRARY_DRAFT_NOTICE, dosageText, formatDate, minutesText, reasonLabel, restText, sideLabel, tagLabel } from './labels';
import { clearProgress, hasProgressFor } from './routinePlayer';
import { useAsync } from './useAsync';
import './exercises.css';

interface RoutineView {
  routine: RoutinePlan | null;
  exercises: Map<string, Exercise>;
  /** the latest assessment reported pain, so no routine was planned from it */
  withheld: boolean;
  /** the latest assessment could not be scored, so no routine was planned from it */
  lastUnscored: boolean;
  adherence: AdherenceSummary | null;
}

async function loadRoutineView(repo: Repository): Promise<RoutineView> {
  const [routine, list, latest, adherence] = await Promise.all([
    repo.getCurrentRoutine(),
    repo.listExercises(),
    repo.listAssessments({ limit: 1 }),
    repo.getAdherence(7).catch(() => null),
  ]);
  let withheld = false;
  let lastUnscored = false;
  const last = latest.items[0];
  // Only an assessment newer than the routine (and not its source) can explain why no new routine exists.
  if (last && (!routine || (routine.sourceAssessmentId !== last.id && routine.createdAt < last.createdAt))) {
    const record = await repo.getAssessment(last.id);
    withheld = record.painReported;
    lastUnscored = !withheld && (record.status !== 'completed' || record.risk.status !== 'scored');
  }
  return { routine, exercises: new Map(list.map((e) => [e.id, e])), withheld, lastUnscored, adherence };
}

export default function RoutinePage() {
  const repo = useRepository();
  const view = useAsync(() => loadRoutineView(repo), [repo]);

  return (
    <div className="app-page ex-routine">
      <header className="app-page__header">
        <p className="mg-eyebrow">Routine</p>
        <h1 className="mg-display-m">Your routine</h1>
        <p className="mg-body-l mg-muted">A short set of exercises chosen from your latest assessment, about six minutes long.</p>
      </header>

      {view.status === 'loading' && <RouteFallback label="Loading your routine" />}
      {view.status === 'error' && (
        <ErrorState title="Your routine did not load" body={userMessage(view.error)} onRetry={view.retry} headingLevel={2} />
      )}
      {view.status === 'ready' && <RoutineContent view={view.data} />}
    </div>
  );
}

function RoutineContent({ view }: { view: RoutineView }) {
  const { routine, withheld, lastUnscored, adherence } = view;

  if (withheld) {
    return (
      <>
        <Banner tone="attention" title="No routine this time">
          {PLANNER_WITHHELD_REASON}
        </Banner>
        {routine && (
          <p className="mg-body-s mg-muted ex-narrow">
            Your earlier routine is still saved. Check with a professional before you return to it.
          </p>
        )}
        <div className="app-settings__actions">
          <ButtonLink to="/dashboard" variant="secondary">
            Back to the dashboard
          </ButtonLink>
          <ButtonLink to="/exercises" variant="ghost">
            Read about the exercises
          </ButtonLink>
        </div>
      </>
    );
  }

  if (!routine) {
    return (
      <EmptyState
        eyebrow="No routine yet"
        title="Routines come from an assessment"
        body={
          lastUnscored
            ? 'Your latest assessment could not be scored, so no routine was planned from it. Try the assessment again with the camera set up as described.'
            : 'Complete a movement assessment and MoveGuard plans a six-minute routine from what it observed.'
        }
        action={<ButtonLink to="/assess">Start an assessment</ButtonLink>}
        secondaryAction={
          <ButtonLink to="/exercises" variant="ghost">
            Browse the exercise library
          </ButtonLink>
        }
        headingLevel={2}
      />
    );
  }

  return <PlannedRoutine routine={routine} exercises={view.exercises} adherence={adherence} />;
}

function PlannedRoutine({ routine, exercises, adherence }: { routine: RoutinePlan; exercises: Map<string, Exercise>; adherence: AdherenceSummary | null }) {
  const navigate = useNavigate();
  const [resumable, setResumable] = useState(() => hasProgressFor(routine));
  const name = (id: string) => exercises.get(id)?.name ?? id.replace(/_/g, ' ');
  const assigned = routine.source === 'clinician';
  const pending = [...exercises.values()].some((e) => e.reviewStatus !== 'approved');

  const start = (fresh: boolean) => {
    void getAudioCoach().unlock(); // the click is the gesture browsers need before coaching can speak
    if (fresh) {
      clearProgress();
      setResumable(false);
    }
    navigate('/routine/play');
  };

  return (
    <>
      <section className="ex-routine__summary" aria-label="Routine overview">
        <dl className="ex-meta">
          <div>
            <dt>Length</dt>
            <dd>{minutesText(routine.totalSec)}</dd>
          </div>
          <div>
            <dt>Exercises</dt>
            <dd>{routine.items.length}</dd>
          </div>
          <div>
            <dt>Source</dt>
            <dd>
              {assigned ? (
                (routine.assignedByLabel ?? 'Assigned by your physiotherapist')
              ) : routine.sourceAssessmentId ? (
                <Link to={`/results/${routine.sourceAssessmentId}`}>Your assessment, {formatDate(routine.createdAt)}</Link>
              ) : (
                `Planned ${formatDate(routine.createdAt)}`
              )}
            </dd>
          </div>
        </dl>
        {routine.note && (
          <blockquote className="ex-note">
            <p className="mg-label">Note from your physiotherapist</p>
            <p>{routine.note}</p>
          </blockquote>
        )}
        <div className="app-settings__actions">
          {resumable ? (
            <>
              <Button iconStart={<PlayIcon />} onClick={() => start(false)}>
                Resume routine
              </Button>
              <Button variant="secondary" onClick={() => start(true)}>
                Start over
              </Button>
            </>
          ) : (
            <Button iconStart={<PlayIcon />} onClick={() => start(false)}>
              Start routine
            </Button>
          )}
        </div>
        <p className="mg-body-s mg-muted">If anything hurts, stop and rest. Every exercise can be skipped.</p>
      </section>

      <section className="ex-section" aria-labelledby="routine-items">
        <h2 id="routine-items" className="mg-headline">
          Exercises
        </h2>
        <ol className="ex-items">
          {routine.items.map((item, i) => (
            <li key={`${item.exerciseId}-${i}`} className="ex-items__row">
              <span className="ex-items__num mg-data" aria-hidden="true">
                {String(i + 1).padStart(2, '0')}
              </span>
              <div className="ex-items__body">
                <h3 className="mg-title">
                  <Link to={`/exercises/${item.exerciseId}`}>{name(item.exerciseId)}</Link>
                </h3>
                <p className="mg-body-s mg-muted">
                  {dosageText(item)} · {restText(item.restSec)}
                </p>
              </div>
              <p className="ex-items__reason mg-body-s">
                <span className="mg-visually-hidden">Reason: </span>
                {reasonLabel(item.reason)}
              </p>
            </li>
          ))}
        </ol>
      </section>

      {routine.rationale.length > 0 && (
        <section className="ex-section" aria-labelledby="routine-why">
          <h2 id="routine-why" className="mg-headline">
            Why these exercises
          </h2>
          <ul className="ex-why">
            {routine.rationale.map((r, i) => (
              <li key={`${r.tagId}-${i}`}>
                <p className="mg-title">
                  {r.tagId === 'general' ? 'General movement quality' : tagLabel(r.tagId)}
                  {r.side ? <span className="mg-muted">, {sideLabel(r.side)}</span> : null}
                </p>
                <p className="mg-body-s mg-muted">{r.exerciseIds.map(name).join(', ')}</p>
              </li>
            ))}
          </ul>
          <p className="mg-body-s mg-muted ex-narrow">
            Exercises are chosen by fixed rules from the movement patterns in your assessment. This is movement screening,
            not a diagnosis or a treatment plan.
          </p>
        </section>
      )}

      {adherence && (
        <section className="ex-section" aria-labelledby="routine-adherence">
          <h2 id="routine-adherence" className="mg-headline">
            Your week
          </h2>
          <AdherenceStrip summary={adherence} />
        </section>
      )}

      {pending && <p className="ex-review-note mg-body-s">{LIBRARY_DRAFT_NOTICE}</p>}
    </>
  );
}
