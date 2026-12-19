/**
 * Processing (/assess/session/:clientSessionId/processing): analyses the recorded session on device, stores the
 * assessment through the repository and continues to the results. Honest stage text, no percentages.
 */
import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router';
import type { AssessmentType } from '@moveguard/core';
import { Button, ErrorState } from '@moveguard/ui';
import { ButtonLink } from '../../components/ButtonLink';
import { PageMessage } from '../../components/PageMessage';
import { useRepository } from '../../services/data';
import {
  PROCESSING_STAGES,
  getOutbox,
  onBackOnline,
  processRecordedSession,
  stageText,
  type ProcessOutcome,
  type ProcessingStage,
} from '../../services/risk';
import { getSessionStore } from '../../services/session';
import './assessment.css';

const STORE_UNAVAILABLE = 'Recordings cannot be opened on this device right now. Please reload the app and try again.';

export default function ProcessingPage() {
  const { clientSessionId } = useParams();
  const repository = useRepository();
  const navigate = useNavigate();
  const [stage, setStage] = useState<{ stage: ProcessingStage; type: AssessmentType } | null>(null);
  const [outcome, setOutcome] = useState<ProcessOutcome | null>(null);
  const [attempt, setAttempt] = useState(0);
  const mounted = useRef(false);

  useEffect(() => {
    mounted.current = true;
    let current = true;
    if (!clientSessionId) {
      setOutcome({ kind: 'missing' });
      return;
    }
    let store;
    try {
      store = getSessionStore();
    } catch {
      setOutcome({ kind: 'error', message: STORE_UNAVAILABLE });
      return;
    }
    setOutcome(null);
    processRecordedSession(clientSessionId, {
      store,
      repository,
      outbox: getOutbox(),
      onStage: (s, type) => {
        if (mounted.current) setStage({ stage: s, type });
      },
    }).then((result) => {
      if (!current) return;
      if (result.kind === 'done') navigate(`/results/${encodeURIComponent(result.assessmentId)}`, { replace: true });
      else setOutcome(result);
    });
    return () => {
      current = false;
      mounted.current = false;
    };
  }, [clientSessionId, repository, navigate, attempt]);

  // Queued while offline: try again automatically when the network returns.
  useEffect(() => {
    if (outcome?.kind !== 'queued') return;
    return onBackOnline(() => setAttempt((n) => n + 1));
  }, [outcome]);

  const retry = () => setAttempt((n) => n + 1);

  if (!outcome) {
    const currentIndex = stage ? PROCESSING_STAGES.indexOf(stage.stage) : 0;
    const currentText = stageText(stage?.stage ?? 'tracking', stage?.type);
    return (
      <section className="proc" aria-labelledby="proc-title" aria-busy="true">
        <p className="mg-eyebrow">Processing</p>
        <h1 id="proc-title" className="mg-display-m">
          Analysing your movement
        </h1>
        <ol className="proc-stages">
          {PROCESSING_STAGES.map((s, i) => {
            const state = i < currentIndex ? 'done' : i === currentIndex ? 'current' : 'pending';
            return (
              <li key={s} className="proc-stage" data-state={state} aria-current={state === 'current' ? 'step' : undefined}>
                <span className="proc-stage__mark" aria-hidden="true" />
                <span>{stageText(s, stage?.type)}</span>
                {state === 'done' && <span className="mg-visually-hidden"> (done)</span>}
              </li>
            );
          })}
        </ol>
        <p className="mg-visually-hidden" role="status" aria-live="polite">
          {currentText}
        </p>
        <p className="mg-body-s mg-muted proc-note">
          {repository.mode === 'local'
            ? 'The analysis runs on this device. Only body positions were recorded, never video.'
            : 'Only body positions were recorded, never video.'}
        </p>
      </section>
    );
  }

  switch (outcome.kind) {
    case 'queued':
      return (
        <PageMessage
          eyebrow="Waiting for a connection"
          title="Saved on this device"
          actions={
            <>
              <Button onClick={retry}>Retry now</Button>
              <ButtonLink to="/dashboard" variant="secondary">
                Go to your dashboard
              </ButtonLink>
            </>
          }
        >
          <p role="status">Saved on this device. It will be analysed when you are back online.</p>
          <p className="mg-body-s mg-muted">You can leave this page. The recording stays on this device until it has been analysed.</p>
        </PageMessage>
      );
    case 'missing':
      return (
        <PageMessage
          eyebrow="Processing"
          title="We could not find this recording"
          actions={
            <>
              <ButtonLink to="/assess">Start a new assessment</ButtonLink>
              <ButtonLink to="/dashboard" variant="secondary">
                Go to your dashboard
              </ButtonLink>
            </>
          }
        >
          <p>It may have been discarded, or it was recorded in a different browser or on another device. Please record the assessment again.</p>
        </PageMessage>
      );
    case 'unfinished':
      return (
        <PageMessage
          eyebrow="Processing"
          title={outcome.status === 'abandoned' ? 'This recording was discarded' : 'This recording was not finished'}
          actions={
            <>
              {outcome.status !== 'abandoned' && <ButtonLink to="/assess/recover">Resume or discard it</ButtonLink>}
              <ButtonLink to={`/assess/${outcome.type}`} variant={outcome.status === 'abandoned' ? 'primary' : 'secondary'}>
                Start again
              </ButtonLink>
            </>
          }
        >
          <p>
            {outcome.status === 'abandoned'
              ? 'It was discarded or is too old to finish, so it cannot be analysed. Please record the assessment again.'
              : 'Only finished recordings can be analysed. You can resume it where it stopped, or start again.'}
          </p>
        </PageMessage>
      );
    case 'failed':
      return (
        <PageMessage
          eyebrow="Processing"
          title="This recording could not be analysed"
          actions={
            <>
              <ButtonLink to={`/assess/${outcome.type}`}>Record a fresh assessment</ButtonLink>
              <Button variant="secondary" onClick={retry}>
                Try the analysis again
              </Button>
              <ButtonLink to="/dashboard" variant="ghost">
                Go to your dashboard
              </ButtonLink>
            </>
          }
        >
          <p role="status">{outcome.message}</p>
          <p className="mg-body-s mg-muted">
            It is listed under unfinished sessions, where you can try again later or discard it.
          </p>
        </PageMessage>
      );
    case 'error':
      return (
        <section className="proc" aria-labelledby="proc-error-title">
          <p className="mg-eyebrow">Processing</p>
          <h1 id="proc-error-title" className="mg-display-m">
            Analysis did not finish
          </h1>
          <ErrorState
            title="Something stopped the analysis"
            body={<p>{outcome.message}</p>}
            onRetry={retry}
            retryLabel="Try again"
            secondaryAction={
              <ButtonLink to="/dashboard" variant="secondary">
                Go to your dashboard
              </ButtonLink>
            }
          />
        </section>
      );
    default:
      return null;
  }
}
