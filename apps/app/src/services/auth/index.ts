/**
 * Auth for features: `useAuth()` inside `<AuthProvider>` (which must sit inside `<RepositoryProvider>`).
 * Cloud mode: Firebase Authentication. Local mode: a device profile labelled "On this device only".
 */
import { createContext, createElement, useContext, useEffect, useMemo, useSyncExternalStore, type ReactNode } from 'react';
import { APP_MODE } from '../../config';
import { getRepository } from '../data';
import { isLocalRepository } from '../data/local/LocalRepository';
import { createCloudAuthController } from './cloudController';
import type { AuthController } from './controller';
import { createLocalAuthController } from './localController';
import type { AuthContextValue } from './types';

export * from './types';
export type { AuthController, AuthSnapshot } from './controller';
export { createSnapshotStore, INITIAL_SNAPSHOT } from './controller';
export { mapAuthError, toAuthError, AUTH_ERROR_MESSAGES } from './errors';
export * from './guards';

let instance: AuthController | null = null;

/** The app-wide auth controller for the current mode. */
export function getAuthController(): AuthController {
  if (instance) return instance;
  const repository = getRepository();
  if (APP_MODE === 'cloud') instance = createCloudAuthController({ repository });
  else if (isLocalRepository(repository)) instance = createLocalAuthController({ repository });
  else throw new Error('MoveGuard is not configured: authentication is unavailable.');
  return instance;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export interface AuthProviderProps {
  children?: ReactNode;
  /** Override for tests and previews. */
  controller?: AuthController;
}

export function AuthProvider({ children, controller }: AuthProviderProps): ReactNode {
  const ctrl = controller ?? getAuthController();
  useEffect(() => ctrl.start(), [ctrl]);
  const snap = useSyncExternalStore(ctrl.subscribe, ctrl.getSnapshot, ctrl.getSnapshot);
  const value = useMemo<AuthContextValue>(
    () => ({
      status: snap.status,
      user: snap.user,
      me: snap.me,
      meError: snap.meError,
      initError: snap.initError,
      consent: snap.consent,
      mode: ctrl.mode,
      refreshMe: ctrl.refreshMe,
      applyProfile: ctrl.applyProfile,
      signIn: ctrl.signIn,
      signUp: ctrl.signUp,
      startLocalProfile: ctrl.startLocalProfile,
      signOut: ctrl.signOut,
      sendPasswordReset: ctrl.sendPasswordReset,
      reauthenticate: ctrl.reauthenticate,
      getIdToken: ctrl.getIdToken,
      sendVerificationEmail: ctrl.sendVerificationEmail,
    }),
    [snap, ctrl],
  );
  return createElement(AuthContext.Provider, { value }, children);
}

export function useAuth(): AuthContextValue {
  const value = useContext(AuthContext);
  if (!value) throw new Error('useAuth must be used inside <AuthProvider>.');
  return value;
}
