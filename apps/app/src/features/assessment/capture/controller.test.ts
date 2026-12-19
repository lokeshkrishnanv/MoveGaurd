import { afterEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, synthesizeSession, type SessionCheckpoint, type SessionStatus } from '@moveguard/core';
import { ScreenWakeLock } from '../../../services/camera/wakeLock';
import { MemorySessionStore } from '../../../services/session';
import { CaptureController } from './controller';

const DAY = 86_400_000;

function storedSession(id: string, status: SessionStatus, startedAgoMs: number, patch: Partial<SessionCheckpoint> = {}): SessionCheckpoint {
  const startedAt = new Date(Date.now() - startedAgoMs).toISOString();
  const session = { ...synthesizeSession({ type: 'squat', reps: 2, seed: 3, leadOutSec: 0.3, startedAt }), clientSessionId: id };
  return {
    clientSessionId: id,
    type: 'squat',
    protocolVersion: PROTOCOL_VERSION,
    status,
    startedAt,
    updatedAt: startedAt,
    completedRepCount: session.reps.length,
    session,
    writerId: 'earlier-page',
    ...patch,
  };
}

const controllers: CaptureController[] = [];
function resumeController(resume: SessionCheckpoint, store: MemorySessionStore): CaptureController {
  const c = new CaptureController({ type: 'squat', painReported: false, resume, store, coach: null, wakeLock: new ScreenWakeLock(null), onDone: vi.fn() });
  controllers.push(c);
  c.mount();
  return c;
}
afterEach(() => {
  for (const c of controllers.splice(0)) c.unmount();
});

const phase = (c: CaptureController) => c.getSnapshot().state.phase;

describe('CaptureController with a stale page or an old session', () => {
  it('does not continue a session started several days ago, and retires it', async () => {
    const store = new MemorySessionStore();
    const cp = storedSession('old', 'paused', 4 * DAY);
    await store.save(cp);
    const c = resumeController(cp, store);
    c.startCamera();
    await vi.waitFor(() => expect(phase(c)).toBe('blocked'));
    expect(c.getSnapshot().state.blocked).toBe('expired');
    await vi.waitFor(async () => expect((await store.get('old'))?.status).toBe('abandoned'));
    const after = await store.get('old');
    expect(after?.error).toBe('expired');
    expect(after?.session.frames).toEqual([]);
  });

  it('does not revive a session discarded in another tab', async () => {
    const store = new MemorySessionStore();
    const cp = storedSession('gone', 'interrupted', 60_000);
    await store.save(cp);
    await store.markStatus('gone', 'abandoned', { session: { ...cp.session, frames: [] } });
    const c = resumeController(cp, store);
    c.startCamera();
    await vi.waitFor(() => expect(phase(c)).toBe('blocked'));
    expect(c.getSnapshot().state.blocked).toBe('abandoned');
    expect((await store.get('gone'))?.status).toBe('abandoned');
  });

  it('stops when another tab took the session over', async () => {
    const store = new MemorySessionStore();
    const cp = storedSession('shared', 'paused', 60_000);
    await store.save(cp);
    await store.save({ ...cp, status: 'recording', writerId: 'second-tab' }, { takeOverFrom: 'earlier-page' });
    const c = resumeController(cp, store);
    c.startCamera();
    await vi.waitFor(() => expect(phase(c)).toBe('blocked'));
    expect(c.getSnapshot().state.blocked).toBe('other_tab');
    expect((await store.get('shared'))?.writerId).toBe('second-tab');
  });

  it('never overwrites a session finished elsewhere, and explains it', async () => {
    const store = new MemorySessionStore();
    const cp = storedSession('done', 'paused', 60_000);
    await store.save(cp);
    await store.markStatus('done', 'completed', { assessmentId: 'a-1' });
    const c = resumeController(cp, store);
    await c.leave(); // writes a "paused" checkpoint
    await vi.waitFor(() => expect(phase(c)).toBe('blocked'));
    expect(c.getSnapshot().state.blocked).toBe('finished');
    expect(await store.get('done')).toMatchObject({ status: 'completed', assessmentId: 'a-1' });
  });

  it('checks again when the page comes back from the back/forward cache', async () => {
    const store = new MemorySessionStore();
    const cp = storedSession('bf', 'interrupted', 60_000);
    await store.save(cp);
    const c = resumeController(cp, store);
    expect(phase(c)).toBe('explain');
    await store.markStatus('bf', 'processing'); // finished in another tab meanwhile
    window.dispatchEvent(new Event('pageshow'));
    await vi.waitFor(() => expect(phase(c)).toBe('blocked'));
    expect(c.getSnapshot().state.blocked).toBe('finished');
  });

  it('names the stored session in the capture address once it is written, keeping history.state', async () => {
    const routerState = { usr: { painReported: true }, key: 'entry-1', idx: 4 };
    window.history.replaceState(routerState, '', '/assess/squat/capture');
    try {
      const store = new MemorySessionStore();
      const cp = storedSession('reload-me', 'paused', 60_000);
      await store.save(cp);
      const c = resumeController(cp, store);
      expect(window.location.search).toBe('');
      await c.leave(); // the first write of this page
      expect(window.location.pathname).toBe('/assess/squat/capture');
      expect(new URLSearchParams(window.location.search).get('resume')).toBe('reload-me');
      expect(window.history.state).toEqual(routerState);
      // discarding takes the session out of the address again
      await c.discard();
      expect(window.location.search).toBe('');
      expect(window.history.state).toEqual(routerState);
    } finally {
      window.history.replaceState(null, '', '/');
    }
  });

  it('resumes normally when the stored session is unchanged', async () => {
    const store = new MemorySessionStore();
    const cp = storedSession('ok', 'paused', 60_000);
    await store.save(cp);
    const c = resumeController(cp, store);
    c.startCamera();
    await vi.waitFor(() => expect(phase(c)).not.toBe('explain'));
    expect(phase(c)).not.toBe('blocked');
  });
});
