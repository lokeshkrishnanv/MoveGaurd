/**
 * Regression (security finding cloud-shared-device-session-leak, gap auth-secure-session): in cloud mode the
 * on-device capture store (IndexedDB `moveguard-sessions`) and the outbox (`mg-outbox`) belong to the account that
 * recorded them. Another account signing in on the same browser profile never sees, resumes or uploads them; an
 * explicit sign-out deletes them; a processed recording keeps no pose frames.
 *
 * Drives the real code: createCloudAuthController (fake Firebase kit), createApiClient + CloudRepository (fake fetch),
 * IdbSessionStore (fake-indexeddb) as the app singleton, getOutbox(), processRecordedSession (what ProcessingPage runs)
 * and countUnfinishedSessions (the dashboard banner loader).
 */
import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { openDB } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROTOCOL_VERSION, synthesizeSession, type MeResponse, type SessionCheckpoint } from '@moveguard/core';
import { countUnfinishedSessions } from '../../features/dashboard/records';
import { createApiClient } from '../api/client';
import { CloudRepository } from '../data/cloud/CloudRepository';
import { processSessionOnDevice } from '../data/local/pipeline';
import { OUTBOX_KEY, getOutbox, processRecordedSession } from '../risk';
import { IdbSessionStore, SESSION_DB_NAME, getSessionScope, getSessionStore, setSessionStoreForTests } from '../session';
import { resetSessionScopeForTests } from '../session/owner';
import { createCloudAuthController } from './cloudController';
import type { FirebaseKit } from './firebase';

type FakeUser = { uid: string; email: string; emailVerified: boolean; displayName: null };

const USERS: Record<string, FakeUser> = {
  'athlete-a@example.test': { uid: 'uid-A', email: 'athlete-a@example.test', emailVerified: true, displayName: null },
  'athlete-b@example.test': { uid: 'uid-B', email: 'athlete-b@example.test', emailVerified: true, displayName: null },
};

function fakeFirebase(): FirebaseKit & { expireSession(): void } {
  let listener: ((u: FakeUser | null) => void) | null = null;
  const auth = { currentUser: null as FakeUser | null, authStateReady: async () => undefined };
  const sdk = {
    onIdTokenChanged: (_a: unknown, cb: (u: FakeUser | null) => void) => {
      listener = cb;
      cb(auth.currentUser);
      return () => undefined;
    },
    signInWithEmailAndPassword: async (_a: unknown, email: string) => {
      auth.currentUser = USERS[email]!;
      listener?.(auth.currentUser);
      return { user: auth.currentUser };
    },
    signOut: async () => {
      auth.currentUser = null;
      listener?.(null);
    },
    getIdTokenResult: async () => ({ claims: {} }),
    getIdToken: async (u: FakeUser) => `idtoken-${u.uid}`,
  };
  return {
    auth,
    sdk,
    // The refresh token was revoked elsewhere: Firebase reports "no user" without an explicit sign-out.
    expireSession() {
      auth.currentUser = null;
      listener?.(null);
    },
  } as unknown as FirebaseKit & { expireSession(): void };
}

const me = (uid: string): MeResponse => ({
  uid,
  email: `${uid}@example.test`,
  emailVerified: true,
  role: 'athlete',
  clinicianVerified: false,
  profile: {
    displayName: uid,
    activityContexts: [],
    experienceLevel: 'new',
    units: 'metric',
    reassessmentIntervalDays: 28,
    consents: { termsVersion: 't', privacyVersion: 'p', acceptedAt: '2026-12-01T00:00:00.000Z' },
    onboardingCompletedAt: '2026-12-01T00:00:00.000Z',
  },
});

interface Sent {
  method: string;
  path: string;
  authorization: string | null;
}

/** Every session id in the database, whatever account it belongs to (what DevTools would show). */
async function storedIds(): Promise<string[]> {
  const db = await openDB(SESSION_DB_NAME, 1);
  try {
    return (await db.getAllKeys('sessions')).map(String);
  } finally {
    db.close();
  }
}

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

