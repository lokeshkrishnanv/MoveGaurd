/** Results for one stored assessment (/results/:assessmentId). Calm, detailed, never a diagnosis (MASTER_PROMPT Part 8). */
import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Banner, Button, ConfirmDialog, ErrorState, LoadingScreen, useToast } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { useRepository, userMessage } from '../../services/data';
import { AiCoachPanel } from './results/AiCoachPanel';
import { BaselineSection } from './results/BaselineSection';
import { purgeCaptureSession } from './results/captureCleanup';
import { buildSummaryText } from './results/summaryText';
import { Measurements } from './results/Measurements';
import { PatternList } from './results/PatternList';
import { ReplaySection } from './results/ReplaySection';
import { ResultSection } from './results/ResultSection';
import { RetakeSection } from './results/RetakeSection';
import { ScoreOverview } from './results/ScoreOverview';
import { ASSESSMENT_NAMES, SIMULATION_BANNER, formatDateTime, isRetake, isSimulated } from './results/resultsModel';
import { useResultsData } from './results/useResultsData';
import type { AssessmentRecord, RoutinePlan } from '@moveguard/core';
import './results/results.css';

export default function ResultsPage() {
  const { assessmentId } = useParams();
  const { state, reload, setBaselines } = useResultsData(assessmentId);
  const local = useRepository().mode === 'local';

  if (state.status === 'loading') return <LoadingScreen status="Loading your results" />;
  if (state.status === 'not_found') {
    return (
      <PageMessage
        eyebrow="Results"
        title="We could not find this assessment"
        actions={
          <>
            <ButtonLink to="/assess">Start a new assessment</ButtonLink>
            <ButtonLink to="/progress" variant="secondary">
              See your progress
            </ButtonLink>
          </>
        }
      >
        <p>
          It may have been deleted, or the link may be incomplete.
          {local && ' Assessments are stored only on the device where they were recorded.'}
        </p>
      </PageMessage>
    );
  }
  if (state.status === 'error') {
    return (
      <div className="mg-results">
        <h1 className="mg-display-m">Your results</h1>
        <ErrorState title="We could not load this assessment" body={<p>{state.message}</p>} onRetry={reload} retryLabel="Try again" />
      </div>
    );
  }
  return (
    <Results
      record={state.record}
      baselines={state.baselines}
      baselineRecord={state.baselineRecord}
      routine={state.routine}
      onBaselinesChange={setBaselines}
    />
  );
}

interface ResultsProps {
  record: AssessmentRecord;
  baselines: Parameters<typeof BaselineSection>[0]['baselines'];
  baselineRecord: AssessmentRecord | null;
  routine: RoutinePlan | null;
  onBaselinesChange: Parameters<typeof BaselineSection>[0]['onBaselinesChange'];
}

