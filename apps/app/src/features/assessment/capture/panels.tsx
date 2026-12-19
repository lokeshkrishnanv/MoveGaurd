/** Full-page states of the capture flow that have no live camera: explanation, errors, interruption. */
import type { AssessmentProtocol, SessionCheckpoint } from '@moveguard/core';
import { Banner, Button, CameraIcon, Disclosure, Switch } from '@moveguard/ui';
import type { ReactNode } from 'react';
import { cameraErrorCopy } from '../../../services/camera/errors';
import type { CameraErrorKind } from '../../../services/camera/types';
import { poseErrorCopy, type PoseLoadErrorKind } from '../../../services/pose/errors';
import type { PoseModelVariant } from '../../../services/pose/device';
import { formatAge, sessionAgeMs } from '../../../services/session/rules';
import { BLOCKED_COPY, interruptionCopy, PRIVACY_LINE, repsSaved, RUN_RESTART_NOTE } from './copy';
import type { CaptureState, SessionBlockReason } from './machine';

function PanelShell({ eyebrow, title, children, actions }: { eyebrow: string; title: string; children: ReactNode; actions: ReactNode }) {
  return (
    <section className="cap-page" aria-labelledby="cap-page-title">
      <div className="cap-page__inner">
        <p className="cap-page__eyebrow">{eyebrow}</p>
        <h1 id="cap-page-title" className="cap-page__title" tabIndex={-1}>
          {title}
        </h1>
        <div className="cap-page__body">{children}</div>
        <div className="cap-page__actions">{actions}</div>
      </div>
    </section>
  );
}

