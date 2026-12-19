import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type SessionCheckpoint, type SessionStatus } from '@moveguard/core';
import { SessionConflictError } from '../../../services/session/idbStore';
import { blockReasonForConflict, staleSessionReason } from './sessionGuard';

const DAY = 86_400_000;

function stored(status: SessionStatus, patch: Partial<SessionCheckpoint> = {}, startedAgoMs = 60_000): SessionCheckpoint {
  const startedAt = new Date(Date.now() - startedAgoMs).toISOString();
  return {
    clientSessionId: 's',
    type: 'squat',
    protocolVersion: PROTOCOL_VERSION,
    status,
    startedAt,
    updatedAt: startedAt,
    completedRepCount: 2,
    session: {
      clientSessionId: 's',
      type: 'squat',
      protocolVersion: PROTOCOL_VERSION,
      view: 'frontal',
      startedAt,
      video: { width: 1280, height: 720, mirrored: false },
      frames: [],
      reps: [],
      painReported: false,
    },
    ...patch,
  };
}

const me = { writerId: 'me', takeOverFrom: undefined, hasWritten: true };

describe('staleSessionReason', () => {
  it('lets the page continue its own session', () => {
    expect(staleSessionReason(stored('paused', { writerId: 'me' }), me)).toBeNull();
    expect(staleSessionReason(stored('interrupted', { writerId: 'me' }), me)).toBeNull();
    // resumed from storage and not written yet: the writer it was stored with
    expect(staleSessionReason(stored('paused', { writerId: 'old' }), { writerId: 'me', takeOverFrom: 'old', hasWritten: false })).toBeNull();
    expect(staleSessionReason(stored('paused'), { writerId: 'me', takeOverFrom: null, hasWritten: false })).toBeNull();
    // a new session that was never stored
    expect(staleSessionReason(undefined, { writerId: 'me', takeOverFrom: undefined, hasWritten: false })).toBeNull();
  });

  it('stops a stale or second tab', () => {
    expect(staleSessionReason(stored('completed', { writerId: 'me' }), me)).toBe('finished');
    expect(staleSessionReason(stored('processing', { writerId: 'me' }), me)).toBe('finished');
    expect(staleSessionReason(stored('failed'), me)).toBe('failed');
    expect(staleSessionReason(stored('abandoned'), me)).toBe('abandoned');
    expect(staleSessionReason(stored('abandoned', { error: 'expired' }), me)).toBe('expired');
    expect(staleSessionReason(stored('recording', { writerId: 'other' }), me)).toBe('other_tab');
    expect(staleSessionReason(stored('paused', { writerId: 'other' }), { writerId: 'me', takeOverFrom: 'old', hasWritten: false })).toBe('other_tab');
    expect(staleSessionReason(undefined, me)).toBe('missing');
  });

  it('never revives a session older than 72 hours or from an older protocol', () => {
    expect(staleSessionReason(stored('paused', { writerId: 'me' }, 4 * DAY), me)).toBe('expired');
    expect(staleSessionReason(stored('paused', { writerId: 'me', protocolVersion: 'p0' }), me)).toBe('version_mismatch');
  });
});

describe('blockReasonForConflict', () => {
  it('explains each refused write', () => {
    expect(blockReasonForConflict(new SessionConflictError('finished', { status: 'completed', assessmentId: 'a' }))).toBe('finished');
    expect(blockReasonForConflict(new SessionConflictError('finished', { status: 'abandoned', error: 'expired' }))).toBe('expired');
    expect(blockReasonForConflict(new SessionConflictError('finished', { status: 'abandoned' }))).toBe('abandoned');
    expect(blockReasonForConflict(new SessionConflictError('finished', { status: 'failed' }))).toBe('failed');
    expect(blockReasonForConflict(new SessionConflictError('other_tab'))).toBe('other_tab');
    expect(blockReasonForConflict(new SessionConflictError('other_account'))).toBe('other_account');
    expect(blockReasonForConflict(new SessionConflictError('missing'))).toBe('missing');
  });
});
