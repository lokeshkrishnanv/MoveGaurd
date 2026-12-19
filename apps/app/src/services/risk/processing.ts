/**
 * Processing of a recorded session (capture → results hand-off, docs/ARCHITECTURE.md §4):
 * load the checkpoint, analyse it on device, store the assessment through the repository (idempotent on
 * clientSessionId), mark the session completed. No JSX here; the Processing page renders the stages.
 */
import { extractFeatures, summarizeTracking, type AssessmentType, type SessionCheckpoint } from '@moveguard/core';
import { ApiError, OfflineError, type Repository } from '../data/types';
import { userMessage } from '../data/userMessage';
import type { SessionStore } from '../session/types';
import type { Outbox } from './outbox';

export type ProcessingStage = 'tracking' | 'measuring' | 'storing' | 'preparing';

export const PROCESSING_STAGES: readonly ProcessingStage[] = ['tracking', 'measuring', 'storing', 'preparing'];

const MEASURING_TEXT: Readonly<Record<AssessmentType, string>> = {
  jump_landing: 'Measuring knee alignment and landing',
  squat: 'Measuring knee alignment and depth',
  single_leg_squat: 'Measuring knee alignment and balance',
  running: 'Measuring your stride and knee bend',
};

/** Honest stage text shown while each step actually runs (no percentages). */
export function stageText(stage: ProcessingStage, type?: AssessmentType): string {
  switch (stage) {
    case 'tracking':
      return 'Checking tracking quality';
    case 'measuring':
      return type ? MEASURING_TEXT[type] : 'Measuring your movement';
    case 'storing':
      return 'Comparing with your baseline';
    case 'preparing':
      return 'Preparing your results';
  }
}

export type ProcessOutcome =
  /** Stored (now or earlier): show the results */
  | { kind: 'done'; assessmentId: string }
  /** Cloud mode and offline: kept on the device and queued in the outbox */
  | { kind: 'queued' }
  /** No checkpoint under this id (deleted, expired or never saved) */
  | { kind: 'missing' }
  /** The recording was not finished (still recording, paused, interrupted) or was discarded */
  | { kind: 'unfinished'; status: SessionCheckpoint['status']; type: AssessmentType }
  /** The analysis cannot succeed as things stand (stored as `failed`); the recording stays saved for a later try */
  | { kind: 'failed'; message: string; type: AssessmentType }
  /** Anything else: a user-safe message; the recording stays saved for a retry */
  | { kind: 'error'; message: string };

export interface ProcessDeps {
  store: SessionStore;
  repository: Repository;
  outbox: Outbox;
  /** Called before each stage starts, with the assessment type once known */
  onStage?: (stage: ProcessingStage, type: AssessmentType) => void;
  /** Lets the browser paint the stage text before heavy synchronous work (no-op in tests) */
  yieldToUi?: () => Promise<void>;
}

export const PROCESSING_ERROR = 'We could not analyse this recording. It is still saved on this device, so you can try again.';
const LOAD_ERROR = 'We could not open this recording on your device. Please try again.';
/** Shown for a `failed` session: the recording itself could not be measured. */
export const ANALYSIS_FAILED =
  'The movement in this recording could not be measured. This can happen when tracking was too unsteady. The recording is still saved on this device: you can try the analysis again, or record a fresh assessment.';
/** Storing kept failing: after this many attempts the session is marked `failed` (it can still be retried). */
export const MAX_PROCESSING_ATTEMPTS = 3;

/** Error codes stored on a `failed` checkpoint. */
export type ProcessingFailure = 'analysis_failed' | 'invalid_recording' | 'storage_failed';

/** A repository rejection that a retry cannot fix (the recording itself was refused). */
function isDeterministic(err: unknown): boolean {
  return err instanceof ApiError && (err.status === 400 || err.status === 422);
}

async function markFailed(store: SessionStore, cp: SessionCheckpoint, error: ProcessingFailure, attempts: number): Promise<void> {
  await store.markStatus(cp.clientSessionId, 'failed', { error, attempts }).catch(() => undefined);
}

/** Waits for the next paint so stage text is visible before synchronous analysis starts. */
export function nextPaint(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof requestAnimationFrame === 'function') requestAnimationFrame(() => setTimeout(resolve, 0));
    else setTimeout(resolve, 0);
  });
}

const UNFINISHED = new Set<SessionCheckpoint['status']>(['setup', 'ready', 'recording', 'paused', 'interrupted', 'abandoned']);

