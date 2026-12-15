/** Framework-free auth state machine shared by the cloud and device-only implementations. */
import type { MeResponse, UserProfile } from '@moveguard/core';
import type { AppUser, AuthStatus, ConsentAcceptance } from './types';

export interface AuthSnapshot {
  status: AuthStatus;
  user: AppUser | null;
  me: MeResponse | null;
  meError: string | null;
  initError: string | null;
  consent: ConsentAcceptance | null;
}

export interface AuthController {
  readonly mode: 'cloud' | 'local';
  getSnapshot(): AuthSnapshot;
  subscribe(listener: () => void): () => void;
  /** Starts listening for session changes; returns a stop function (safe to call start again). */
  start(): () => void;
  refreshMe(): Promise<void>;
  applyProfile(profile: UserProfile): void;
  signIn(email: string, password: string): Promise<void>;
  signUp(email: string, password: string): Promise<void>;
  startLocalProfile(): Promise<void>;
  signOut(): Promise<void>;
  sendPasswordReset(email: string): Promise<void>;
  reauthenticate(password: string): Promise<void>;
  getIdToken(forceRefresh?: boolean): Promise<string | null>;
  sendVerificationEmail(): Promise<void>;
}

export const INITIAL_SNAPSHOT: AuthSnapshot = {
  status: 'loading',
  user: null,
  me: null,
  meError: null,
  initError: null,
  consent: null,
};

export interface SnapshotStore {
  get(): AuthSnapshot;
  set(patch: Partial<AuthSnapshot>): void;
  subscribe(listener: () => void): () => void;
}

export function createSnapshotStore(initial: AuthSnapshot = INITIAL_SNAPSHOT): SnapshotStore {
  let snapshot = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => snapshot,
    set(patch) {
      snapshot = { ...snapshot, ...patch };
      for (const l of [...listeners]) l();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const PROFILE_LOAD_ERROR = 'We could not load your MoveGuard profile. Check your connection and try again.';

/** `me` with the given profile (kept immutable for React). */
export function withProfile(me: MeResponse | null, profile: UserProfile): MeResponse | null {
  return me ? { ...me, profile } : me;
}
