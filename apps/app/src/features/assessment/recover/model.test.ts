import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type SessionCheckpoint } from '@moveguard/core';
import { toRecoveryItem } from './model';

const NOW = Date.parse('2026-12-15T10:00:00.000Z');

function cp(patch: Partial<SessionCheckpoint>, startedAgoH = 2): SessionCheckpoint {
  const startedAt = new Date(NOW - startedAgoH * 3600_000).toISOString();
  return {
    clientSessionId: 'abc 1',
    type: 'squat',
    protocolVersion: PROTOCOL_VERSION,
    status: 'interrupted',
    startedAt,
    updatedAt: startedAt,
    completedRepCount: 3,
    interruption: { reason: 'camera_ended', at: startedAt },
    session: {
      clientSessionId: 'abc 1',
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

describe('recovery view model', () => {
  it('offers resume for a recent interrupted session with a clear status', () => {
    const item = toRecoveryItem(cp({}), NOW);
    expect(item.state).toBe('resumable');
    expect(item.statusLabel).toBe('Interrupted: the camera stopped');
    expect(item.repsLabel).toBe('3 of 8 reps completed');
    expect(item.ageLabel).toBe('2 hours ago');
    expect(item.resumeTo).toBe('/assess/squat/capture?resume=abc%201');
    expect(item.processingTo).toBeNull();
  });

  it('routes processing sessions onwards instead of resuming them', () => {
    const item = toRecoveryItem(cp({ status: 'processing' }), NOW);
    expect(item.resumeTo).toBeNull();
    expect(item.processingTo).toBe('/assess/session/abc%201/processing');
  });

  it('explains expired and protocol-changed sessions', () => {
    const expired = toRecoveryItem(cp({}, 80), NOW);
    expect(expired.state).toBe('expired');
    expect(expired.explanation).toMatch(/72 hours/);
    expect(expired.resumeTo).toBeNull();
    const changed = toRecoveryItem(cp({ protocolVersion: 'p0' }), NOW);
    expect(changed.state).toBe('version_mismatch');
    expect(changed.explanation).toMatch(/updated/);
  });

  it('labels running progress in foot strikes', () => {
    const item = toRecoveryItem(cp({ type: 'running', completedRepCount: 1, status: 'paused', interruption: undefined }), NOW);
    expect(item.repsLabel).toBe('1 foot strike recorded');
    expect(item.statusLabel).toBe('Paused');
  });
});