async function run(clientSessionId: string, deps: ProcessDeps): Promise<ProcessOutcome> {
  const { store, repository, outbox } = deps;
  const pause = deps.yieldToUi ?? nextPaint;

  let checkpoint: SessionCheckpoint | undefined;
  try {
    checkpoint = await store.get(clientSessionId);
  } catch {
    return { kind: 'error', message: LOAD_ERROR };
  }
  if (!checkpoint || !checkpoint.session) return { kind: 'missing' };
  const type = checkpoint.type;

  // Duplicate prevention: this session already produced a stored assessment.
  if (checkpoint.status === 'completed' && checkpoint.assessmentId) {
    outbox.remove(clientSessionId);
    return { kind: 'done', assessmentId: checkpoint.assessmentId };
  }
  if (UNFINISHED.has(checkpoint.status)) return { kind: 'unfinished', status: checkpoint.status, type };

  const session = checkpoint.session;
  const attempts = (checkpoint.attempts ?? 0) + 1;
  try {
    let features;
    try {
      deps.onStage?.('tracking', type);
      await pause();
      summarizeTracking(session, session.reps.filter((r) => r.valid).length);

      deps.onStage?.('measuring', type);
      await pause();
      features = extractFeatures(session);
    } catch {
      // The same recording fails the same way every time: say so instead of offering endless retries.
      await markFailed(store, checkpoint, 'analysis_failed', attempts);
      return { kind: 'failed', message: ANALYSIS_FAILED, type };
    }

    deps.onStage?.('storing', type);
    await pause();
    let record;
    try {
      record = await repository.createAssessment(session, features);
    } catch (err) {
      if (err instanceof OfflineError && repository.mode === 'cloud') {
        outbox.enqueue(clientSessionId);
        if (checkpoint.status !== 'processing') {
          await store.markStatus(clientSessionId, 'processing').catch(() => undefined);
        }
        return { kind: 'queued' };
      }
      if (isDeterministic(err)) {
        await markFailed(store, checkpoint, 'invalid_recording', attempts);
        return { kind: 'failed', message: ANALYSIS_FAILED, type };
      }
      if (attempts >= MAX_PROCESSING_ATTEMPTS) {
        await markFailed(store, checkpoint, 'storage_failed', attempts);
        return { kind: 'failed', message: userMessage(err, PROCESSING_ERROR), type };
      }
      await store.markStatus(clientSessionId, checkpoint.status, { attempts }).catch(() => undefined);
      return { kind: 'error', message: userMessage(err, PROCESSING_ERROR) };
    }

    deps.onStage?.('preparing', type);
    outbox.remove(clientSessionId);
    try {
      // The stored assessment holds what results need; the device copy keeps no pose frames once it is stored.
      await store.markStatus(clientSessionId, 'completed', { assessmentId: record.id, session: { ...session, frames: [] } });
    } catch {
      // The assessment is stored and submissions are idempotent, so a failed status update is harmless.
    }
    return { kind: 'done', assessmentId: record.id };
  } catch (err) {
    return { kind: 'error', message: userMessage(err, PROCESSING_ERROR) };
  }
}

const inFlight = new Map<string, Promise<ProcessOutcome>>();

/**
 * Processes one recorded session. Concurrent calls for the same id share one run (React strict mode,
 * an `online` event racing a Retry tap), so a session is never submitted twice at the same time.
 */
export function processRecordedSession(clientSessionId: string, deps: ProcessDeps): Promise<ProcessOutcome> {
  const running = inFlight.get(clientSessionId);
  if (running) return running;
  const p = run(clientSessionId, deps).finally(() => inFlight.delete(clientSessionId));
  inFlight.set(clientSessionId, p);
  return p;
}

/**
 * Retries every queued session (call when the device is back online). Returns the outcomes by session id.
 * Sessions that are gone or already stored leave the outbox.
 */
export async function flushOutbox(deps: Omit<ProcessDeps, 'onStage'>): Promise<Record<string, ProcessOutcome>> {
  const results: Record<string, ProcessOutcome> = {};
  for (const entry of deps.outbox.list()) {
    const outcome = await processRecordedSession(entry.clientSessionId, { ...deps, yieldToUi: deps.yieldToUi ?? (() => Promise.resolve()) });
    if (outcome.kind === 'missing' || outcome.kind === 'unfinished') deps.outbox.remove(entry.clientSessionId);
    results[entry.clientSessionId] = outcome;
  }
  return results;
}
