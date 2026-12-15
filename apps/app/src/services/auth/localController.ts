/**
 * Device-only "auth" (local mode): a device profile record in the LocalRepository, clearly labelled
 * "On this device only". No password and no server. Signing out keeps the data (deletion is explicit).
 *
 * Submission scope: there is no sign-in of any kind in local mode. On the first visit (no device record yet) the
 * device profile is created silently (`autoStart`). Terms/Privacy acceptance is recorded by onboarding, where the
 * notice is shown, never assumed here.
 */
import type { MeResponse } from '@moveguard/core';
import type { LocalRepository } from '../data/local/LocalRepository';
import { isCurrentAcceptance } from './consent';
import { createSnapshotStore, withProfile, type AuthController } from './controller';
import { AuthError, type AppUser } from './types';

export interface LocalAuthDeps {
  repository: LocalRepository;
  /** Create the device profile silently on the first visit (default true). An explicit sign-out is respected. */
  autoStart?: boolean;
}

const STORAGE_ERROR =
  'This browser could not open its storage, so MoveGuard cannot keep your data on this device. Private browsing or strict storage settings can cause this.';
const NOT_AVAILABLE = 'Accounts are not available in device-only mode.';

function toAppUser(me: MeResponse): AppUser {
  return {
    uid: me.uid,
    email: null,
    displayName: me.profile?.displayName ?? null,
    emailVerified: false,
    isLocal: true,
    role: 'athlete',
    clinicianVerified: false,
  };
}

export function createLocalAuthController(deps: LocalAuthDeps): AuthController {
  const repo = deps.repository;
  const autoStart = deps.autoStart ?? true;
  const store = createSnapshotStore();

  async function load(): Promise<void> {
    try {
      let { device } = await repo.peek();
      // First visit on this device: no gate, the profile is created without asking.
      if (!device && autoStart) device = await repo.setSignedIn(true);
      if (!device?.signedIn) {
        store.set({ status: 'signed_out', user: null, me: null, meError: null, initError: null, consent: null });
        return;
      }
      const me = await repo.getMe();
      store.set({
        status: 'signed_in',
        user: toAppUser(me),
        me,
        meError: null,
        initError: null,
        consent: isCurrentAcceptance(device.consent) ? device.consent : null,
      });
    } catch {
      store.set({ status: 'signed_out', user: null, me: null, initError: STORAGE_ERROR });
    }
  }

  return {
    mode: 'local',
    getSnapshot: store.get,
    subscribe: store.subscribe,

    start() {
      void load();
      return () => undefined;
    },

    async refreshMe() {
      const me = await repo.getMe();
      store.set({ me, user: toAppUser(me), meError: null });
    },

    applyProfile(profile) {
      const snap = store.get();
      const me = withProfile(snap.me, profile);
      store.set({ me, user: me ? toAppUser(me) : snap.user });
    },

    async startLocalProfile() {
      try {
        await repo.setSignedIn(true);
      } catch {
        throw new AuthError('unknown', STORAGE_ERROR);
      }
      await load();
    },

    async signOut() {
      await repo.signOutDevice().catch(() => undefined);
      repo.clearCache();
      store.set({ status: 'signed_out', user: null, me: null, meError: null, consent: null });
    },

    async signIn() {
      throw new AuthError('unknown', NOT_AVAILABLE);
    },
    async signUp() {
      throw new AuthError('unknown', NOT_AVAILABLE);
    },
    async sendPasswordReset() {
      throw new AuthError('unknown', NOT_AVAILABLE);
    },
    async reauthenticate() {
      // No password exists for a device profile; sensitive actions are confirmed in the UI instead.
    },
    async getIdToken() {
      return null;
    },
    async sendVerificationEmail() {
      throw new AuthError('unknown', NOT_AVAILABLE);
    },
  };
}
