/**
 * Cloud auth: Firebase Authentication (email + password) with localStorage persistence. After sign-in the profile
 * is loaded from `GET /v1/me`. Roles shown in the UI come from the server (`me`), falling back to token claims;
 * the API enforces them independently. Tokens are never logged or stored by this module.
 */
import type { MeResponse } from '@moveguard/core';
import type { User } from 'firebase/auth';
import type { Repository } from '../data/types';
import { bindDeviceSessionsToAccount, clearDeviceSessionsOnSignOut } from '../session/accountScope';
import { acceptanceNow, readAccountConsent, recordAccountConsent } from './consent';
import { PROFILE_LOAD_ERROR, createSnapshotStore, withProfile, type AuthController } from './controller';
import { firebaseErrorCode, toAuthError } from './errors';
import { loadFirebase as defaultLoadFirebase, type FirebaseKit } from './firebase';
import { AuthError, type AppUser } from './types';

export interface CloudAuthDeps {
  repository: Repository;
  loadFirebase?: () => Promise<FirebaseKit>;
}

const START_ERROR = 'We could not start sign-in. Check your connection, then reload the page.';

function toAppUser(user: User, claims: { role: AppUser['role']; clinicianVerified: boolean }, me: MeResponse | null): AppUser {
  return {
    uid: user.uid,
    email: user.email,
    displayName: me?.profile?.displayName ?? user.displayName ?? null,
    emailVerified: user.emailVerified,
    isLocal: false,
    role: me?.role ?? claims.role,
    clinicianVerified: me ? me.clinicianVerified : claims.clinicianVerified,
  };
}

