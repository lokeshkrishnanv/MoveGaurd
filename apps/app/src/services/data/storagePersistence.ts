/**
 * Persistent storage for the device-only data (Storage API). Browsers may clear a site's data when the device runs
 * low on space, and Safari deletes script-written storage (IndexedDB included) after 7 days of Safari use without a
 * visit to the site; Home Screen web apps are not affected. Once onboarding has saved the device profile, MoveGuard
 * asks once for persistent storage. The browser decides: Chrome answers from how the site is used, Firefox asks the
 * person, Safari grants it mainly to Home Screen web apps. Feature-detected; never throws.
 */
export type StoragePersistence = 'persisted' | 'not_persisted' | 'unsupported';

export type StoragePersistenceApi = Partial<Pick<StorageManager, 'persist' | 'persisted'>>;

function browserStorage(): StoragePersistenceApi | undefined {
  try {
    return typeof navigator === 'undefined' ? undefined : navigator.storage;
  } catch {
    return undefined;
  }
}

/** Ask the browser to keep this site's data until the person deletes it. */
export async function requestPersistentStorage(storage: StoragePersistenceApi | undefined = browserStorage()): Promise<StoragePersistence> {
  try {
    if (typeof storage?.persist !== 'function') return 'unsupported';
    return (await storage.persist()) ? 'persisted' : 'not_persisted';
  } catch {
    return 'not_persisted';
  }
}

/** Whether the browser currently keeps this site's data until the person deletes it (for Settings). */
export async function storagePersistence(storage: StoragePersistenceApi | undefined = browserStorage()): Promise<StoragePersistence> {
  try {
    if (typeof storage?.persisted !== 'function') return 'unsupported';
    return (await storage.persisted()) ? 'persisted' : 'not_persisted';
  } catch {
    return 'unsupported';
  }
}

/** Settings copy for device-only mode. */
export function storagePersistenceText(state: StoragePersistence): string {
  if (state === 'persisted') return 'This browser keeps MoveGuard data on this device until you delete it.';
  return (
    'This browser may clear MoveGuard data when the device runs low on space. Safari may also clear it after 7 days ' +
    'of use without a visit to MoveGuard, unless MoveGuard was added to the Home Screen. Download your data from time ' +
    'to time to keep a copy.'
  );
}