function Results({ record, baselines, baselineRecord, routine, onBaselinesChange }: ResultsProps) {
  const repository = useRepository();
  const navigate = useNavigate();
  const toast = useToast();
  const [deleting, setDeleting] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const retake = isRetake(record);
  const name = ASSESSMENT_NAMES[record.type];
  const routineIds = routine ? routine.items.map((i) => i.exerciseId) : [];

  /** Plain text of the results (score, patterns, next steps; no names or IDs) for a message or notes. */
  async function copySummary() {
    try {
      if (!navigator.clipboard?.writeText) throw new Error('unavailable');
      await navigator.clipboard.writeText(buildSummaryText(record));
      toast.show({ title: 'Summary copied', tone: 'success' });
    } catch {
      toast.show({ title: 'This browser did not allow copying. You can print the results instead.', tone: 'caution' });
    }
  }

  async function remove() {
    setDeleteError(null);
    try {
      await repository.deleteAssessment(record.id);
      await purgeCaptureSession(record);
      setDeleting(false);
      toast.show({ title: 'Assessment deleted', tone: 'success' });
      navigate('/dashboard', { replace: true });
    } catch (err) {
      setDeleteError(userMessage(err, 'We could not delete this assessment. Please try again.'));
    }
  }

  return (
    <article className="mg-results" aria-labelledby="res-title">
      {isSimulated(record) && (
        <Banner tone="attention" title={SIMULATION_BANNER}>
          This record was generated from synthetic movement for testing. It is not a measurement of a person.
        </Banner>
      )}

      <header className="res-header">
        <p className="mg-eyebrow">
          {name} · {formatDateTime(record.createdAt)}
        </p>
        <h1 id="res-title" className="mg-display-m">
          {retake ? `We need another ${name.toLowerCase()} recording` : `Your ${name.toLowerCase()} results`}
        </h1>
        <p className="mg-body-l res-header__summary">{record.explanation.summary}</p>
        <div className="res-actions-row res-header__actions">
          <ButtonLink to={`/assess/${record.type}`} variant={retake ? 'primary' : 'secondary'}>
            {retake ? 'Retake this assessment' : 'Retake'}
          </ButtonLink>
          <ButtonLink to="/assess" variant="ghost">
            New assessment
          </ButtonLink>
          <Button variant="ghost" onClick={() => window.print()}>
            Print
          </Button>
          <Button variant="ghost" onClick={() => void copySummary()}>
            Copy summary
          </Button>
          <Button variant="ghost" onClick={() => setDeleting(true)}>
            Delete
          </Button>
        </div>
      </header>

      {record.painReported && (
        <Banner tone="caution" title="You reported pain before this assessment">
          Please speak with a qualified healthcare professional, such as a physiotherapist or doctor, before relying on this result or starting
          new exercises. No exercise routine was generated for this assessment.
        </Banner>
      )}

      {retake ? (
        <>
          <RetakeSection record={record} />
          <ReplaySection record={record} title="What the camera saw" />
        </>
      ) : (
        <>
          <ScoreOverview record={record} />
          <PatternList record={record} />
          <ReplaySection record={record} />
          <Measurements record={record} />
          <BaselineSection record={record} baselines={baselines} baselineRecord={baselineRecord} onBaselinesChange={onBaselinesChange} />
          <ResultSection id="res-next" title="Suggested next steps" intro="Based only on the patterns measured in this assessment.">
            <ol className="res-list res-list--numbered res-next">
              {record.explanation.nextSteps.map((s) => (
                <li key={s}>{s}</li>
              ))}
            </ol>
            {record.routineId && !record.painReported && (
              <div className="res-routine">
                <p>
                  {routine?.id === record.routineId
                    ? `Your recommended routine has ${routine.items.length} exercises and takes about ${Math.max(1, Math.round(routine.totalSec / 60))} minutes.`
                    : 'A routine was planned from this assessment. Your routine page always shows your current plan.'}
                </p>
                <ButtonLink to="/routine">View your routine</ButtonLink>
              </div>
            )}
            {record.painReported && <p className="mg-body-s mg-muted">No routine was generated because you reported pain.</p>}
          </ResultSection>
          <AiCoachPanel record={record} routineExerciseIds={routineIds} />
        </>
      )}

      <footer className="res-footer mg-body-s mg-muted">
        <p>{record.explanation.disclaimer}</p>
        <p>
          {repository.mode === 'local' ? 'Stored on this device as body positions only, never video.' : 'Stored as body positions only, never video.'}{' '}
          <Link to="/progress">See all your assessments</Link>.
        </p>
      </footer>

      <ConfirmDialog
        open={deleting}
        title="Delete this assessment?"
        description={`This removes the ${name.toLowerCase()} assessment from ${formatDateTime(record.createdAt)} and its replay. If it is your baseline, the baseline is cleared too. This cannot be undone.`}
        confirmLabel="Delete assessment"
        busyLabel="Deleting"
        destructive
        onConfirm={remove}
        onCancel={() => {
          setDeleting(false);
          setDeleteError(null);
        }}
        error={deleteError}
      />
    </article>
  );
}
