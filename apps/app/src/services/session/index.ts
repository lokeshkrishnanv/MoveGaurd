// Session store for the capture → processing hand-off and recovery (owned by app-capture).
import { IdbSessionStore, MemorySessionStore } from './idbStore';
import type { SessionStore } from './types';

export * from './types';
export {
  IdbSessionStore,
  MemorySessionStore,
  SessionConflictError,
  SessionNotFoundError,
  SESSION_DB_NAME,
  validateCheckpoint,
  writeConflict,
} from './idbStore';
export type { SessionConflictReason } from './idbStore';
export { canAccessSession, currentSessionOwner, getSessionScope, setSessionScope, subscribeSessionScope } from './owner';
export type { SessionScope } from './owner';
// accountScope.ts (sign-in / sign-out cleanup) is imported directly by the cloud auth controller.
export {
  RESUMABLE_STATUSES,
  UNFINISHED_STATUSES,
  formatAge,
  framesThroughLastRep,
  isExpired,
  isUnfinished,
  recoveryState,
  sessionAgeMs,
} from './rules';
export type { RecoveryState } from './rules';

let instance: SessionStore | null = null;

/** The device's session store: IndexedDB when available, otherwise an in-memory store for this visit. */
export function getSessionStore(): SessionStore {
  if (!instance) instance = typeof indexedDB === 'undefined' ? new MemorySessionStore() : new IdbSessionStore();
  return instance;
}

/** Tests only: replace or reset the singleton. */
export function setSessionStoreForTests(store: SessionStore | null): void {
  instance = store;
}
