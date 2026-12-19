/**
 * IndexedDB session store (database `moveguard-sessions`, via idb). Every write is a single readwrite
 * transaction on one record, so a checkpoint is either fully stored or not at all (atomic per session).
 * Writes read the stored record first and refuse to overwrite a finished session, a session another page took
 * over, or another account's session (SessionConflictError). In cloud mode only the signed-in account's sessions
 * are visible (owner.ts). The connection closes itself when another tab or "delete my data" needs to upgrade or
 * delete the database.
 */
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { SessionCheckpoint, SessionStatus } from '@moveguard/core';
import { canAccessSession, currentSessionOwner, getSessionScope } from './owner';
import { isExpired, isUnfinished } from './rules';
import type { SaveOptions, SessionStore } from './types';

export const SESSION_DB_NAME = 'moveguard-sessions';
const DB_VERSION = 1;
const STORE = 'sessions';

interface SessionDB extends DBSchema {
  sessions: { key: string; value: SessionCheckpoint; indexes: { updatedAt: string } };
}

export class SessionNotFoundError extends Error {
  constructor(id: string) {
    super(`Session ${id} was not found on this device`);
    this.name = 'SessionNotFoundError';
  }
}

/**
 * finished: the stored session is processing, completed, failed or discarded (it can no longer be recorded into)
 * other_tab: another page took the session over · other_account: it belongs to another account (or nobody is
 * signed in) · missing: a resumed session is no longer stored.
 */
export type SessionConflictReason = 'finished' | 'other_tab' | 'other_account' | 'missing';

export class SessionConflictError extends Error {
  constructor(
    readonly reason: SessionConflictReason,
    readonly stored: Pick<SessionCheckpoint, 'status' | 'error' | 'assessmentId'> | null = null,
  ) {
    super(`The stored session cannot be overwritten (${reason})`);
    this.name = 'SessionConflictError';
  }
}

export function validateCheckpoint(cp: SessionCheckpoint): void {
  if (!cp || typeof cp.clientSessionId !== 'string' || !cp.clientSessionId) throw new TypeError('Checkpoint needs a clientSessionId');
  if (!cp.session || cp.session.clientSessionId !== cp.clientSessionId) throw new TypeError('Checkpoint session id mismatch');
  if (!Array.isArray(cp.session.frames) || !Array.isArray(cp.session.reps)) throw new TypeError('Checkpoint session is malformed');
}

/** Statuses a checkpoint write can never replace (only markStatus moves them on). */
const FINAL_STATUSES: readonly SessionStatus[] = ['completed', 'failed', 'abandoned'];

/** Why writing `next` over `existing` must be refused, or null when the write is safe (pure; unit-tested). */
export function writeConflict(existing: SessionCheckpoint | undefined, next: SessionCheckpoint, options: SaveOptions = {}): SessionConflictReason | null {
  const scope = getSessionScope();
  if (!canAccessSession(next, scope)) return 'other_account';
  if (!existing) return options.takeOverFrom !== undefined ? 'missing' : null;
  if (!canAccessSession(existing, scope)) return 'other_account';
  if (FINAL_STATUSES.includes(existing.status)) return 'finished';
  if (existing.status === 'processing' && next.status !== 'processing') return 'finished';
  if (options.takeOverFrom !== undefined) return (existing.writerId ?? null) === options.takeOverFrom ? null : 'other_tab';
  if (existing.writerId && next.writerId && existing.writerId !== next.writerId) return 'other_tab';
  return null;
}

/** New checkpoints carry the signed-in account (cloud mode). */
function withOwner(cp: SessionCheckpoint): SessionCheckpoint {
  const owner = currentSessionOwner();
  return cp.ownerUid === undefined && owner ? { ...cp, ownerUid: owner } : cp;
}

/** An abandoned or expired session keeps no pose frames. */
function withoutFrames(cp: SessionCheckpoint): SessionCheckpoint {
  return cp.session.frames.length ? { ...cp, session: { ...cp.session, frames: [] } } : cp;
}