function recording(id: string): { checkpoint: SessionCheckpoint; frameCount: number } {
  const startedAt = new Date(Date.now() - 10 * 60_000).toISOString();
  const session = { ...synthesizeSession({ type: 'squat', reps: 3, seed: 7, leadOutSec: 0.5, startedAt }), clientSessionId: id, painReported: true };
  return {
    frameCount: session.frames.length,
    checkpoint: {
      clientSessionId: id,
      type: 'squat',
      protocolVersion: PROTOCOL_VERSION,
      status: 'processing', // what the capture controller's finish() stores before navigating to processing
      startedAt,
      updatedAt: startedAt,
      completedRepCount: 3,
      session,
    },
  };
}

function setup() {
  const sent: Sent[] = [];
  const state = { online: false };
  const fetchImpl = vi.fn(async (url: string | URL | Request, init?: RequestInit) => {
    const u = new URL(String(url));
    const authorization = new Headers(init?.headers).get('Authorization');
    sent.push({ method: String(init?.method ?? 'GET'), path: u.pathname, authorization });
    const uid = authorization?.replace('Bearer idtoken-', '') ?? '';
    if (u.pathname === '/v1/me') return json(200, me(uid));
    if (u.pathname === '/v1/assessments' && init?.method === 'POST') {
      if (!state.online) throw new TypeError('Failed to fetch'); // the device is offline
      const body = JSON.parse(String(init.body)) as { clientSessionId: string };
      const { checkpoint } = recording(body.clientSessionId);
      return json(201, processSessionOnDevice(checkpoint.session, null, { id: `assessment-of-${uid}`, now: new Date() }).record);
    }
    return json(404, { error: { code: 'not_found', message: 'Not found' } });
  });

  let controller!: ReturnType<typeof createCloudAuthController>;
  const api = createApiClient({
    baseUrl: 'https://api.moveguard.test',
    getIdToken: (force) => controller.getIdToken(force),
    fetch: fetchImpl as unknown as typeof fetch,
    sleep: async () => undefined,
  });
  const repository = new CloudRepository(api);
  const firebase = fakeFirebase();
  controller = createCloudAuthController({ repository, loadFirebase: async () => firebase });
  controller.start();
  const signedInAs = (uid: string) =>
    vi.waitFor(() => {
      const s = controller.getSnapshot();
      if (s.status !== 'signed_in' || s.user?.uid !== uid) throw new Error(`waiting for ${uid}`);
    });
  const process = (id: string) => processRecordedSession(id, { store: getSessionStore(), repository, outbox: getOutbox(), yieldToUi: async () => undefined });
  return { sent, state, controller, firebase, signedInAs, process };
}

