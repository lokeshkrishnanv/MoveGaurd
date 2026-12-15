import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LocalRepository } from '../data/local/LocalRepository';
import type { AuthController } from './controller';
import { createLocalAuthController } from './localController';

function settled(ctrl: AuthController): Promise<void> {
  return new Promise((resolve) => {
    if (ctrl.getSnapshot().status !== 'loading') return resolve();
    const stop = ctrl.subscribe(() => {
      if (ctrl.getSnapshot().status !== 'loading') {
        stop();
        resolve();
      }
    });
  });
}

let repo: LocalRepository;

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  repo = new LocalRepository();
});

afterEach(async () => {
  await repo.close();
});

describe('device-only auth (no login of any kind)', () => {
  it('creates the device profile silently on the first visit and keeps it on the next', async () => {
    const ctrl = createLocalAuthController({ repository: repo });
    ctrl.start();
    await settled(ctrl);
    const snap = ctrl.getSnapshot();
    expect(snap.status).toBe('signed_in');
    expect(snap.user?.isLocal).toBe(true);
    expect(snap.me?.profile).toBeNull(); // onboarding comes next
    expect(snap.consent).toBeNull(); // acceptance is recorded by onboarding, never assumed

    const again = createLocalAuthController({ repository: repo });
    again.start();
    await settled(again);
    expect(again.getSnapshot().user?.uid).toBe(snap.user?.uid);
  });

  it('respects an explicit sign-out and can start again', async () => {
    const ctrl = createLocalAuthController({ repository: repo });
    ctrl.start();
    await settled(ctrl);
    await ctrl.signOut();
    expect(ctrl.getSnapshot().status).toBe('signed_out');

    const next = createLocalAuthController({ repository: repo });
    next.start();
    await settled(next);
    expect(next.getSnapshot().status).toBe('signed_out');

    await next.startLocalProfile();
    expect(next.getSnapshot().status).toBe('signed_in');
  });

  it('does not create a profile when auto start is off', async () => {
    const ctrl = createLocalAuthController({ repository: repo, autoStart: false });
    ctrl.start();
    await settled(ctrl);
    expect(ctrl.getSnapshot().status).toBe('signed_out');
  });
});
