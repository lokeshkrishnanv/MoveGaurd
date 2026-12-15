import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { beforeEach, describe, expect, it } from 'vitest';
import { PROTOCOL_VERSION, type SessionCheckpoint, type SessionStatus } from '@moveguard/core';
import { IdbSessionStore, MemorySessionStore, SessionNotFoundError } from './idbStore';
import { framesThroughLastRep, recoveryState } from './rules';
import { SESSION_MAX_AGE_MS } from './types';

const HOUR = 3600_000;

function checkpoint(id: string, status: SessionStatus, startedAgoMs: number, updatedAt = new Date().toISOString()): SessionCheckpoint {
  const startedAt = new Date(Date.now() - startedAgoMs).toISOString();
  return {
    clientSessionId: id,
    type: 'squat',
    protocolVersion: PROTOCOL_VERSION,
    status,
    startedAt,
    updatedAt,
    completedRepCount: 1,
    session: {
      clientSessionId: id,
      type: 'squat',
      protocolVersion: PROTOCOL_VERSION,
      view: 'frontal',
      startedAt,
      video: { width: 1280, height: 720, mirrored: true },
      frames: [
        { t: 0, landmarks: null, world: null },
        { t: 33, landmarks: null, world: null },
      ],
      reps: [{ index: 0, startT: 0, endT: 33, events: {}, valid: true }],
      painReported: false,
    },
  };
}

describe.each([
  ['IdbSessionStore', () => new IdbSessionStore()],
  ['MemorySessionStore', () => new MemorySessionStore()],
])('%s', (_name, make) => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
  });

  it('saves and reads back a checkpoint', async () => {
    const store = make();
    const cp = checkpoint('a', 'recording', HOUR);
    await store.save(cp);
    const got = await store.get('a');
    expect(got).toEqual(cp);
    expect(await store.get('missing')).toBeUndefined();
  });

  it('upserts atomically per session (latest write wins)', async () => {
    const store = make();
    await store.save(checkpoint('a', 'recording', HOUR));
    await store.save({ ...checkpoint('a', 'paused', HOUR), completedRepCount: 3 });
    const got = await store.get('a');
    expect(got?.status).toBe('paused');
    expect(got?.completedRepCount).toBe(3);
  });

  it('lists unfinished sessions newest first and leaves out finished ones', async () => {
    const store = make();
    await store.save(checkpoint('old', 'paused', HOUR, '2026-12-15T08:00:00.000Z'));
    await store.save(checkpoint('new', 'interrupted', HOUR, '2026-12-15T09:00:00.000Z'));
    await store.save(checkpoint('proc', 'processing', HOUR, '2026-12-15T08:30:00.000Z'));
    await store.save(checkpoint('done', 'completed', HOUR));
    await store.save(checkpoint('gone', 'abandoned', HOUR));
    await store.save(checkpoint('bad', 'failed', HOUR));
    const ids = (await store.listUnfinished()).map((c) => c.clientSessionId);
    expect(ids).toEqual(['new', 'proc', 'old']);
  });

  it('marks status with a patch and refreshes updatedAt', async () => {
    const store = make();
    await store.save(checkpoint('a', 'processing', HOUR, '2026-01-01T00:00:00.000Z'));
    await store.markStatus('a', 'completed', { assessmentId: 'asm-1' });
    const got = await store.get('a');
    expect(got).toMatchObject({ status: 'completed', assessmentId: 'asm-1', clientSessionId: 'a' });
    expect(got!.updatedAt > '2026-01-01T00:00:00.000Z').toBe(true);
    await expect(store.markStatus('nope', 'failed')).rejects.toBeInstanceOf(SessionNotFoundError);
  });

  it('expires unfinished recordings older than 72 h, but never processing or finished sessions', async () => {
    const store = make();
    await store.save(checkpoint('fresh', 'paused', HOUR));
    await store.save(checkpoint('stale', 'interrupted', SESSION_MAX_AGE_MS + HOUR));
    await store.save(checkpoint('stale-proc', 'processing', SESSION_MAX_AGE_MS + HOUR));
    await store.save(checkpoint('stale-done', 'completed', SESSION_MAX_AGE_MS + HOUR));
    expect(await store.expire(SESSION_MAX_AGE_MS)).toBe(1);
    expect((await store.get('stale'))?.status).toBe('abandoned');
    expect((await store.get('stale'))?.error).toBe('expired');
    expect((await store.get('fresh'))?.status).toBe('paused');
    expect((await store.get('stale-proc'))?.status).toBe('processing');
    expect((await store.get('stale-done'))?.status).toBe('completed');
    expect(await store.expire(SESSION_MAX_AGE_MS)).toBe(0);
  });

  it('removes sessions and rejects malformed checkpoints', async () => {
    const store = make();
    await store.save(checkpoint('a', 'paused', HOUR));
    await store.remove('a');
    expect(await store.get('a')).toBeUndefined();
    const bad = checkpoint('b', 'paused', HOUR);
    bad.session.clientSessionId = 'other';
    await expect(store.save(bad)).rejects.toThrow();
  });
});

describe('session rules', () => {
  it('classifies recovery state (duplicates route onwards, old or changed sessions restart)', () => {
    expect(recoveryState(checkpoint('a', 'paused', HOUR))).toBe('resumable');
    expect(recoveryState(checkpoint('a', 'processing', HOUR))).toBe('processing');
    expect(recoveryState(checkpoint('a', 'completed', HOUR))).toBe('completed');
    expect(recoveryState(checkpoint('a', 'interrupted', SESSION_MAX_AGE_MS + 1000))).toBe('expired');
    const changed = checkpoint('a', 'paused', HOUR);
    changed.protocolVersion = 'p0';
    expect(recoveryState(changed)).toBe('version_mismatch');
  });

  it('keeps frames only through the end of the last completed rep', () => {
    const frames = [0, 100, 200, 300, 400].map((t) => ({ t, landmarks: null, world: null }));
    expect(framesThroughLastRep(frames, []).length).toBe(0);
    const kept = framesThroughLastRep(frames, [{ index: 0, startT: 0, endT: 200, events: {}, valid: true }]);
    expect(kept.map((f) => f.t)).toEqual([0, 100, 200]);
  });
});
