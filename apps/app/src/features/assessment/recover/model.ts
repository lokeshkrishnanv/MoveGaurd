/** View model for the unfinished-session list (pure; unit-tested). */
import { getProtocol, type InterruptionReason, type SessionCheckpoint } from '@moveguard/core';
import { formatAge, recoveryState, sessionAgeMs, type RecoveryState } from '../../../services/session/rules';

export interface RecoveryItem {
  id: string;
  type: SessionCheckpoint['type'];
  title: string;
  state: RecoveryState;
  statusLabel: string;
  startedLabel: string;
  ageLabel: string;
  repsLabel: string;
  /** why a fresh assessment is needed (expired / protocol changed) */
  explanation: string | null;
  resumeTo: string | null;
  /** label of the resume link (running starts the take again) */
  resumeLabel: string;
  processingTo: string | null;
  /** label of the processing link: continue a waiting analysis, or try a failed one again */
  processingLabel: string;
  startFreshTo: string;
}

const REASON_LABEL: Partial<Record<InterruptionReason, string>> = {
  visibility_hidden: 'the app went into the background',
  page_hidden: 'the page was closed or left',
  camera_ended: 'the camera stopped',
  camera_muted: 'the camera became unavailable',
  device_removed: 'the camera was disconnected',
  permission_revoked: 'camera permission was removed',
  tracking_lost: 'tracking was lost',
  error: 'tracking hit an error',
};

function statusLabel(cp: SessionCheckpoint, state: RecoveryState): string {
  if (state === 'processing') return 'Recorded, waiting for analysis';
  if (state === 'failed') return 'Could not be analysed';
  if (state === 'expired') return 'Expired';
  if (state === 'version_mismatch') return 'Needs a fresh start';
  switch (cp.status) {
    case 'paused':
      return cp.interruption?.reason === 'tracking_lost' ? 'Paused: tracking was lost' : 'Paused';
    case 'interrupted': {
      const why = cp.interruption ? REASON_LABEL[cp.interruption.reason] : undefined;
      return why ? `Interrupted: ${why}` : 'Interrupted';
    }
    case 'recording':
      return 'Stopped unexpectedly';
    default:
      return 'Not finished';
  }
}

export function formatStarted(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Unknown start time';
  return d.toLocaleString(undefined, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

export function toRecoveryItem(cp: SessionCheckpoint, now: number = Date.now()): RecoveryItem {
  const state = recoveryState(cp, now);
  let title: string = cp.type;
  let required = 0;
  try {
    const p = getProtocol(cp.type);
    title = p.title;
    required = p.requiredReps;
  } catch {
    /* unknown type: keep the raw id */
  }
  const reps = Math.max(0, cp.completedRepCount);
  const unit = cp.type === 'running' ? 'foot strike' : 'rep';
  const repsLabel =
    cp.type === 'running'
      ? `${reps} ${unit}${reps === 1 ? '' : 's'} recorded`
      : `${reps} of ${required || '?'} ${unit}s completed`;
  const enc = encodeURIComponent(cp.clientSessionId);
  return {
    id: cp.clientSessionId,
    type: cp.type,
    title,
    state,
    statusLabel: statusLabel(cp, state),
    startedLabel: formatStarted(cp.startedAt),
    ageLabel: formatAge(sessionAgeMs(cp, now)),
    repsLabel,
    explanation:
      state === 'expired'
        ? 'It was started more than 72 hours ago. Your movement may have changed since then, so a fresh assessment is needed.'
        : state === 'version_mismatch'
          ? 'The assessment protocol has been updated since this session was recorded, so its reps cannot be combined with new ones.'
          : state === 'failed'
            ? 'The analysis stopped with an error, so there are no results yet. The recording is still saved on this device: try the analysis again, or start a fresh assessment.'
            : state === 'resumable' && cp.type === 'running' && reps > 0
              ? 'Running is recorded in one continuous take, so resuming starts the run again from the beginning. Your pain answer is kept.'
              : null,
    resumeTo: state === 'resumable' ? `/assess/${cp.type}/capture?resume=${enc}` : null,
    resumeLabel: cp.type === 'running' && reps > 0 ? 'Record the run again' : 'Resume',
    processingTo: state === 'processing' || state === 'failed' ? `/assess/session/${enc}/processing` : null,
    processingLabel: state === 'failed' ? 'Try analysis again' : 'Continue to results',
    startFreshTo: `/assess/${cp.type}`,
  };
}
