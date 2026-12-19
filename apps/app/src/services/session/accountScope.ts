/**
 * Cloud mode on a shared browser: on-device capture sessions (IndexedDB `moveguard-sessions`) and the offline
 * outbox (`mg-outbox`) belong to the account that recorded them.
 * - When an account signs in, only its sessions are visible; every other account's sessions and queued submissions,
 *   and sessions recorded before owners were stored, are deleted.
 * - While nobody is signed in, nothing is visible or writable.
 * - An explicit sign-out deletes the recordings and queued submissions from this browser.
 * The cloud auth controller calls these; device-only mode never does (one device profile per browser).
 */
import { getOutbox, type Outbox } from '../risk/outbox';
import { getSessionStore } from './index';
import { setSessionScope } from './owner';
import type { SessionStore } from './types';

export interface AccountScopeDeps {
  store?: SessionStore;
  outbox?: Outbox;
}

/** Delete every session and outbox entry not owned by `keepUid` (all of them when null). Never throws. */
async function purgeAllBut(keepUid: string | null, deps: AccountScopeDeps): Promise<void> {
  const foreign = (owner: string | undefined): boolean => keepUid === null || owner !== keepUid;
  try {
    (deps.outbox ?? getOutbox()).purge((entry) => foreign(entry.ownerUid));
  } catch {
    /* storage blocked: nothing was readable either */
  }
  try {
    await (deps.store ?? getSessionStore()).purge((cp) => foreign(cp.ownerUid));
  } catch {
    /* IndexedDB unavailable: the in-memory store dies with the page */
  }
}

/**
 * The signed-in account changed (uid) or nobody is signed in (null). Visibility switches immediately; the
 * returned promise resolves once other accounts' data has been deleted.
 */
export async function bindDeviceSessionsToAccount(uid: string | null, deps: AccountScopeDeps = {}): Promise<void> {
  if (!uid) {
    setSessionScope({ kind: 'signed_out' });
    return;
  }
  setSessionScope({ kind: 'account', uid });
  await purgeAllBut(uid, deps);
}

/** Explicit sign-out: hide and delete the on-device recordings and queued submissions. */
export async function clearDeviceSessionsOnSignOut(deps: AccountScopeDeps = {}): Promise<void> {
  setSessionScope({ kind: 'signed_out' });
  await purgeAllBut(null, deps);
}
