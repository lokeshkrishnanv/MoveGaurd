/**
 * Lazily loaded Firebase Auth (cloud mode only), initialised once with localStorage persistence and without the
 * popup/redirect machinery (docs/reference/firebase.md §1.1). Firestore is never used in the client.
 */
import type { Auth } from 'firebase/auth';
import { firebaseConfig } from '../../config';

export type FirebaseAuthSdk = typeof import('firebase/auth');

export interface FirebaseKit {
  auth: Auth;
  sdk: FirebaseAuthSdk;
}

let kitPromise: Promise<FirebaseKit> | null = null;

export function loadFirebase(): Promise<FirebaseKit> {
  const config = firebaseConfig;
  if (!config) return Promise.reject(new Error('Firebase is not configured.'));
  if (!kitPromise) {
    const loading = (async () => {
      const [appSdk, sdk] = await Promise.all([import('firebase/app'), import('firebase/auth')]);
      const app = appSdk.getApps().length ? appSdk.getApp() : appSdk.initializeApp(config);
      const auth = sdk.initializeAuth(app, { persistence: sdk.browserLocalPersistence });
      auth.useDeviceLanguage();
      return { auth, sdk };
    })();
    kitPromise = loading;
    loading.catch(() => {
      if (kitPromise === loading) kitPromise = null; // allow a retry after a failed chunk load
    });
  }
  return kitPromise;
}

/** ID token of the signed-in user (refreshed by the SDK when it expires within five minutes), or null. */
export async function getCloudIdToken(forceRefresh = false): Promise<string | null> {
  if (!firebaseConfig) return null;
  const { auth, sdk } = await loadFirebase();
  await auth.authStateReady();
  const user = auth.currentUser;
  return user ? sdk.getIdToken(user, forceRefresh) : null;
}
