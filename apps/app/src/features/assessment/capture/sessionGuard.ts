/**
 * Stale-page protection (Part 17: avoid corrupted records; returning after several days). A capture page that was
 * left open (paused, interrupted, restored from the back/forward cache) or a second tab of the same session must
 * never overwrite a session that was finished, analysed, discarded or expired elsewhere, nor revive an expired one.
 * Pure helpers; the controller re-reads the stored session before resuming and the store refuses conflicting writes.
 */
import type { SessionCheckpoint } from '@moveguard/core';
import type { SessionConflictError } from '../../../services/session/idbStore';
import { recoveryState } from '../../../services/session/rules';
import type { SessionBlockReason } from './machine';

export interface PageSessionClaim {
  /** this page's writer id */
  writerId: string;
  /** resumed from storage and not yet written: the writer id it was stored with (null for none) */
  takeOverFrom: string | null | undefined;
  /** this page has stored the session at least once */
  hasWritten: boolean;
}

function reasonForStoredStatus(stored: Pick<SessionCheckpoint, 'status' | 'error'>): SessionBlockReason | null {
  switch (stored.status) {
    case 'completed':
    case 'processing':
      return 'finished';
    case 'failed':
      return 'failed';
    case 'abandoned':
      return stored.error === 'expired' ? 'expired' : 'abandoned';
    default:
      return null;
  }
}

/** Why the stored session can no longer be continued from this page, or null when it can. */
export function staleSessionReason(stored: SessionCheckpoint | undefined, page: PageSessionClaim, now: number = Date.now()): SessionBlockReason | null {
  if (!stored) return page.hasWritten || page.takeOverFrom !== undefined ? 'missing' : null;
  const byStatus = reasonForStoredStatus(stored);
  if (byStatus) return byStatus;
  const state = recoveryState(stored, now);
  if (state === 'expired' || state === 'version_mismatch') return state;
  const expectedWriter = page.hasWritten ? page.writerId : page.takeOverFrom;
  if (expectedWriter !== undefined && (stored.writerId ?? null) !== expectedWriter) return 'other_tab';
  return null;
}

/** The explanation for a write the store refused. */
export function blockReasonForConflict(err: SessionConflictError): SessionBlockReason {
  switch (err.reason) {
    case 'finished':
      return (err.stored && reasonForStoredStatus(err.stored)) ?? 'finished';
    case 'other_tab':
      return 'other_tab';
    case 'other_account':
      return 'other_account';
    case 'missing':
      return 'missing';
  }
}