const byUpdatedDesc = (a: SessionCheckpoint, b: SessionCheckpoint): number =>
  a.updatedAt < b.updatedAt ? 1 : a.updatedAt > b.updatedAt ? -1 : 0;

const isRecoverable = (cp: SessionCheckpoint): boolean => isUnfinished(cp.status) || cp.status === 'failed';

export class IdbSessionStore implements SessionStore {
  private dbPromise: Promise<IDBPDatabase<SessionDB>> | null = null;

  constructor(private readonly factoryName: string = SESSION_DB_NAME) {}

  private db(): Promise<IDBPDatabase<SessionDB>> {
    if (!this.dbPromise) {
      const promise = openDB<SessionDB>(this.factoryName, DB_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains(STORE)) {
            const store = db.createObjectStore(STORE, { keyPath: 'clientSessionId' });
            store.createIndex('updatedAt', 'updatedAt');
          }
        },
        blocking: () => {
          // Another context wants to delete or upgrade the database: get out of its way.
          void promise.then((db) => db.close());
          this.dbPromise = null;
        },
        terminated: () => {
          this.dbPromise = null;
        },
      });
      promise.catch(() => {
        this.dbPromise = null;
      });
      this.dbPromise = promise;
    }
    return this.dbPromise;
  }

  async save(checkpoint: SessionCheckpoint, options: SaveOptions = {}): Promise<void> {
    const next = withOwner(checkpoint);
    validateCheckpoint(next);
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    const existing = await tx.store.get(next.clientSessionId);
    const conflict = writeConflict(existing, next, options);
    if (conflict) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new SessionConflictError(conflict, existing && canAccessSession(existing) ? existing : null);
    }
    await tx.store.put(next);
    await tx.done;
  }

  async get(clientSessionId: string): Promise<SessionCheckpoint | undefined> {
    if (!clientSessionId) return undefined;
    const db = await this.db();
    const cp = await db.get(STORE, clientSessionId);
    return cp && canAccessSession(cp) ? cp : undefined;
  }

  async listUnfinished(): Promise<SessionCheckpoint[]> {
    const db = await this.db();
    const all = await db.getAll(STORE);
    return all.filter((cp) => isUnfinished(cp.status) && canAccessSession(cp)).sort(byUpdatedDesc);
  }

  async listRecoverable(): Promise<SessionCheckpoint[]> {
    const db = await this.db();
    const all = await db.getAll(STORE);
    return all.filter((cp) => isRecoverable(cp) && canAccessSession(cp)).sort(byUpdatedDesc);
  }

  async markStatus(clientSessionId: string, status: SessionStatus, patch: Partial<SessionCheckpoint> = {}): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    const current = await tx.store.get(clientSessionId);
    if (!current || !canAccessSession(current)) {
      tx.abort();
      await tx.done.catch(() => undefined);
      throw new SessionNotFoundError(clientSessionId);
    }
    const next: SessionCheckpoint = {
      ...current,
      ...patch,
      clientSessionId: current.clientSessionId,
      ownerUid: current.ownerUid,
      status,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };
    if (next.ownerUid === undefined) delete next.ownerUid;
    validateCheckpoint(next);
    await tx.store.put(next);
    await tx.done;
  }

  async remove(clientSessionId: string): Promise<void> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    const current = await tx.store.get(clientSessionId);
    if (current && canAccessSession(current)) await tx.store.delete(clientSessionId);
    await tx.done;
  }

  /**
   * Unfinished recordings started more than maxAgeMs ago become `abandoned` with error "expired", without frames.
   * Sessions waiting in `processing` are complete recordings (e.g. queued offline) and are never expired.
   */
  async expire(maxAgeMs: number, now: number = Date.now()): Promise<number> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    let changed = 0;
    let cursor = await tx.store.openCursor();
    while (cursor) {
      const cp = cursor.value;
      if (isUnfinished(cp.status) && cp.status !== 'processing' && isExpired(cp, now, maxAgeMs)) {
        await cursor.update({ ...withoutFrames(cp), status: 'abandoned', error: 'expired', updatedAt: new Date(now).toISOString() });
        changed++;
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    return changed;
  }

  async purge(shouldRemove: (checkpoint: SessionCheckpoint) => boolean): Promise<number> {
    const db = await this.db();
    const tx = db.transaction(STORE, 'readwrite');
    let removed = 0;
    let cursor = await tx.store.openCursor();
    while (cursor) {
      if (shouldRemove(cursor.value)) {
        await cursor.delete();
        removed++;
      }
      cursor = await cursor.continue();
    }
    await tx.done;
    return removed;
  }

  /** Close the connection (tests, teardown). */
  async close(): Promise<void> {
    const p = this.dbPromise;
    this.dbPromise = null;
    if (p) (await p.catch(() => null))?.close();
  }
}

