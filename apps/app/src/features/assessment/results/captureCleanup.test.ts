import { describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type SessionCheckpoint } from '@moveguard/core';
import { MemorySessionStore } from '../../../services/session';
import { purgeCaptureSession } from './captureCleanup';

function cp(id: string, assessmentId?: string): SessionCheckpoint {
  const startedAt = new Date().toISOString();
  return {
    clientSessionId: id,
    type: 'squat',
    protocolVersion: PROTOCOL_VERSION,
    status: assessmentId ? 'completed' : 'paused',
    startedAt,
    updatedAt: startedAt,
    completedRepCount: 1,
    session: { clientSessionId: id, type: 'squat', protocolVersion: PROTOCOL_VERSION, view: 'frontal', startedAt, video: { width: 1, height: 1, mirrored: false }, frames: [], reps: [], painReported: false },
    ...(assessmentId ? { assessmentId } : {}),
  };
}

describe('purgeCaptureSession', () => {
  it("removes only the deleted assessment's capture session", async () => {
    const store = new MemorySessionStore();
    await store.save(cp('s1', 'a1'));
    await store.save(cp('s2', 'a2'));
    await store.save(cp('s3'));
    expect(await purgeCaptureSession({ id: 'a1', clientSessionId: 's1' }, store)).toBe(1);
    expect(await store.get('s1')).toBeUndefined();
    expect(await store.get('s2')).toBeDefined();
    expect(await store.get('s3')).toBeDefined();
  });

  it('never throws when the capture store is unavailable', async () => {
    const broken = { purge: async () => Promise.reject(new Error('blocked')) };
    expect(await purgeCaptureSession({ id: 'a', clientSessionId: 's' }, broken)).toBe(0);
  });
});