export function ExplainPanel(props: {
  protocol: AssessmentProtocol;
  resume?: SessionCheckpoint;
  modelVariant: PoseModelVariant;
  onModelChange(v: PoseModelVariant): void;
  onStart(): void;
  onBack(): void;
}) {
  const { protocol, resume } = props;
  const remaining = resume ? Math.max(0, protocol.requiredReps - resume.completedRepCount) : 0;
  return (
    <PanelShell
      eyebrow={protocol.title}
      title={resume ? 'Resume your assessment' : 'Camera setup'}
      actions={
        <>
          <Button variant="primary" size="lg" iconStart={<CameraIcon size={20} />} onClick={props.onStart}>
            {resume ? 'Turn on camera and resume' : 'Turn on camera'}
          </Button>
          <Button variant="ghost" onClick={props.onBack}>
            {resume ? 'Back to unfinished sessions' : 'Back to instructions'}
          </Button>
        </>
      }
    >
      <p className="cap-page__lead">{PRIVACY_LINE}</p>
      {resume && (
        <Banner
          tone="info"
          title={
            protocol.type === 'running'
              ? `Run started ${formatAge(sessionAgeMs(resume))}.`
              : `${repsSaved(resume.completedRepCount)} Started ${formatAge(sessionAgeMs(resume))}.`
          }
        >
          {protocol.type === 'running'
            ? 'Set up the camera again. Running is recorded in one continuous take, so once the checks pass and you confirm, the run starts again from the beginning. Your pain answer is kept.'
            : `Set up the camera again. Once tracking passes the checks, confirm to continue the remaining ${remaining} rep${remaining === 1 ? '' : 's'}.`}
        </Banner>
      )}
      <h2 className="cap-page__h2">Before you start</h2>
      <ol className="cap-page__steps">
        {protocol.cameraSetup.instructions.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ol>
      <p className="cap-page__note">
        Your browser will ask for permission to use the camera. The next screen checks lighting, distance and framing before anything is measured.
      </p>
      <div className="cap-page__option">
        <Switch
          label="Use the lighter tracking model"
          description="Faster on older phones and laptops (5.8 MB instead of 9.4 MB), slightly less precise."
          checked={props.modelVariant === 'lite'}
          onCheckedChange={(on) => props.onModelChange(on ? 'lite' : 'full')}
        />
      </div>
    </PanelShell>
  );
}

export function CameraErrorPanel(props: { kind: CameraErrorKind; detail: string; onRetry(): void; onBack(): void }) {
  const copy = cameraErrorCopy(props.kind);
  return (
    <PanelShell
      eyebrow="Camera"
      title={copy.title}
      actions={
        <>
          {copy.retry && (
            <Button variant="primary" onClick={props.onRetry}>
              Try again
            </Button>
          )}
          <Button variant="ghost" onClick={props.onBack}>
            Back to instructions
          </Button>
        </>
      }
    >
      <p className="cap-page__lead" role="alert">
        {copy.body}
      </p>
      <ol className="cap-page__steps">
        {copy.steps.map((s) => (
          <li key={s}>{s}</li>
        ))}
      </ol>
      {props.detail && (
        <Disclosure summary="Technical details">
          <p className="cap-page__mono">{props.detail}</p>
        </Disclosure>
      )}
    </PanelShell>
  );
}

export function ProblemPanel(props: {
  error: NonNullable<CaptureState['error']>;
  reps: number;
  canUseLite: boolean;
  onRetry(): void;
  onUseLite(): void;
  onBack(): void;
}) {
  const { error } = props;
  const save = error.source === 'save';
  const copy = save
    ? { title: 'The assessment could not be saved', body: 'Your browser did not let MoveGuard store the recording. Free some storage space or close other tabs, then try again.', retry: true }
    : poseErrorCopy(error.kind as PoseLoadErrorKind);
  return (
    <PanelShell
      eyebrow={save ? 'Saving' : 'Movement model'}
      title={copy.title}
      actions={
        <>
          {copy.retry && (
            <Button variant="primary" onClick={props.onRetry}>
              Try again
            </Button>
          )}
          {!save && props.canUseLite && (
            <Button variant="secondary" onClick={props.onUseLite}>
              Try the lighter model
            </Button>
          )}
          <Button variant="ghost" onClick={props.onBack}>
            Back to instructions
          </Button>
        </>
      }
    >
      <p className="cap-page__lead" role="alert">
        {copy.body}
      </p>
      {props.reps > 0 && <p>{repsSaved(props.reps)}</p>}
      {error.detail && (
        <Disclosure summary="Technical details">
          <p className="cap-page__mono">{error.detail}</p>
        </Disclosure>
      )}
    </PanelShell>
  );
}

export function InterruptedPanel(props: {
  state: CaptureState;
  reps: number;
  /** running: resuming starts the run again (one continuous take) */
  running?: boolean;
  onResume(): void;
  onFinish(): void;
  onLeave(): void;
}) {
  const copy = interruptionCopy(props.state.interruption, props.reps);
  const recording = props.state.hasRecording;
  const running = !!props.running;
  return (
    <PanelShell
      eyebrow="Interrupted"
      title={recording ? copy.title : 'Camera paused'}
      actions={
        <>
          <Button variant="primary" iconStart={<CameraIcon size={20} />} onClick={props.onResume}>
            {recording ? 'Resume assessment' : 'Turn the camera back on'}
          </Button>
          {recording && props.reps > 0 && (
            <Button variant="secondary" onClick={props.onFinish}>
              {running ? 'Finish and analyse this run' : `Finish with ${props.reps} rep${props.reps === 1 ? '' : 's'}`}
            </Button>
          )}
          <Button variant="ghost" onClick={props.onLeave}>
            Leave
          </Button>
        </>
      }
    >
      <p className="cap-page__lead" role="status">
        {recording ? copy.body : 'The camera stopped while MoveGuard was in the background. Turn it back on to continue the setup.'}
      </p>
      {recording && (
        <p>
          Resuming turns the camera back on and repeats the camera checks. Nothing is measured until they pass and you confirm.
          {running ? ` ${RUN_RESTART_NOTE}` : ''}
        </p>
      )}
    </PanelShell>
  );
}

/** The stored session can no longer be continued from this page (stale or second tab, expired, finished elsewhere). */
export function BlockedPanel(props: { reason: SessionBlockReason; onStartFresh(): void; onUnfinished(): void; onResults?: () => void }) {
  const copy = BLOCKED_COPY[props.reason];
  return (
    <PanelShell
      eyebrow="Unfinished session"
      title={copy.title}
      actions={
        <>
          {props.onResults ? (
            <Button variant="primary" onClick={props.onResults}>
              Go to the results
            </Button>
          ) : (
            <Button variant="primary" onClick={props.onStartFresh}>
              Start a fresh assessment
            </Button>
          )}
          <Button variant="ghost" onClick={props.onUnfinished}>
            Unfinished sessions
          </Button>
        </>
      }
    >
      <p className="cap-page__lead" role="status">
        {copy.body}
      </p>
      <p>The camera is off. Nothing more is recorded on this page.</p>
    </PanelShell>
  );
}