export function createCloudAuthController(deps: CloudAuthDeps): AuthController {
  const load = deps.loadFirebase ?? defaultLoadFirebase;
  const store = createSnapshotStore();
  let currentUid: string | null = null;
  let generation = 0;
  let claims: { role: AppUser['role']; clinicianVerified: boolean } = { role: 'athlete', clinicianVerified: false };
  let firebaseUser: User | null = null;

  async function kit(): Promise<FirebaseKit> {
    try {
      return await load();
    } catch {
      throw new AuthError('network', START_ERROR);
    }
  }

  async function readClaims(k: FirebaseKit, user: User) {
    try {
      const result = await k.sdk.getIdTokenResult(user);
      return {
        role: result.claims['role'] === 'clinician' ? ('clinician' as const) : ('athlete' as const),
        clinicianVerified: result.claims['clinicianVerified'] === true,
      };
    } catch {
      return { role: 'athlete' as const, clinicianVerified: false };
    }
  }

  async function handleUser(k: FirebaseKit, user: User | null): Promise<void> {
    firebaseUser = user;
    if (!user) {
      currentUid = null;
      generation++;
      void bindDeviceSessionsToAccount(null); // on-device recordings are hidden while nobody is signed in
      deps.repository.clearCache?.();
      store.set({ status: 'signed_out', user: null, me: null, meError: null, consent: null });
      return;
    }
    if (user.uid === currentUid) {
      // Token refresh or a repeated notification for the same person: keep the loaded profile.
      const snap = store.get();
      if (snap.user) store.set({ user: { ...snap.user, email: user.email, emailVerified: user.emailVerified } });
      return;
    }
    currentUid = user.uid;
    void bindDeviceSessionsToAccount(user.uid); // only this account's recordings; other accounts' are deleted
    const gen = ++generation;
    store.set({ status: 'loading', user: toAppUser(user, claims, null), me: null, meError: null, consent: readAccountConsent(user.uid) });
    claims = await readClaims(k, user);
    let me: MeResponse | null = null;
    let meError: string | null = null;
    try {
      me = await deps.repository.getMe();
    } catch {
      meError = PROFILE_LOAD_ERROR;
    }
    if (gen !== generation) return; // signed out or switched account meanwhile
    store.set({ status: 'signed_in', user: toAppUser(user, claims, me), me, meError });
  }

  const controller: AuthController = {
    mode: 'cloud',
    getSnapshot: store.get,
    subscribe: store.subscribe,

    start() {
      let stopped = false;
      let unsubscribe: (() => void) | null = null;
      kit().then(
        (k) => {
          if (stopped) return;
          unsubscribe = k.sdk.onIdTokenChanged(k.auth, (user) => {
            void handleUser(k, user).catch(() => store.set({ status: 'signed_in', meError: PROFILE_LOAD_ERROR }));
          });
        },
        () => {
          if (!stopped) store.set({ status: 'signed_out', initError: START_ERROR });
        },
      );
      return () => {
        stopped = true;
        unsubscribe?.();
      };
    },

    async refreshMe() {
      if (!currentUid || !firebaseUser) return;
      try {
        const me = await deps.repository.getMe();
        store.set({ me, meError: null, user: toAppUser(firebaseUser, claims, me) });
      } catch (err) {
        if (!store.get().me) store.set({ meError: PROFILE_LOAD_ERROR });
        throw err;
      }
    },

    applyProfile(profile) {
      const snap = store.get();
      const me = withProfile(snap.me, profile);
      store.set({ me, user: snap.user ? { ...snap.user, displayName: profile.displayName } : snap.user });
    },

    async signIn(email, password) {
      const k = await kit();
      try {
        const cred = await k.sdk.signInWithEmailAndPassword(k.auth, email.trim(), password);
        void handleUser(k, cred.user);
      } catch (err) {
        throw toAuthError(err);
      }
    },

    async signUp(email, password) {
      const k = await kit();
      let user: User;
      try {
        user = (await k.sdk.createUserWithEmailAndPassword(k.auth, email.trim(), password)).user;
      } catch (err) {
        throw toAuthError(err);
      }
      // The sign-up form cannot be submitted without the consent checkbox.
      recordAccountConsent(user.uid, acceptanceNow());
      k.sdk.sendEmailVerification(user).catch(() => undefined); // optional; never fails sign-up
      void handleUser(k, user);
    },

    async startLocalProfile() {
      throw new AuthError('unknown', 'Device-only profiles are not used when MoveGuard accounts are available.');
    },

    async signOut() {
      deps.repository.clearCache?.();
      const k = await kit();
      try {
        await k.sdk.signOut(k.auth);
      } catch (err) {
        throw toAuthError(err);
      }
      await handleUser(k, null);
      await clearDeviceSessionsOnSignOut(); // shared browsers: remove recordings and queued submissions
    },

    async sendPasswordReset(email) {
      const k = await kit();
      try {
        await k.sdk.sendPasswordResetEmail(k.auth, email.trim());
      } catch (err) {
        // Never reveal whether an account exists (projects without email-enumeration protection).
        const code = firebaseErrorCode(err);
        if (code === 'auth/user-not-found' || code === 'auth/invalid-email') return;
        throw toAuthError(err);
      }
    },

    async reauthenticate(password) {
      const k = await kit();
      const user = k.auth.currentUser;
      if (!user?.email) throw new AuthError('requires_recent_login', 'Please sign in again to continue.');
      try {
        await k.sdk.reauthenticateWithCredential(user, k.sdk.EmailAuthProvider.credential(user.email, password));
      } catch (err) {
        const mapped = toAuthError(err);
        if (mapped.code === 'invalid_credentials') throw new AuthError('invalid_credentials', 'That password is not right. Try again.');
        throw mapped;
      }
    },

    async getIdToken(forceRefresh = false) {
      const k = await kit();
      await k.auth.authStateReady();
      const user = k.auth.currentUser;
      return user ? k.sdk.getIdToken(user, forceRefresh) : null;
    },

    async sendVerificationEmail() {
      const k = await kit();
      const user = k.auth.currentUser;
      if (!user) throw new AuthError('requires_recent_login', 'Please sign in again to continue.');
      try {
        await k.sdk.sendEmailVerification(user);
      } catch (err) {
        throw toAuthError(err);
      }
    },
  };
  return controller;
}
