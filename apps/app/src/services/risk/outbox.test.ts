import { describe, expect, it, vi } from 'vitest';
import { synthesizeSession, type AssessmentRecord, type SessionCheckpoint, type SessionStatus } from '@moveguard/core';
import { ApiError, OfflineError, type Repository } from '../data/types';
import type { SessionStore } from '../session/types';
import { createOutbox, onBackOnline, OUTBOX_KEY, type OutboxStorage } from './outbox';
import { flushOutbox, processRecordedSession, stageText } from './processing';

function memoryStorage(): OutboxStorage & { data: Map<string, string> } {
  const data = new Map<string, string>();
  return { data, getItem: (k) => data.get(k) ?? null, setItem: (k, v) => void data.set(k, v), removeItem: (k) => void data.delete(k) };
}

function fakeStore(initial: SessionCheckpoint[]): SessionStore & { map: Map<string, SessionCheckpoint> } {
  const map = new Map(initial.map((c) => [c.clientSessionId, c]));
  return {
    map,
    save: async (c) => void map.set(c.clientSessionId, c),
    get: async (id) => map.get(id),
    listUnfinished: async () => [...map.values()].filter((c) => c.status !== 'completed'),
    markStatus: async (id: string, status: SessionStatus, patch?: Partial<SessionCheckpoint>) => {
      const c = map.get(id);
      if (c) map.set(id, { ...c, ...patch, status });
    },
    remove: async (id) => void map.delete(id),
    expire: async () => 0,
  };
}

function checkpoint(id: string, status: SessionStatus = 'processing'): SessionCheckpoint {
  const session = { ...synthesizeSession({ type: 'squat', reps: 3, seed: 7, leadOutSec: 0.5 }), clientSessionId: id };
  return {
    clientSessionId: id,
    type: 'squat',
    protocolVersion: session.protocolVersion,
    status,
    startedAt: session.startedAt,
    updatedAt: session.startedAt,
    completedRepCount: 3,
    session,
  };
}

function fakeRepository(mode: 'cloud' | 'local', createAssessment: Repository['createAssessment']): Repository {
  return { mode, createAssessment } as unknown as Repository;
}

const noYield = () => Promise.resolve();
const stored = (id: string) => ({ id } as AssessmentRecord);

describe('outbox storage', () => {
  it('queues once per session, counts attempts and removes entries', () => {
    const storage = memoryStorage();
    const outbox = createOutbox(storage);
    outbox.enqueue('s1', new Date('2026-12-15T08:00:00Z'));
    const again = outbox.enqueue('s1', new Date('2026-12-15T08:05:00Z'));
    expect(again).toMatchObject({ clientSessionId: 's1', attempts: 2, queuedAt: '2026-12-15T08:00:00.000Z' });
    expect(outbox.list()).toHaveLength(1);
    expect(storage.data.has(OUTBOX_KEY)).toBe(true);
    outbox.remove('s1');
    expect(outbox.has('s1')).toBe(false);
    expect(storage.data.has(OUTBOX_KEY)).toBe(false);
  });

  it('ignores corrupted storage', () => {
    const storage = memoryStorage();
    storage.setItem(OUTBOX_KEY, '{not json');
    expect(createOutbox(storage).list()).toEqual([]);
  });
});

describe('processing with the outbox', () => {
  it('offline in cloud mode → queued; back online → retried and completed', async () => {
    const store = fakeStore([checkpoint('s1')]);
    const outbox = createOutbox(memoryStorage());
    const create = vi.fn<Repository['createAssessment']>().mockRejectedValueOnce(new OfflineError()).mockResolvedValueOnce(stored('a1'));
    const repository = fakeRepository('cloud', create);

    const first = await processRecordedSession('s1', { store, repository, outbox, yieldToUi: noYield });
    expect(first).toEqual({ kind: 'queued' });
    expect(outbox.has('s1')).toBe(true);
    expect(store.map.get('s1')!.status).toBe('processing');

    // Simulate the browser's `online` event triggering a flush.
    const target = new EventTarget();
    const flushed = new Promise<Record<string, unknown>>((resolve) => {
      onBackOnline(() => void flushOutbox({ store, repository, outbox }).then(resolve), target as unknown as Window);
    });
    target.dispatchEvent(new Event('online'));
    expect(await flushed).toEqual({ s1: { kind: 'done', assessmentId: 'a1' } });
    expect(outbox.has('s1')).toBe(false);
    expect(store.map.get('s1')).toMatchObject({ status: 'completed', assessmentId: 'a1' });
    expect(create).toHaveBeenCalledTimes(2);
  });

  it('reports stages in order and never submits a completed session twice', async () => {
    const store = fakeStore([checkpoint('s2')]);
    const outbox = createOutbox(memoryStorage());
    const create = vi.fn<Repository['createAssessment']>().mockResolvedValue(stored('a2'));
    const stages: string[] = [];
    const deps = { store, repository: fakeRepository('local', create), outbox, yieldToUi: noYield, onStage: (s: string) => void stages.push(s) };

    const [a, b] = await Promise.all([processRecordedSession('s2', deps), processRecordedSession('s2', deps)]);
    expect(a).toEqual({ kind: 'done', assessmentId: 'a2' });
    expect(b).toBe(a);
    expect(stages).toEqual(['tracking', 'measuring', 'storing', 'preparing']);
    expect(await processRecordedSession('s2', deps)).toEqual({ kind: 'done', assessmentId: 'a2' });
    expect(create).toHaveBeenCalledTimes(1);
    expect(stageText('measuring', 'jump_landing')).toBe('Measuring knee alignment and landing');
  });

  it('does not queue in local mode and never fakes success on errors', async () => {
    const store = fakeStore([checkpoint('s3')]);
    const outbox = createOutbox(memoryStorage());
    const repository = fakeRepository('local', vi.fn<Repository['createAssessment']>().mockRejectedValue(new ApiError(500, 'internal', 'Server problem.')));
    const result = await processRecordedSession('s3', { store, repository, outbox, yieldToUi: noYield });
    expect(result).toEqual({ kind: 'error', message: 'Server problem.' });
    expect(outbox.has('s3')).toBe(false);
    expect(store.map.get('s3')!.status).toBe('processing');
  });

  it('explains missing and unfinished sessions', async () => {
    const store = fakeStore([checkpoint('s4', 'interrupted')]);
    const deps = { store, repository: fakeRepository('local', vi.fn()), outbox: createOutbox(memoryStorage()), yieldToUi: noYield };
    expect(await processRecordedSession('nope', deps)).toEqual({ kind: 'missing' });
    expect(await processRecordedSession('s4', deps)).toEqual({ kind: 'unfinished', status: 'interrupted', type: 'squat' });
  });
});