/** Fallback when IndexedDB is unavailable (some private modes): works for this visit only. */
export class MemorySessionStore implements SessionStore {
  private map = new Map<string, SessionCheckpoint>();
  readonly persistent = false;

  async save(checkpoint: SessionCheckpoint, options: SaveOptions = {}): Promise<void> {
    const next = withOwner(checkpoint);
    validateCheckpoint(next);
    const existing = this.map.get(next.clientSessionId);
    const conflict = writeConflict(existing, next, options);
    if (conflict) throw new SessionConflictError(conflict, existing && canAccessSession(existing) ? existing : null);
    this.map.set(next.clientSessionId, structuredClone(next));
  }

  async get(clientSessionId: string): Promise<SessionCheckpoint | undefined> {
    const cp = this.map.get(clientSessionId);
    return cp && canAccessSession(cp) ? structuredClone(cp) : undefined;
  }

  async listUnfinished(): Promise<SessionCheckpoint[]> {
    return [...this.map.values()]
      .filter((cp) => isUnfinished(cp.status) && canAccessSession(cp))
      .sort(byUpdatedDesc)
      .map((cp) => structuredClone(cp));
  }

  async listRecoverable(): Promise<SessionCheckpoint[]> {
    return [...this.map.values()]
      .filter((cp) => isRecoverable(cp) && canAccessSession(cp))
      .sort(byUpdatedDesc)
      .map((cp) => structuredClone(cp));
  }

  async markStatus(clientSessionId: string, status: SessionStatus, patch: Partial<SessionCheckpoint> = {}): Promise<void> {
    const current = this.map.get(clientSessionId);
    if (!current || !canAccessSession(current)) throw new SessionNotFoundError(clientSessionId);
    const next: SessionCheckpoint = {
      ...current,
      ...structuredClone(patch),
      clientSessionId,
      ownerUid: current.ownerUid,
      status,
      updatedAt: patch.updatedAt ?? new Date().toISOString(),
    };
    if (next.ownerUid === undefined) delete next.ownerUid;
    validateCheckpoint(next);
    this.map.set(clientSessionId, next);
  }

  async remove(clientSessionId: string): Promise<void> {
    const current = this.map.get(clientSessionId);
    if (current && canAccessSession(current)) this.map.delete(clientSessionId);
  }

  async expire(maxAgeMs: number, now: number = Date.now()): Promise<number> {
    let changed = 0;
    for (const [id, cp] of this.map) {
      if (isUnfinished(cp.status) && cp.status !== 'processing' && isExpired(cp, now, maxAgeMs)) {
        this.map.set(id, { ...withoutFrames(cp), status: 'abandoned', error: 'expired', updatedAt: new Date(now).toISOString() });
        changed++;
      }
    }
    return changed;
  }

  async purge(shouldRemove: (checkpoint: SessionCheckpoint) => boolean): Promise<number> {
    let removed = 0;
    for (const [id, cp] of [...this.map]) {
      if (shouldRemove(cp)) {
        this.map.delete(id);
        removed++;
      }
    }
    return removed;
  }
}