describe('cloud mode on a shared browser profile', () => {
  beforeEach(() => {
    globalThis.indexedDB = new IDBFactory();
    localStorage.clear();
    sessionStorage.clear();
    resetSessionScopeForTests();
    setSessionStoreForTests(new IdbSessionStore());
  });
  afterEach(() => {
    setSessionStoreForTests(null);
    resetSessionScopeForTests();
  });

  it("deletes athlete A's queued recording at sign-out, so athlete B can neither see nor upload it", async () => {
    const { sent, state, controller, signedInAs, process } = setup();
    const { checkpoint } = recording('11111111-1111-4111-8111-111111111111');

    await controller.signIn('athlete-a@example.test', 'pw');
    await signedInAs('uid-A');
    const store = getSessionStore();
    await store.save(checkpoint);
    expect((await store.get(checkpoint.clientSessionId))?.ownerUid).toBe('uid-A');

    // A's processing attempt while offline: queued, "Saved on this device".
    expect((await process(checkpoint.clientSessionId)).kind).toBe('queued');
    expect(localStorage.getItem(OUTBOX_KEY)).toContain('uid-A');

    // ---- A signs out (Settings > Sign out): the recording and the queued submission are deleted ----
    await controller.signOut();
    expect(controller.getSnapshot().status).toBe('signed_out');
    expect(getSessionScope()).toEqual({ kind: 'signed_out' });
    expect(localStorage.getItem(OUTBOX_KEY)).toBeNull();
    expect(await storedIds()).toEqual([]); // nothing left to inspect in DevTools either

    // ---- B signs in on the same browser profile; the device is back online ----
    state.online = true;
    await controller.signIn('athlete-b@example.test', 'pw');
    await signedInAs('uid-B');
    expect(await countUnfinishedSessions()).toBe(0);
    expect(await store.listUnfinished()).toEqual([]);
    sent.length = 0;
    expect(await process(checkpoint.clientSessionId)).toEqual({ kind: 'missing' });
    expect(sent.some((r) => r.method === 'POST' && r.path === '/v1/assessments')).toBe(false);
  });

  it("hides and then deletes A's recording when B signs in without an explicit sign-out (expired session)", async () => {
    const { sent, state, controller, firebase, signedInAs, process } = setup();
    const { checkpoint } = recording('22222222-2222-4222-8222-222222222222');

    await controller.signIn('athlete-a@example.test', 'pw');
    await signedInAs('uid-A');
    const store = getSessionStore();
    await store.save(checkpoint);
    expect((await process(checkpoint.clientSessionId)).kind).toBe('queued');

    firebase.expireSession();
    await vi.waitFor(() => expect(controller.getSnapshot().status).toBe('signed_out'));
    // signed out: nothing is visible, nothing can be written
    expect(await store.listUnfinished()).toEqual([]);
    expect(await store.get(checkpoint.clientSessionId)).toBeUndefined();
    await expect(store.save({ ...recording('33333333-3333-4333-8333-333333333333').checkpoint })).rejects.toMatchObject({ reason: 'other_account' });

    state.online = true;
    await controller.signIn('athlete-b@example.test', 'pw');
    await signedInAs('uid-B');
    expect(await countUnfinishedSessions()).toBe(0);
    expect(getOutbox().list()).toEqual([]);
    sent.length = 0;
    expect(await process(checkpoint.clientSessionId)).toEqual({ kind: 'missing' });
    expect(sent.some((r) => r.method === 'POST')).toBe(false);
    // B's sign-in deleted A's data from the device
    await vi.waitFor(async () => expect(await storedIds()).toEqual([]));
    expect(localStorage.getItem(OUTBOX_KEY)).toBeNull();
  });

  it('keeps no pose frames once a recording has been analysed and stored', async () => {
    const { state, controller, signedInAs, process } = setup();
    const { checkpoint, frameCount } = recording('44444444-4444-4444-8444-444444444444');
    state.online = true;
    await controller.signIn('athlete-a@example.test', 'pw');
    await signedInAs('uid-A');
    const store = getSessionStore();
    await store.save(checkpoint);
    expect((await store.get(checkpoint.clientSessionId))?.session.frames).toHaveLength(frameCount);
    expect(await process(checkpoint.clientSessionId)).toEqual({ kind: 'done', assessmentId: 'assessment-of-uid-A' });
    const after = await store.get(checkpoint.clientSessionId);
    expect(after?.status).toBe('completed');
    expect(after?.session.frames).toEqual([]);
  });

  it('drops the frames of sessions that expire', async () => {
    const store = getSessionStore();
    const { checkpoint } = recording('55555555-5555-4555-8555-555555555555');
    await store.save({ ...checkpoint, status: 'paused', startedAt: new Date(Date.now() - 4 * 86_400_000).toISOString() });
    expect(await store.expire(72 * 3600_000)).toBe(1);
    const after = await store.get(checkpoint.clientSessionId);
    expect(after).toMatchObject({ status: 'abandoned', error: 'expired' });
    expect(after?.session.frames).toEqual([]);
  });
});
