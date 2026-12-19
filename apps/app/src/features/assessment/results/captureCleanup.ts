/**
 * The device keeps a record of the capture session an assessment came from (IndexedDB `moveguard-sessions`).
 * Deleting the assessment removes that record too, so nothing of it stays on this device. Device-only mode also does
 * this in LocalRepository.deleteAssessment; cloud mode needs it here. Best effort: never throws.
 */
import type { AssessmentRecord } from '@moveguard/core';
import { getSessionStore } from '../../../services/session';
import type { SessionStore } from '../../../services/session/types';

export async function purgeCaptureSession(
  record: Pick<AssessmentRecord, 'id' | 'clientSessionId'>,
  store: Pick<SessionStore, 'purge'> = getSessionStore(),
): Promise<number> {
  try {
    return await store.purge((cp) => cp.assessmentId === record.id || cp.clientSessionId === record.clientSessionId);
  } catch {
    return 0; // the capture store is unavailable; "Delete all my data" still removes it
  }
}
