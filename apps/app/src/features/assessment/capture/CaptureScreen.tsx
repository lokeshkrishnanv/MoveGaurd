/** Capture flow screen: picks the view for the current phase and owns the exit / finish confirmations. */
import { useState } from 'react';
import { useNavigate } from 'react-router';
import type { AssessmentType, SessionCheckpoint } from '@moveguard/core';
import { ConfirmDialog } from '@moveguard/ui';
import type { CameraErrorKind } from '../../../services/camera/types';
import { hasUnsavedRecording, isErrorPhase } from './machine';
import { LiveView } from './LiveView';
import { BlockedPanel, CameraErrorPanel, ExplainPanel, InterruptedPanel, ProblemPanel } from './panels';
import { useCaptureController } from './useCaptureController';
import './capture.css';

export function CaptureScreen(props: { type: AssessmentType; painReported: boolean; resume?: SessionCheckpoint }) {
  const navigate = useNavigate();
  const { controller: c, snapshot: snap } = useCaptureController({
    type: props.type,
    painReported: props.painReported,
    resume: props.resume,
    onDone: (id) => {
      void navigate(`/assess/session/${encodeURIComponent(id)}/processing`, { replace: true });
    },
  });
  const [dialog, setDialog] = useState<'exit' | 'stop' | null>(null);
  const { state } = snap;
  const backTo = props.resume ? '/assess/recover' : `/assess/${props.type}`;
  const reps = snap.completedReps;

  const exitNow = (): void => {
    void navigate(backTo);
  };
  const requestExit = (): void => (hasUnsavedRecording(state) || (state.phase === 'interrupted' && state.hasRecording) ? setDialog('exit') : exitNow());
  const requestStop = (): void => setDialog('stop');

  let view;
  if (state.phase === 'explain') {
    view = (
      <ExplainPanel
        protocol={snap.protocol}
        resume={props.resume}
        modelVariant={snap.modelVariant}
        onModelChange={(v) => c.useModel(v)}
        onStart={() => c.startCamera()}
        onBack={exitNow}
      />
    );
  } else if (isErrorPhase(state.phase) && state.error?.source === 'camera') {
    view = <CameraErrorPanel kind={state.error.kind as CameraErrorKind} detail={state.error.detail} onRetry={() => c.retry()} onBack={exitNow} />;
  } else if (isErrorPhase(state.phase) && state.error) {
    view = (
      <ProblemPanel
        error={state.error}
        reps={reps}
        canUseLite={snap.modelVariant === 'full'}
        onRetry={() => c.retry()}
        onUseLite={() => {
          c.useModel('lite');
          c.retry();
        }}
        onBack={requestExit}
      />
    );
  } else if (state.phase === 'blocked') {
    const reason = state.blocked ?? 'missing';
    view = (
      <BlockedPanel
        reason={reason}
        onStartFresh={() => void navigate(`/assess/${props.type}`, { replace: true })}
        onUnfinished={() => void navigate('/assess/recover', { replace: true })}
        onResults={
          reason === 'finished'
            ? () => void navigate(`/assess/session/${encodeURIComponent(snap.clientSessionId)}/processing`, { replace: true })
            : undefined
        }
      />
    );
  } else if (state.phase === 'interrupted') {
    view = (
      <InterruptedPanel
        state={state}
        reps={reps}
        running={snap.protocol.type === 'running'}
        onResume={() => c.resume()}
        onFinish={() => c.finishNow()}
        onLeave={requestExit}
      />
    );
  } else {
    view = <LiveView controller={c} snap={snap} onExit={requestExit} onStop={requestStop} onStartFresh={() => void c.discard().then(() => navigate(`/assess/${props.type}`, { replace: true }))} />;
  }

  return (
    <>
      {view}
      <ConfirmDialog
        open={dialog === 'exit'}
        title="Leave the assessment?"
        description={
          reps > 0
            ? `Your ${reps} completed rep${reps === 1 ? ' is' : 's are'} saved on this device. You can resume within 72 hours from the assessments page.`
            : 'Nothing has been measured yet. You can start again at any time.'
        }
        confirmLabel="Leave"
        cancelLabel="Stay"
        onCancel={() => setDialog(null)}
        onConfirm={async () => {
          if (reps > 0) await c.leave();
          else await c.discard();
          setDialog(null);
          exitNow();
        }}
      />
      <ConfirmDialog
        open={dialog === 'stop'}
        title={reps > 0 ? 'Finish now?' : 'Stop the assessment?'}
        description={
          reps > 0
            ? snap.protocol.type === 'running' || reps >= snap.requiredReps
              ? `We will analyse the movement recorded so far (${reps} ${snap.protocol.type === 'running' ? 'foot strikes' : 'reps'}).`
              : `We will analyse your ${reps} completed rep${reps === 1 ? '' : 's'}. The protocol asks for ${snap.requiredReps}; fewer reps make the results less reliable.`
            : 'No reps have been recorded yet, so there is nothing to analyse.'
        }
        confirmLabel={reps > 0 ? 'Finish and analyse' : 'Stop and leave'}
        cancelLabel="Keep going"
        destructive={reps === 0}
        onCancel={() => setDialog(null)}
        onConfirm={async () => {
          setDialog(null);
          if (reps > 0) c.finishNow();
          else {
            await c.discard();
            exitNow();
          }
        }}
      />
    </>
  );
}
