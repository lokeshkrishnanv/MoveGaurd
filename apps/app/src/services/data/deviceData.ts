/**
 * Removal of MoveGuard data stored in this browser: IndexedDB databases and `mg-*` storage keys.
 * The theme preference (`mg-theme`) is kept because it is not personal data.
 */
import { deleteDB } from 'idb';

/** IndexedDB databases written by the app (repository, capture session store, coach audio cache). */
export const DEVICE_DATABASES = ['moveguard-local', 'moveguard-sessions', 'moveguard-audio'] as const;
/** Written by the Firebase SDK; removed after an account deletion (no personal data, but no reason to keep it). */
export const FIREBASE_DATABASES = ['firebase-heartbeat-database', 'firebaseLocalStorageDb'] as const;
export const KEPT_STORAGE_KEYS: readonly string[] = ['mg-theme'];

export class DeviceDataBlockedError extends Error {
  constructor(public database: string) {
    super('Some MoveGuard data is still open in another tab or window. Close other MoveGuard tabs, then try again.');
    this.name = 'DeviceDataBlockedError';
  }
}

/**
 * Deletes one database. If another connection keeps it open past `blockedTimeoutMs`, rejects with
 * DeviceDataBlockedError (the browser finishes the deletion once that connection closes).
 */
export function deleteDatabase(name: string, blockedTimeoutMs = 4000): Promise<void> {
  if (typeof indexedDB === 'undefined') return Promise.resolve();
  return new Promise<void>((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    deleteDB(name, {
      blocked() {
        timer ??= setTimeout(() => reject(new DeviceDataBlockedError(name)), blockedTimeoutMs);
      },
    }).then(
      () => {
        if (timer) clearTimeout(timer);
        resolve();
      },
      (err: unknown) => {
        if (timer) clearTimeout(timer);
        reject(err instanceof Error ? err : new Error('The browser could not delete stored data.'));
      },
    );
  });
}

export function clearMoveGuardStorage(storage: Storage | undefined, keep: readonly string[] = KEPT_STORAGE_KEYS): void {
  if (!storage) return;
  const keys: string[] = [];
  for (let i = 0; i < storage.length; i++) {
    const key = storage.key(i);
    if (key && key.startsWith('mg-') && !keep.includes(key)) keys.push(key);
  }
  for (const key of keys) storage.removeItem(key);
}

function safeStorage(kind: 'localStorage' | 'sessionStorage'): Storage | undefined {
  try {
    return globalThis[kind];
  } catch {
    return undefined;
  }
}

/** Deletes every MoveGuard database and `mg-*` key on this device (except the theme preference). */
export async function clearDeviceData(options: { includeFirebase?: boolean } = {}): Promise<void> {
  const names: string[] = [...DEVICE_DATABASES, ...(options.includeFirebase ? FIREBASE_DATABASES : [])];
  const results = await Promise.allSettled(names.map((n) => deleteDatabase(n)));
  clearMoveGuardStorage(safeStorage('localStorage'));
  clearMoveGuardStorage(safeStorage('sessionStorage'));
  const failure = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
  if (failure) throw failure.reason instanceof Error ? failure.reason : new Error('Some data could not be deleted.');
}

// In-memory note that this tab just deleted all MoveGuard data, so the next screen can confirm it honestly
// (router state is not used: the guard's redirect after sign-out would replace it). Cleared on start-again.
let deletedInThisTab = false;

export function noteDeviceDataDeleted(): void {
  deletedInThisTab = true;
}

export function wasDeviceDataDeleted(): boolean {
  return deletedInThisTab;
}

export function clearDeviceDataDeletedNote(): void {
  deletedInThisTab = false;
}
